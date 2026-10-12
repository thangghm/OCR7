/** External OCR API transport owned by the Electron main process. */

import type { APIModel, APIRecognitionResult, AppErrorCode } from '../../shared/contracts.ts'

export interface APIProgress {
    status: string
    progress: number
}

export interface APIRequestOptions {
    signal?: AbortSignal
    timeoutMs?: number
}

type ProgressCallback = (progress: APIProgress) => void

export const API_TIMEOUT_MS = 60_000
export const MAX_API_IMAGE_BYTES = 20 * 1024 * 1024
export const MAX_API_RESPONSE_BYTES = 10 * 1024 * 1024

class SafeAPIError extends Error {
    readonly code: AppErrorCode

    constructor(code: AppErrorCode, message: string) {
        super(message)
        this.code = code
    }
}

export class APIServiceMain {
    async recognize(
        model: APIModel,
        imageData: string,
        onProgress?: ProgressCallback,
        options: APIRequestOptions = {}
    ): Promise<APIRecognitionResult> {
        const startedAt = Date.now()
        const controller = new AbortController()
        const timeoutMs = options.timeoutMs ?? API_TIMEOUT_MS
        let timedOut = false

        const handleExternalAbort = () => controller.abort()
        options.signal?.addEventListener('abort', handleExternalAbort, { once: true })
        if (options.signal?.aborted) controller.abort()

        const timeoutId = setTimeout(() => {
            timedOut = true
            controller.abort()
        }, timeoutMs)

        try {
            onProgress?.({ status: 'Preparing request...', progress: 10 })
            const base64Data = this.extractBase64(imageData)
            if (Buffer.byteLength(base64Data, 'base64') > MAX_API_IMAGE_BYTES) {
                throw new SafeAPIError('LIMIT_EXCEEDED', 'Image exceeds the 20 MB API limit')
            }

            const headers: Record<string, string> = { ...model.headers }
            if (model.authorization && model.authorization.type !== 'None') {
                headers[model.authorization.headerName || 'Authorization'] = this.buildAuthHeader(model.authorization)
            }
            if (model.contentType && !this.hasHeader(headers, 'content-type')) {
                headers['Content-Type'] = model.contentType
            }

            let body: string | null = null
            if (model.body) {
                body = this.replaceImagePlaceholder(model.body, base64Data)
                if (this.getHeader(headers, 'content-type')?.includes('application/json')) {
                    try {
                        JSON.parse(body)
                    } catch {
                        throw new SafeAPIError('INVALID_REQUEST', 'Invalid JSON in request body')
                    }
                }
            }

            onProgress?.({ status: 'Sending to API...', progress: 30 })
            console.log('[APIServiceMain] recognize: request started', {
                modelId: model.id,
                method: model.method,
                imageBytes: Buffer.byteLength(base64Data, 'base64'),
            })

            const response = await fetch(model.url, {
                method: model.method,
                headers,
                body: body || undefined,
                signal: controller.signal,
            })

            onProgress?.({ status: 'Processing response...', progress: 70 })
            const responseText = await this.readResponseText(response, controller.signal)
            if (!response.ok) throw new SafeAPIError('PROVIDER_ERROR', `API request failed with status ${response.status}`)

            let responseData: unknown
            try {
                responseData = JSON.parse(responseText)
            } catch {
                throw new SafeAPIError('RESPONSE_INVALID', 'API returned invalid JSON')
            }

            onProgress?.({ status: 'Extracting text...', progress: 90 })
            let text = model.responsePath ? this.extractByPath(responseData, model.responsePath) : ''
            if (!text) text = this.extractTextFromResponse(responseData)
            onProgress?.({ status: 'Complete', progress: 100 })

            console.log('[APIServiceMain] recognize: request completed', {
                modelId: model.id,
                status: response.status,
                durationMs: Date.now() - startedAt,
                responseBytes: Buffer.byteLength(responseText),
            })
            return { text, success: true }
        } catch (error) {
            let errorCode: AppErrorCode = 'NETWORK_ERROR'
            let message = 'API request failed'
            let reason = 'network'
            if (timedOut) {
                errorCode = 'TIMEOUT'
                message = `API request timed out after ${timeoutMs} ms`
                reason = 'timeout'
            } else if (options.signal?.aborted) {
                errorCode = 'CANCELLED'
                message = 'API request cancelled'
                reason = 'cancelled'
            } else if (error instanceof SafeAPIError) {
                errorCode = error.code
                message = error.message
                reason = 'validation'
            }

            console.warn('[APIServiceMain] recognize: request failed', {
                modelId: model.id,
                reason,
                durationMs: Date.now() - startedAt,
            })
            return { text: '', success: false, error: { code: errorCode, message } }
        } finally {
            clearTimeout(timeoutId)
            options.signal?.removeEventListener('abort', handleExternalAbort)
        }
    }

    private async readResponseText(response: Response, signal: AbortSignal): Promise<string> {
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
        const declaredLength = Number(response.headers.get('content-length'))
        if (Number.isFinite(declaredLength) && declaredLength > MAX_API_RESPONSE_BYTES) {
            throw new SafeAPIError('LIMIT_EXCEEDED', 'API response exceeds the 10 MB limit')
        }
        if (!response.body) return ''

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let byteCount = 0
        let result = ''
        const cancelReader = () => { void reader.cancel() }
        signal.addEventListener('abort', cancelReader, { once: true })

        try {
            while (true) {
                const { done, value } = await reader.read()
                if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
                if (done) break
                byteCount += value.byteLength
                if (byteCount > MAX_API_RESPONSE_BYTES) {
                    await reader.cancel()
                    throw new SafeAPIError('LIMIT_EXCEEDED', 'API response exceeds the 10 MB limit')
                }
                result += decoder.decode(value, { stream: true })
            }
            return result + decoder.decode()
        } finally {
            signal.removeEventListener('abort', cancelReader)
            reader.releaseLock()
        }
    }

    private extractBase64(imageData: string): string {
        if (!imageData.startsWith('data:')) return imageData
        const commaIndex = imageData.indexOf(',')
        return commaIndex >= 0 ? imageData.substring(commaIndex + 1) : imageData
    }

    private buildAuthHeader(auth: NonNullable<APIModel['authorization']>): string {
        if (auth.type === 'Bearer') return `Bearer ${auth.value}`
        if (auth.type === 'Basic') return `Basic ${auth.value}`
        return auth.value
    }

    private replaceImagePlaceholder(body: string, base64Data: string): string {
        return body
            .replace(/\{\{base64\}\}/g, base64Data)
            .replace(/\{\{file\}\}/g, `data:image/png;base64,${base64Data}`)
            .replace(/\{\{IMG\}\}/gi, `data:image/png;base64,${base64Data}`)
    }

    private hasHeader(headers: Record<string, string>, name: string): boolean {
        return Object.keys(headers).some(key => key.toLowerCase() === name)
    }

    private getHeader(headers: Record<string, string>, name: string): string | undefined {
        const key = Object.keys(headers).find(candidate => candidate.toLowerCase() === name)
        return key ? headers[key] : undefined
    }

    private extractByPath(data: unknown, path: string): string {
        const parts = path.split('.')
        let current: unknown = data
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i]
            if (current === null || current === undefined) return ''
            if (part === '*' && Array.isArray(current)) {
                const remainingPath = parts.slice(i + 1).join('.')
                return current
                    .map(item => remainingPath ? this.extractByPath(item, remainingPath) : String(item))
                    .filter(Boolean)
                    .join('\n\n')
            }
            if (/^\d+$/.test(part)) {
                if (!Array.isArray(current)) return ''
                current = current[Number(part)]
            } else {
                if (typeof current !== 'object' || Array.isArray(current)) return ''
                current = (current as Record<string, unknown>)[part]
            }
        }
        if (typeof current === 'string') return current
        return current === null || current === undefined ? '' : JSON.stringify(current, null, 2)
    }

    private extractTextFromResponse(data: unknown): string {
        if (!data) return ''
        if (typeof data === 'string') return data
        if (typeof data === 'object' && !Array.isArray(data)) {
            const obj = data as Record<string, unknown>
            if (Array.isArray(obj.pages)) {
                const pages = obj.pages as Array<{ markdown?: string; text?: string; content?: string }>
                const texts = pages.map(page => page.markdown || page.text || page.content || '').filter(Boolean)
                if (texts.length) return texts.join('\n\n---\n\n')
            }
            if (Array.isArray(obj.choices)) {
                const choices = obj.choices as Array<{ message?: { content?: string }; text?: string }>
                if (choices[0]?.message?.content) return choices[0].message.content
                if (choices[0]?.text) return choices[0].text
            }
            if (Array.isArray(obj.candidates)) {
                const candidates = obj.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>
                if (candidates[0]?.content?.parts?.[0]?.text) return candidates[0].content.parts[0].text
            }
            if (Array.isArray(obj.content)) {
                const content = obj.content as Array<{ type?: string; text?: string }>
                const texts = content.filter(item => item.type === 'text' || item.text).map(item => item.text).filter(Boolean)
                if (texts.length) return texts.join('\n')
            }
            for (const field of ['text', 'content', 'result', 'output', 'extracted_text', 'ocr_text', 'markdown']) {
                const value = obj[field]
                if (typeof value === 'string' && value.trim()) return value
            }
            for (const field of ['data', 'response']) {
                if (field in obj) {
                    const nested = this.extractTextFromResponse(obj[field])
                    if (nested && nested !== JSON.stringify(obj[field])) return nested
                }
            }
        }
        if (Array.isArray(data)) {
            const texts = data.map(item => {
                if (typeof item === 'string') return item
                if (typeof item !== 'object' || item === null) return ''
                const obj = item as Record<string, unknown>
                return obj.text || obj.content || obj.markdown || ''
            }).filter(Boolean)
            if (texts.length) return texts.join('\n')
        }
        return JSON.stringify(data, null, 2)
    }
}

export const apiServiceMain = new APIServiceMain()
