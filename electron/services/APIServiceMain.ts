/**
 * API OCR Service — Main Process
 *
 * Makes HTTP requests to external OCR APIs from the main process
 * to avoid CORS restrictions in the renderer.
 */

export interface APIModel {
    id: string
    name: string
    url: string
    method: string
    headers: Record<string, string>
    body: string | null
    authorization: {
        type: 'Bearer' | 'Basic' | 'API-Key' | 'None'
        value: string
        headerName: string
    } | null
    contentType: string | null
    imagePlaceholder: 'file' | 'base64' | null
    responsePath: string | null
    createdAt: number
}

export interface APIProgress {
    status: string
    progress: number
}

export interface APIResult {
    text: string
    success: boolean
    error?: string
}

type ProgressCallback = (progress: APIProgress) => void

const API_TIMEOUT_MS = 60000 // 60 seconds

class APIServiceMain {
    async recognize(
        model: APIModel,
        imageData: string,
        onProgress?: ProgressCallback
    ): Promise<APIResult> {
        console.log('[APIServiceMain] recognize: Starting API call to', model.name)

        try {
            onProgress?.({ status: 'Preparing request...', progress: 10 })

            const base64Data = this.extractBase64(imageData)
            const headers: Record<string, string> = { ...model.headers }

            if (model.authorization && model.authorization.type !== 'None') {
                const authValue = this.buildAuthHeader(model.authorization)
                headers[model.authorization.headerName || 'Authorization'] = authValue
            }

            if (model.contentType && !headers['Content-Type']) {
                headers['Content-Type'] = model.contentType
            }

            onProgress?.({ status: 'Sending to API...', progress: 30 })

            let body: string | null = null
            if (model.body) {
                body = this.replaceImagePlaceholder(model.body, base64Data)

                if (headers['Content-Type']?.includes('application/json')) {
                    try {
                        JSON.parse(body)
                    } catch {
                        console.error('[APIServiceMain] Invalid JSON body:', body.substring(0, 200))
                        throw new Error('Invalid JSON in request body')
                    }
                }
            }

            console.log('[APIServiceMain] Request:', model.method, model.url)
            console.log('[APIServiceMain] Headers:', Object.keys(headers))
            console.log('[APIServiceMain] Body preview:', body?.substring(0, 300))

            const controller = new AbortController()
            const timeoutId = setTimeout(() => controller.abort(), API_TIMEOUT_MS)

            const response = await fetch(model.url, {
                method: model.method,
                headers,
                body: body || undefined,
                signal: controller.signal
            })

            clearTimeout(timeoutId)

            onProgress?.({ status: 'Processing response...', progress: 70 })

            if (!response.ok) {
                const errorText = await response.text()
                console.error('[APIServiceMain] API error:', response.status, errorText)
                throw new Error(`API error ${response.status}: ${errorText.substring(0, 200)}`)
            }

            const responseData = await response.json()
            console.log('[APIServiceMain] Response received')

            onProgress?.({ status: 'Extracting text...', progress: 90 })

            let text: string
            if (model.responsePath) {
                console.log('[APIServiceMain] Using response path:', model.responsePath)
                text = this.extractByPath(responseData, model.responsePath)
                if (!text) {
                    console.warn('[APIServiceMain] Custom path empty, falling back')
                    text = this.extractTextFromResponse(responseData)
                }
            } else {
                text = this.extractTextFromResponse(responseData)
            }

            onProgress?.({ status: 'Complete', progress: 100 })

            return { text, success: true }
        } catch (error) {
            console.error('[APIServiceMain] Error:', error)
            return {
                text: '',
                success: false,
                error: (error as Error).message
            }
        }
    }

    private extractBase64(imageData: string): string {
        if (imageData.startsWith('data:')) {
            const commaIndex = imageData.indexOf(',')
            return commaIndex >= 0 ? imageData.substring(commaIndex + 1) : imageData
        }
        return imageData
    }

    private buildAuthHeader(auth: NonNullable<APIModel['authorization']>): string {
        switch (auth.type) {
            case 'Bearer':
                return `Bearer ${auth.value}`
            case 'Basic':
                return `Basic ${auth.value}`
            case 'API-Key':
                return auth.value
            default:
                return auth.value
        }
    }

    private replaceImagePlaceholder(body: string, base64Data: string): string {
        let result = body
        if (body.includes('{{base64}}')) {
            result = result.replace(/\{\{base64\}\}/g, base64Data)
        }
        if (body.includes('{{file}}')) {
            result = result.replace(/\{\{file\}\}/g, `data:image/png;base64,${base64Data}`)
        }
        if (body.includes('{{IMG}}')) {
            result = result.replace(/\{\{IMG\}\}/gi, `data:image/png;base64,${base64Data}`)
        }
        return result
    }

    private extractByPath(data: unknown, path: string): string {
        const parts = path.split('.')
        let current: unknown = data

        for (let i = 0; i < parts.length; i++) {
            const part = parts[i]
            if (current === null || current === undefined) return ''

            if (part === '*' && Array.isArray(current)) {
                const remainingPath = parts.slice(i + 1).join('.')
                const results = current
                    .map(item => remainingPath ? this.extractByPath(item, remainingPath) : String(item))
                    .filter(Boolean)
                return results.join('\n\n')
            }

            if (/^\d+$/.test(part)) {
                const index = parseInt(part, 10)
                if (Array.isArray(current)) {
                    current = current[index]
                } else {
                    return ''
                }
            } else {
                if (typeof current === 'object' && !Array.isArray(current)) {
                    current = (current as Record<string, unknown>)[part]
                } else {
                    return ''
                }
            }
        }

        if (typeof current === 'string') return current
        if (current !== null && current !== undefined) return JSON.stringify(current, null, 2)
        return ''
    }

    private extractTextFromResponse(data: unknown): string {
        if (!data) return ''
        if (typeof data === 'string') return data

        if (typeof data === 'object' && !Array.isArray(data)) {
            const obj = data as Record<string, unknown>

            if ('pages' in obj && Array.isArray(obj.pages)) {
                const pages = obj.pages as Array<{ markdown?: string; text?: string; content?: string }>
                const texts = pages.map(p => p.markdown || p.text || p.content || '').filter(Boolean)
                if (texts.length > 0) return texts.join('\n\n---\n\n')
            }

            if ('choices' in obj && Array.isArray(obj.choices)) {
                const choices = obj.choices as Array<{ message?: { content?: string }; text?: string }>
                if (choices[0]?.message?.content) return choices[0].message.content
                if (choices[0]?.text) return choices[0].text
            }

            if ('candidates' in obj && Array.isArray(obj.candidates)) {
                const candidates = obj.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>
                if (candidates[0]?.content?.parts?.[0]?.text) return candidates[0].content.parts[0].text
            }

            if ('content' in obj && Array.isArray(obj.content)) {
                const content = obj.content as Array<{ type?: string; text?: string }>
                const texts = content.filter(c => c.type === 'text' || c.text).map(c => c.text).filter(Boolean) as string[]
                if (texts.length > 0) return texts.join('\n')
            }

            const textFields = ['text', 'content', 'result', 'output', 'extracted_text', 'ocr_text', 'markdown']
            for (const field of textFields) {
                if (field in obj) {
                    const value = obj[field]
                    if (typeof value === 'string' && value.trim()) return value
                }
            }

            if ('data' in obj) {
                const nested = this.extractTextFromResponse(obj.data)
                if (nested && nested !== JSON.stringify(obj.data)) return nested
            }

            if ('response' in obj) {
                const nested = this.extractTextFromResponse(obj.response)
                if (nested && nested !== JSON.stringify(obj.response)) return nested
            }
        }

        if (Array.isArray(data)) {
            const texts = data
                .map(item => {
                    if (typeof item === 'string') return item
                    if (typeof item === 'object' && item !== null) {
                        const o = item as Record<string, unknown>
                        return (o.text || o.content || o.markdown || '') as string
                    }
                    return ''
                })
                .filter(Boolean)
            if (texts.length > 0) return texts.join('\n')
        }

        return JSON.stringify(data, null, 2)
    }
}

export const apiServiceMain = new APIServiceMain()
