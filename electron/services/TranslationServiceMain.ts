/** Text translation transport owned by the Electron main process. */

import type { APIModel, AppErrorCode, TranslateEngine, TranslateResult } from '../../shared/contracts.ts'
import { resolveSecretTemplate } from '../../shared/apiTemplate.ts'
import { buildAuthorizationHeader } from '../../shared/authorization.ts'
import { extractOCRText } from '../../shared/responseExtraction.ts'
import {
    buildLLMTranslateRequest,
    buildMyMemoryUrl,
    getTranslationLanguage,
    parseMyMemoryResponse,
    splitForMyMemory,
} from '../../shared/translation.ts'

export const TRANSLATE_TIMEOUT_MS = 60_000
export const MAX_TRANSLATE_RESPONSE_BYTES = 10 * 1024 * 1024

export interface TranslateCallOptions {
    signal?: AbortSignal
    timeoutMs?: number
}

export interface TranslateInput {
    text: string
    targetLang: string
    engine: TranslateEngine
}

class SafeTranslateError extends Error {
    readonly code: AppErrorCode

    constructor(code: AppErrorCode, message: string) {
        super(message)
        this.code = code
    }
}

export class TranslationServiceMain {
    async translate(
        input: TranslateInput,
        model: APIModel | null,
        options: TranslateCallOptions = {},
    ): Promise<TranslateResult> {
        const startedAt = Date.now()
        const controller = new AbortController()
        const timeoutMs = options.timeoutMs ?? TRANSLATE_TIMEOUT_MS
        let timedOut = false

        const handleExternalAbort = () => controller.abort()
        options.signal?.addEventListener('abort', handleExternalAbort, { once: true })
        if (options.signal?.aborted) controller.abort()
        const timeoutId = setTimeout(() => {
            timedOut = true
            controller.abort()
        }, timeoutMs)

        try {
            const language = getTranslationLanguage(input.targetLang)
            if (!language) throw new SafeTranslateError('INVALID_REQUEST', 'Translation language is invalid')

            console.log('[TranslationServiceMain] translate: started', {
                engine: input.engine,
                characters: input.text.length,
            })
            const text = input.engine === 'mymemory'
                ? await this.translateWithMyMemory(input.text, language.code, controller.signal)
                : await this.translateWithModel(input.text, language.name, model, controller.signal)

            console.log('[TranslationServiceMain] translate: completed', {
                engine: input.engine,
                durationMs: Date.now() - startedAt,
            })
            return { text, success: true }
        } catch (error) {
            let code: AppErrorCode = 'NETWORK_ERROR'
            let message = 'Translation request failed'
            let reason = 'network'
            if (timedOut) {
                code = 'TIMEOUT'
                message = `Translation timed out after ${timeoutMs} ms`
                reason = 'timeout'
            } else if (options.signal?.aborted) {
                code = 'CANCELLED'
                message = 'Translation cancelled'
                reason = 'cancelled'
            } else if (error instanceof SafeTranslateError) {
                code = error.code
                message = error.message
                reason = 'rejected'
            }
            console.warn('[TranslationServiceMain] translate: failed', {
                engine: input.engine,
                reason,
                durationMs: Date.now() - startedAt,
            })
            return { text: '', success: false, error: { code, message } }
        } finally {
            clearTimeout(timeoutId)
            options.signal?.removeEventListener('abort', handleExternalAbort)
        }
    }

    private async translateWithMyMemory(text: string, targetLang: string, signal: AbortSignal): Promise<string> {
        let output = ''
        for (const segment of splitForMyMemory(text)) {
            if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
            if (!segment.text) {
                output += segment.suffix
                continue
            }
            const response = await fetch(buildMyMemoryUrl(segment.text, targetLang), { signal })
            const body = await this.readJson(response, signal)
            if (!response.ok && !body) {
                throw new SafeTranslateError('PROVIDER_ERROR', `MyMemory returned HTTP ${response.status}`)
            }
            const parsed = parseMyMemoryResponse(body)
            if (!parsed.ok) throw new SafeTranslateError(parsed.code, parsed.message)
            output += parsed.text + segment.suffix
        }
        return output.trim()
    }

    private async translateWithModel(
        text: string,
        languageName: string,
        model: APIModel | null,
        signal: AbortSignal,
    ): Promise<string> {
        if (!model) throw new SafeTranslateError('NOT_FOUND', 'The selected translation model was not found')
        const request = buildLLMTranslateRequest(model, text, languageName)
        if (!request) {
            throw new SafeTranslateError(
                'INVALID_REQUEST',
                'This model cannot translate text. Choose an OpenAI, Gemini, Claude, OpenRouter, Groq or DeepSeek model.',
            )
        }

        const headers: Record<string, string> = {}
        let url: string
        try {
            url = resolveSecretTemplate(model.url, model.secrets ?? [])
            for (const [name, value] of Object.entries(model.headers)) {
                headers[name] = resolveSecretTemplate(value, model.secrets ?? [])
            }
        } catch (error) {
            throw new SafeTranslateError('INVALID_REQUEST', error instanceof Error ? error.message : 'Secret slot is invalid')
        }
        if (model.authorization && model.authorization.type !== 'None') {
            headers[model.authorization.headerName || 'Authorization'] = buildAuthorizationHeader(model.authorization)
        }
        if (!Object.keys(headers).some(name => name.toLowerCase() === 'content-type')) {
            headers['Content-Type'] = 'application/json'
        }

        const response = await fetch(url, { method: 'POST', headers, body: request.body, signal })
        const body = await this.readJson(response, signal)
        if (!response.ok) {
            throw new SafeTranslateError('PROVIDER_ERROR', `Translation provider returned HTTP ${response.status}`)
        }
        const extracted = extractOCRText(body, request.responsePath)
        if (!extracted.ok) throw new SafeTranslateError(extracted.error.code, 'Translation response did not contain text')
        return extracted.text
    }

    /** Reads a size-capped JSON body; returns null when the body is not valid JSON. */
    private async readJson(response: Response, signal: AbortSignal): Promise<unknown> {
        const declaredLength = Number(response.headers.get('content-length'))
        if (Number.isFinite(declaredLength) && declaredLength > MAX_TRANSLATE_RESPONSE_BYTES) {
            throw new SafeTranslateError('LIMIT_EXCEEDED', 'Translation response exceeds the 10 MB limit')
        }
        if (!response.body) return null

        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        const cancelReader = () => { void reader.cancel() }
        signal.addEventListener('abort', cancelReader, { once: true })
        let bytes = 0
        let text = ''
        try {
            while (true) {
                const { done, value } = await reader.read()
                if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
                if (done) break
                bytes += value.byteLength
                if (bytes > MAX_TRANSLATE_RESPONSE_BYTES) {
                    await reader.cancel()
                    throw new SafeTranslateError('LIMIT_EXCEEDED', 'Translation response exceeds the 10 MB limit')
                }
                text += decoder.decode(value, { stream: true })
            }
            text += decoder.decode()
        } finally {
            signal.removeEventListener('abort', cancelReader)
            reader.releaseLock()
        }
        try {
            return JSON.parse(text) as unknown
        } catch {
            return null
        }
    }
}
