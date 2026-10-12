/** External OCR API transport owned by the Electron main process. */

import type { APIModel, APIRecognitionResult, AppErrorCode } from '../../shared/contracts.ts'
import { buildAuthorizationHeader } from '../../shared/authorization.ts'
import { parseImageDataUrl, replaceImagePlaceholders } from '../../shared/imagePayload.ts'
import { extractOCRText } from '../../shared/responseExtraction.ts'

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
            let image
            try {
                image = parseImageDataUrl(imageData)
            } catch {
                throw new SafeAPIError('INVALID_REQUEST', 'Image data must be a base64 image data URL')
            }
            if (Buffer.byteLength(image.base64, 'base64') > MAX_API_IMAGE_BYTES) {
                throw new SafeAPIError('LIMIT_EXCEEDED', 'Image exceeds the 20 MB API limit')
            }

            const headers: Record<string, string> = { ...model.headers }
            if (model.authorization && model.authorization.type !== 'None') {
                headers[model.authorization.headerName || 'Authorization'] = buildAuthorizationHeader(model.authorization)
            }
            if (model.contentType && !this.hasHeader(headers, 'content-type')) {
                headers['Content-Type'] = model.contentType
            }

            let body: string | null = null
            if (model.body) {
                body = replaceImagePlaceholders(model.body, image)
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
                imageBytes: Buffer.byteLength(image.base64, 'base64'),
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
            const extraction = extractOCRText(responseData, model.responsePath)
            if (!extraction.ok) throw new SafeAPIError(extraction.error.code, extraction.error.message)
            onProgress?.({ status: 'Complete', progress: 100 })

            console.log('[APIServiceMain] recognize: request completed', {
                modelId: model.id,
                status: response.status,
                durationMs: Date.now() - startedAt,
                responseBytes: Buffer.byteLength(responseText),
            })
            return { text: extraction.text, success: true }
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

    private hasHeader(headers: Record<string, string>, name: string): boolean {
        return Object.keys(headers).some(key => key.toLowerCase() === name)
    }

    private getHeader(headers: Record<string, string>, name: string): string | undefined {
        const key = Object.keys(headers).find(candidate => candidate.toLowerCase() === name)
        return key ? headers[key] : undefined
    }

}

export const apiServiceMain = new APIServiceMain()
