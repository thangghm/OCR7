/** External OCR API transport owned by the Electron main process. */

import type { APIModel, APIRecognitionResult, APITestResult, AppErrorCode } from '../../shared/contracts.ts'
import { buildAuthorizationHeader } from '../../shared/authorization.ts'
import { resolveSecretTemplate } from '../../shared/apiTemplate.ts'
import { parseImageDataUrl, replaceImagePlaceholders } from '../../shared/imagePayload.ts'
import { extractOCRText, readResponsePath } from '../../shared/responseExtraction.ts'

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

interface ResponseOutcome {
    text: string
    responseBytes: number
}

type APIRequestBody = string | FormData | Blob

export class APIServiceMain {
    async test(
        model: APIModel,
        imageData: string,
        options: APIRequestOptions = {},
    ): Promise<APITestResult> {
        const startedAt = Date.now()
        const result = await this.recognize(model, imageData, undefined, options)
        return result.success
            ? {
                success: true,
                durationMs: Date.now() - startedAt,
                textPreview: result.text.slice(0, 200),
            }
            : {
                success: false,
                durationMs: Date.now() - startedAt,
                textPreview: '',
                error: result.error,
            }
    }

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

            const headers: Record<string, string> = {}
            try {
                for (const [name, value] of Object.entries(model.headers)) {
                    headers[name] = resolveSecretTemplate(value, model.secrets ?? [])
                }
            } catch (error) {
                throw new SafeAPIError('INVALID_REQUEST', error instanceof Error ? error.message : 'Secret slot is invalid')
            }
            if (model.authorization && model.authorization.type !== 'None') {
                headers[model.authorization.headerName || 'Authorization'] = buildAuthorizationHeader(model.authorization)
            }
            const { body, url } = this.buildRequest(model, image, headers)

            onProgress?.({ status: 'Sending to API...', progress: 30 })
            console.log('[APIServiceMain] recognize: request started', {
                modelId: model.id,
                method: model.method,
                imageBytes: Buffer.byteLength(image.base64, 'base64'),
            })

            const response = await fetch(url, {
                method: model.method,
                headers,
                body,
                signal: controller.signal,
            })

            onProgress?.({ status: 'Processing response...', progress: 70 })
            const outcome = model.execution?.type === 'poll'
                ? await this.pollForResult(model, response, url, headers, controller.signal, onProgress)
                : await this.extractResponse(model, response, controller.signal)
            onProgress?.({ status: 'Extracting text...', progress: 90 })
            onProgress?.({ status: 'Complete', progress: 100 })

            console.log('[APIServiceMain] recognize: request completed', {
                modelId: model.id,
                status: response.status,
                durationMs: Date.now() - startedAt,
                responseBytes: outcome.responseBytes,
            })
            return { text: outcome.text, success: true }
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

    private buildRequest(
        model: APIModel,
        image: ReturnType<typeof parseImageDataUrl>,
        headers: Record<string, string>,
    ): { url: string; body: APIRequestBody | undefined } {
        let url: string
        try {
            url = resolveSecretTemplate(model.url, model.secrets ?? [])
        } catch (error) {
            throw new SafeAPIError('INVALID_REQUEST', error instanceof Error ? error.message : 'Secret slot is invalid')
        }

        if (model.requestBodyType === 'multipart') {
            this.deleteHeader(headers, 'content-type')
            const form = new FormData()
            for (const field of model.multipartFields ?? []) {
                if (field.kind === 'image') {
                    const extension = image.mimeType.split('/')[1]?.replace(/[^A-Za-z0-9]/g, '') || 'bin'
                    form.append(field.name, new Blob([Buffer.from(image.base64, 'base64')], { type: image.mimeType }), `capture.${extension}`)
                } else {
                    form.append(field.name, resolveSecretTemplate(field.value, model.secrets ?? []))
                }
            }
            return { url, body: form }
        }

        if (model.requestBodyType === 'binary') {
            if (!this.hasHeader(headers, 'content-type')) headers['Content-Type'] = model.contentType || image.mimeType
            return { url, body: new Blob([Buffer.from(image.base64, 'base64')], { type: image.mimeType }) }
        }

        if (model.contentType && !this.hasHeader(headers, 'content-type')) headers['Content-Type'] = model.contentType
        if (!model.body) return { url, body: undefined }
        let body: string
        try {
            body = replaceImagePlaceholders(resolveSecretTemplate(model.body, model.secrets ?? []), image)
        } catch (error) {
            throw new SafeAPIError('INVALID_REQUEST', error instanceof Error ? error.message : 'Request template is invalid')
        }
        if (this.getHeader(headers, 'content-type')?.includes('application/json')) {
            try {
                JSON.parse(body)
            } catch {
                throw new SafeAPIError('INVALID_REQUEST', 'Invalid JSON in request body')
            }
        }
        return { url, body }
    }

    private async extractResponse(model: APIModel, response: Response, signal: AbortSignal): Promise<ResponseOutcome> {
        const responseText = await this.readResponseText(response, signal)
        if (!response.ok) throw new SafeAPIError('PROVIDER_ERROR', `API request failed with status ${response.status}`)
        const declaredPlainText = /^\s*text\/plain/i.test(response.headers.get('content-type') ?? '')
        return this.extractPayload(model, responseText, declaredPlainText)
    }

    private plainTextPayload(responseText: string): ResponseOutcome {
        const text = responseText.trim()
        if (!text) throw new SafeAPIError('RESPONSE_INVALID', 'API returned an empty text response')
        return { text, responseBytes: Buffer.byteLength(responseText) }
    }

    /**
     * A reply is read as JSON, except that one the provider declares as plain text (text/plain) and that
     * is not JSON is the text itself. Any other reply that is not JSON, such as an HTML error page, is an error.
     */
    private extractPayload(model: APIModel, responseText: string, declaredPlainText = false): ResponseOutcome {
        if (model.responseFormat === 'text') return this.plainTextPayload(responseText)
        let responseData: unknown
        try {
            responseData = JSON.parse(responseText)
        } catch {
            if (declaredPlainText) return this.plainTextPayload(responseText)
            throw new SafeAPIError('RESPONSE_INVALID', 'API returned invalid JSON')
        }
        const extraction = extractOCRText(responseData, model.responsePath)
        if (!extraction.ok) throw new SafeAPIError(extraction.error.code, extraction.error.message)
        return { text: extraction.text, responseBytes: Buffer.byteLength(responseText) }
    }

    private async pollForResult(
        model: APIModel,
        initialResponse: Response,
        initialRequestUrl: string,
        requestHeaders: Record<string, string>,
        signal: AbortSignal,
        onProgress?: ProgressCallback,
    ): Promise<ResponseOutcome> {
        if (model.execution.type !== 'poll') throw new SafeAPIError('INTERNAL_ERROR', 'Polling configuration is invalid')
        const initialText = await this.readResponseText(initialResponse, signal)
        if (!initialResponse.ok) {
            throw new SafeAPIError('PROVIDER_ERROR', `API request failed with status ${initialResponse.status}`)
        }
        let initialData: unknown
        try {
            initialData = JSON.parse(initialText)
        } catch {
            throw new SafeAPIError('RESPONSE_INVALID', 'Polling submit response was not valid JSON')
        }
        const operationValue = model.execution.operationSource === 'header'
            ? initialResponse.headers.get(model.execution.operationSelector)
            : readResponsePath(initialData, model.execution.operationSelector).value
        if (typeof operationValue !== 'string' || !operationValue.trim()) {
            throw new SafeAPIError('RESPONSE_INVALID', 'Polling operation URL was not found')
        }
        let operationUrl: string
        try {
            operationUrl = new URL(operationValue, initialRequestUrl).toString()
        } catch {
            throw new SafeAPIError('RESPONSE_INVALID', 'Polling operation URL was invalid')
        }
        if (new URL(operationUrl).origin !== new URL(initialRequestUrl).origin) {
            throw new SafeAPIError('RESPONSE_INVALID', 'Polling operation URL must use the provider origin')
        }

        const pollHeaders = { ...requestHeaders }
        this.deleteHeader(pollHeaders, 'content-type')
        const success = new Set(model.execution.successValues.map(value => value.toLowerCase()))
        const failure = new Set(model.execution.failureValues.map(value => value.toLowerCase()))
        let delayMs = model.execution.intervalMs
        for (let attempt = 1; attempt <= model.execution.maxAttempts; attempt++) {
            await this.delay(delayMs, signal)
            const response = await fetch(operationUrl, { method: 'GET', headers: pollHeaders, signal })
            const responseText = await this.readResponseText(response, signal)
            if (!response.ok) throw new SafeAPIError('PROVIDER_ERROR', `Polling failed with status ${response.status}`)
            let data: unknown
            try {
                data = JSON.parse(responseText)
            } catch {
                throw new SafeAPIError('RESPONSE_INVALID', 'Polling response was not valid JSON')
            }
            const statusValue = readResponsePath(data, model.execution.statusPath).value
            if (typeof statusValue !== 'string') {
                throw new SafeAPIError('RESPONSE_INVALID', 'Polling status path was not found')
            }
            const normalizedStatus = statusValue.toLowerCase()
            if (failure.has(normalizedStatus)) {
                throw new SafeAPIError('PROVIDER_ERROR', `Provider job failed with status ${statusValue}`)
            }
            if (success.has(normalizedStatus)) return this.extractPayload(model, responseText)
            const retryAfter = Number(response.headers.get('retry-after'))
            delayMs = Number.isFinite(retryAfter) && retryAfter > 0
                ? Math.min(30_000, retryAfter * 1000)
                : model.execution.intervalMs
            onProgress?.({
                status: `Waiting for provider (${attempt}/${model.execution.maxAttempts})...`,
                progress: Math.min(88, 70 + Math.round(attempt / model.execution.maxAttempts * 18)),
            })
        }
        throw new SafeAPIError('TIMEOUT', 'Provider job did not complete before the polling limit')
    }

    private delay(durationMs: number, signal: AbortSignal): Promise<void> {
        if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                signal.removeEventListener('abort', abort)
                resolve()
            }, durationMs)
            const abort = () => {
                clearTimeout(timer)
                reject(new DOMException('Aborted', 'AbortError'))
            }
            signal.addEventListener('abort', abort, { once: true })
        })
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

    private deleteHeader(headers: Record<string, string>, name: string): void {
        const key = Object.keys(headers).find(candidate => candidate.toLowerCase() === name)
        if (key) delete headers[key]
    }

}

export const apiServiceMain = new APIServiceMain()
