/**
 * API OCR Service
 * 
 * Makes HTTP requests to external OCR APIs using saved model configurations.
 * Supports {{base64}} and {{file}} placeholders for image data.
 */

import { APIModel } from '../types/apiModel'

export interface APIProgress {
    status: string
    progress: number  // 0-100
}

export interface APIResult {
    text: string
    success: boolean
    error?: string
}

type ProgressCallback = (progress: APIProgress) => void

class APIService {
    constructor() {
        console.log('[APIService] Created new APIService instance')
    }

    /**
     * Call external OCR API with saved model configuration
     * @param model - API model configuration
     * @param imageData - Base64 encoded image (with or without data URI prefix)
     * @param onProgress - Optional callback for progress updates
     */
    async recognize(
        model: APIModel,
        imageData: string,
        onProgress?: ProgressCallback
    ): Promise<APIResult> {
        console.log('[APIService] recognize: Starting API call to', model.name)

        try {
            onProgress?.({ status: 'Preparing request...', progress: 10 })

            // Extract pure base64 (remove data URI prefix if present)
            const base64Data = this.extractBase64(imageData)

            // Prepare headers
            const headers: Record<string, string> = { ...model.headers }

            // Add Authorization header if configured
            if (model.authorization && model.authorization.type !== 'None') {
                const authValue = this.buildAuthHeader(model.authorization)
                headers[model.authorization.headerName || 'Authorization'] = authValue
            }

            // Add Content-Type if not present
            if (model.contentType && !headers['Content-Type']) {
                headers['Content-Type'] = model.contentType
            }

            onProgress?.({ status: 'Sending to API...', progress: 30 })

            // Prepare body with placeholder replacement
            let body: string | null = null
            if (model.body) {
                body = this.replaceImagePlaceholder(model.body, base64Data)

                // Try to validate JSON if Content-Type is JSON
                if (headers['Content-Type']?.includes('application/json')) {
                    try {
                        // Parse and re-stringify to ensure valid JSON
                        JSON.parse(body)
                    } catch (e) {
                        console.error('[APIService] Invalid JSON body:', body.substring(0, 200))
                        throw new Error('Invalid JSON in request body')
                    }
                }
            }

            console.log('[APIService] recognize: Making request to', model.url)
            console.log('[APIService] recognize: Method:', model.method)
            console.log('[APIService] recognize: Headers:', headers)
            console.log('[APIService] recognize: Body preview:', body?.substring(0, 300))

            // Make the API request
            const response = await fetch(model.url, {
                method: model.method,
                headers,
                body: body || undefined
            })

            onProgress?.({ status: 'Processing response...', progress: 70 })

            if (!response.ok) {
                const errorText = await response.text()
                console.error('[APIService] recognize: API error:', response.status, errorText)
                throw new Error(`API error ${response.status}: ${errorText.substring(0, 200)}`)
            }

            const responseData = await response.json()
            console.log('[APIService] recognize: Response received')

            onProgress?.({ status: 'Extracting text...', progress: 90 })

            // Extract text - use custom path if provided, otherwise auto-detect
            let text: string
            if (model.responsePath) {
                console.log('[APIService] Using custom response path:', model.responsePath)
                text = this.extractByPath(responseData, model.responsePath)
                if (!text) {
                    console.warn('[APIService] Custom path returned empty, falling back to auto-detect')
                    text = this.extractTextFromResponse(responseData)
                }
            } else {
                text = this.extractTextFromResponse(responseData)
            }

            onProgress?.({ status: 'Complete', progress: 100 })

            return {
                text,
                success: true
            }

        } catch (error) {
            console.error('[APIService] recognize: Error:', error)
            return {
                text: '',
                success: false,
                error: (error as Error).message
            }
        }
    }

    /**
     * Extract pure base64 data from image data URL
     */
    private extractBase64(imageData: string): string {
        if (imageData.startsWith('data:')) {
            // Remove data URI prefix: "data:image/png;base64,..."
            const commaIndex = imageData.indexOf(',')
            return commaIndex >= 0 ? imageData.substring(commaIndex + 1) : imageData
        }
        return imageData
    }

    /**
     * Build Authorization header value based on auth type
     */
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

    /**
     * Replace image placeholder in body with actual image data
     */
    private replaceImagePlaceholder(
        body: string,
        base64Data: string
    ): string {
        let result = body

        // Replace {{base64}} placeholder - raw base64 without prefix
        if (body.includes('{{base64}}')) {
            result = result.replace(/\{\{base64\}\}/g, base64Data)
        }

        // Replace {{file}} placeholder - data URI format
        if (body.includes('{{file}}')) {
            result = result.replace(/\{\{file\}\}/g, `data:image/png;base64,${base64Data}`)
        }

        // Replace {{IMG}} placeholder - same as {{file}}, data URI format
        if (body.includes('{{IMG}}')) {
            result = result.replace(/\{\{IMG\}\}/gi, `data:image/png;base64,${base64Data}`)
        }

        return result
    }

    /**
     * Extract value by dot-notation path
     * e.g., "pages.0.markdown" or "choices.0.message.content"
     * Supports "pages.*.markdown" to join all array items
     */
    private extractByPath(data: unknown, path: string): string {
        console.log('[APIService] extractByPath:', path)

        const parts = path.split('.')
        let current: unknown = data

        for (let i = 0; i < parts.length; i++) {
            const part = parts[i]

            if (current === null || current === undefined) {
                return ''
            }

            // Handle wildcard (*) - join all array items
            if (part === '*' && Array.isArray(current)) {
                const remainingPath = parts.slice(i + 1).join('.')
                const results = current
                    .map(item => remainingPath ? this.extractByPath(item, remainingPath) : String(item))
                    .filter(Boolean)
                return results.join('\n\n')
            }

            // Handle array index
            if (/^\d+$/.test(part)) {
                const index = parseInt(part, 10)
                if (Array.isArray(current)) {
                    current = current[index]
                } else {
                    return ''
                }
            } else {
                // Handle object property
                if (typeof current === 'object' && !Array.isArray(current)) {
                    current = (current as Record<string, unknown>)[part]
                } else {
                    return ''
                }
            }
        }

        if (typeof current === 'string') {
            return current
        } else if (current !== null && current !== undefined) {
            return JSON.stringify(current, null, 2)
        }
        return ''
    }

    /**
     * Try to extract text from various API response formats
     */
    private extractTextFromResponse(data: unknown): string {
        // Handle null/undefined
        if (!data) {
            return ''
        }

        // If string, return directly
        if (typeof data === 'string') {
            return data
        }

        // If object
        if (typeof data === 'object' && !Array.isArray(data)) {
            const obj = data as Record<string, unknown>

            // ===== Mistral OCR format: { pages: [{ markdown: "..." }] } =====
            if ('pages' in obj && Array.isArray(obj.pages)) {
                const pages = obj.pages as Array<{ markdown?: string, text?: string, content?: string }>
                const texts = pages
                    .map(page => page.markdown || page.text || page.content || '')
                    .filter(Boolean)
                if (texts.length > 0) {
                    console.log('[APIService] Parsed Mistral OCR format, pages:', texts.length)
                    return texts.join('\n\n---\n\n')
                }
            }

            // ===== OpenAI format: { choices: [{ message: { content: "..." } }] } =====
            if ('choices' in obj && Array.isArray(obj.choices)) {
                const choices = obj.choices as Array<{ message?: { content?: string }, text?: string }>
                if (choices[0]?.message?.content) {
                    console.log('[APIService] Parsed OpenAI format')
                    return choices[0].message.content
                }
                if (choices[0]?.text) {
                    return choices[0].text
                }
            }

            // ===== Google/Gemini format: { candidates: [{ content: { parts: [{ text: "..." }] } }] } =====
            if ('candidates' in obj && Array.isArray(obj.candidates)) {
                const candidates = obj.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>
                if (candidates[0]?.content?.parts?.[0]?.text) {
                    console.log('[APIService] Parsed Google/Gemini format')
                    return candidates[0].content.parts[0].text
                }
            }

            // ===== Claude format: { content: [{ text: "..." }] } =====
            if ('content' in obj && Array.isArray(obj.content)) {
                const content = obj.content as Array<{ type?: string, text?: string }>
                const texts = content
                    .filter(item => item.type === 'text' || item.text)
                    .map(item => item.text)
                    .filter(Boolean)
                if (texts.length > 0) {
                    console.log('[APIService] Parsed Claude format')
                    return texts.join('\n')
                }
            }

            // ===== Simple field extraction =====
            const textFields = ['text', 'content', 'result', 'output', 'extracted_text', 'ocr_text', 'markdown']
            for (const field of textFields) {
                if (field in obj) {
                    const value = obj[field]
                    if (typeof value === 'string' && value.trim()) {
                        console.log('[APIService] Parsed simple field:', field)
                        return value
                    }
                }
            }

            // ===== Nested data field =====
            if ('data' in obj) {
                const nested = this.extractTextFromResponse(obj.data)
                if (nested && nested !== JSON.stringify(obj.data)) {
                    return nested
                }
            }

            // ===== Response/result wrapper =====
            if ('response' in obj) {
                const nested = this.extractTextFromResponse(obj.response)
                if (nested && nested !== JSON.stringify(obj.response)) {
                    return nested
                }
            }
        }

        // If array, try to join text from items
        if (Array.isArray(data)) {
            const texts = data
                .map(item => {
                    if (typeof item === 'string') return item
                    if (typeof item === 'object' && item !== null) {
                        const obj = item as Record<string, unknown>
                        return obj.text || obj.content || obj.markdown || ''
                    }
                    return ''
                })
                .filter(Boolean)
            if (texts.length > 0) {
                return texts.join('\n')
            }
        }

        // Fallback: stringify (but try to make it readable)
        console.log('[APIService] Using fallback JSON stringify')
        return JSON.stringify(data, null, 2)
    }
}

// Export singleton instance
export const apiService = new APIService()
