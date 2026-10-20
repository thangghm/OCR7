import type {
    APIModel,
    APIModelInput,
    APIExecutionConfig,
    APIMultipartField,
    APISecretEncoding,
    APISecretSlotInput,
    AppSettingKey,
    AppSettings,
    AuthorizationType,
    CaptureSelection,
    ImagePlaceholder,
    SecretChange,
    TranslateRequest,
} from './contracts.ts'
import { findSecretReferences } from './apiTemplate.ts'
import { isHistoryId, isHistoryLimit, MAX_HISTORY_LIMIT, MAX_HISTORY_TEXT_LENGTH } from './history.ts'
import { MAX_OCR_LANGUAGES, parseOcrLanguages } from './ocrLanguages.ts'
import { getTranslationLanguage, MAX_TRANSLATE_TEXT_LENGTH } from './translation.ts'

const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
const AUTH_TYPES = new Set<AuthorizationType>(['Bearer', 'Basic', 'API-Key', 'None'])
const SETTING_KEYS = new Set<AppSettingKey>([
    'ocrQuality',
    'closeAfterCopy',
    'startWithSystem',
    'translateTargetLanguage',
    'translateEngine',
    'translateModelId',
    'autoCopy',
    'autoCleanup',
    'historyEnabled',
    'historyLimit',
    'ocrLanguages',
])
const MAX_MODEL_NAME_LENGTH = 100
const MAX_URL_LENGTH = 2_048
const MAX_HEADERS = 50
const MAX_HEADER_LENGTH = 8_192
const MAX_BODY_LENGTH = 1024 * 1024
const MAX_RESPONSE_PATH_LENGTH = 500
const SECRET_ENCODINGS = new Set<APISecretEncoding>(['raw', 'bearer', 'basic'])
const SENSITIVE_HEADER_NAME = /authorization|cookie|api[-_]?key|token|secret|credential|subscription[-_]?key/i

export type ValidatedAPIModelInput = APIModelInput & Required<Pick<APIModelInput,
    'requestBodyType' | 'multipartFields' | 'responseFormat' | 'execution' | 'secrets' | 'providerPreset'>>

export class ContractValidationError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'ContractValidationError'
    }
}

function record(value: unknown, label: string): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new ContractValidationError(`${label} must be an object`)
    }
    return value as Record<string, unknown>
}

function string(value: unknown, label: string, maxLength: number, allowEmpty = false): string {
    if (typeof value !== 'string' || (!allowEmpty && !value.trim()) || value.length > maxLength) {
        throw new ContractValidationError(`${label} is invalid`)
    }
    return value
}

function nullableString(value: unknown, label: string, maxLength: number): string | null {
    if (value === null) return null
    return string(value, label, maxLength, true)
}

function validateHeaders(value: unknown): Record<string, string> {
    const input = record(value, 'headers')
    const entries = Object.entries(input)
    if (entries.length > MAX_HEADERS) throw new ContractValidationError('Too many headers')

    const result: Record<string, string> = {}
    for (const [key, rawValue] of entries) {
        const headerValue = string(rawValue, `header ${key}`, MAX_HEADER_LENGTH, true)
        if (!key || key.length > 200 || /[\r\n:]/.test(key) || /[\r\n]/.test(headerValue)) {
            throw new ContractValidationError('Header name or value is invalid')
        }
        result[key] = headerValue
    }
    return result
}

function validateUrl(value: unknown): string {
    const url = string(value, 'url', MAX_URL_LENGTH)
    let parsed: URL
    try {
        parsed = new URL(url)
    } catch {
        throw new ContractValidationError('URL is invalid')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new ContractValidationError('URL must use HTTP or HTTPS')
    }
    return url
}

function validateSecretChange(value: unknown, label = 'authorization'): SecretChange {
    const input = record(value, `${label} secret`)
    if (input.action === 'keep' || input.action === 'remove') return { action: input.action }
    if (input.action === 'replace') {
        return { action: 'replace', value: string(input.value, `${label} value`, MAX_HEADER_LENGTH) }
    }
    throw new ContractValidationError('Authorization secret action is invalid')
}

function validateSecretSlots(value: unknown): APISecretSlotInput[] {
    if (value === undefined) return []
    if (!Array.isArray(value) || value.length > 20) throw new ContractValidationError('Secret slots are invalid')
    const ids = new Set<string>()
    return value.map((item, index) => {
        const input = record(item, `secret slot ${index + 1}`)
        const id = string(input.id, 'secret slot ID', 64).toUpperCase()
        if (!/^[A-Z][A-Z0-9_]*$/.test(id) || ids.has(id)) {
            throw new ContractValidationError('Secret slot IDs must be unique names such as API_KEY')
        }
        ids.add(id)
        if (!SECRET_ENCODINGS.has(input.encoding as APISecretEncoding)) {
            throw new ContractValidationError('Secret slot encoding is invalid')
        }
        return {
            id,
            label: string(input.label, 'secret slot label', 100).trim(),
            encoding: input.encoding as APISecretEncoding,
            secret: validateSecretChange(input.secret, `secret slot ${id}`),
        }
    })
}

function validateMultipartFields(value: unknown): APIMultipartField[] {
    if (value === undefined) return []
    if (!Array.isArray(value) || value.length > 50) throw new ContractValidationError('Multipart fields are invalid')
    return value.map((item, index) => {
        const input = record(item, `multipart field ${index + 1}`)
        if (input.kind !== 'text' && input.kind !== 'image') {
            throw new ContractValidationError('Multipart field kind is invalid')
        }
        const name = string(input.name, 'multipart field name', 200).trim()
        if (/[\r\n]/.test(name)) throw new ContractValidationError('Multipart field name is invalid')
        return {
            name,
            kind: input.kind,
            value: string(input.value ?? '', 'multipart field value', MAX_BODY_LENGTH, true),
        }
    })
}

function stringArray(value: unknown, label: string): string[] {
    if (!Array.isArray(value) || !value.length || value.length > 20) {
        throw new ContractValidationError(`${label} is invalid`)
    }
    return value.map(item => string(item, label, 100).trim())
}

function validateExecution(value: unknown): APIExecutionConfig {
    if (value === undefined) return { type: 'sync' }
    const input = record(value, 'execution')
    if (input.type === 'sync') return { type: 'sync' }
    if (input.type !== 'poll') throw new ContractValidationError('Execution type is invalid')
    if (input.operationSource !== 'header' && input.operationSource !== 'body') {
        throw new ContractValidationError('Polling operation source is invalid')
    }
    const intervalMs = input.intervalMs
    const maxAttempts = input.maxAttempts
    if (typeof intervalMs !== 'number' || !Number.isInteger(intervalMs) || intervalMs < 250 || intervalMs > 30_000) {
        throw new ContractValidationError('Polling interval must be between 250 and 30000 ms')
    }
    if (typeof maxAttempts !== 'number' || !Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 240) {
        throw new ContractValidationError('Polling attempts must be between 1 and 240')
    }
    return {
        type: 'poll',
        operationSource: input.operationSource,
        operationSelector: string(input.operationSelector, 'polling operation selector', 500).trim(),
        statusPath: string(input.statusPath, 'polling status path', 500).trim(),
        successValues: stringArray(input.successValues, 'polling success values'),
        failureValues: stringArray(input.failureValues, 'polling failure values'),
        intervalMs,
        maxAttempts,
    }
}

function validateAuthorization(value: unknown): APIModelInput['authorization'] {
    if (value === null) return null
    const input = record(value, 'authorization')
    if (!AUTH_TYPES.has(input.type as AuthorizationType)) {
        throw new ContractValidationError('Authorization type is invalid')
    }
    const type = input.type as AuthorizationType
    const headerName = string(input.headerName, 'authorization header', 200)
    if (/[\r\n:]/.test(headerName)) throw new ContractValidationError('Authorization header is invalid')
    const valueEncoding = input.valueEncoding
    if (valueEncoding !== undefined && valueEncoding !== 'raw' && valueEncoding !== 'base64') {
        throw new ContractValidationError('Basic authorization encoding is invalid')
    }
    return {
        type,
        headerName,
        secret: validateSecretChange(input.secret),
        ...(type === 'Basic' && valueEncoding ? { valueEncoding } : {}),
    }
}

function validateSecretReferences(templates: string[], secrets: APISecretSlotInput[]): void {
    const available = new Set(secrets.map(secret => secret.id))
    for (const template of templates) {
        for (const id of findSecretReferences(template)) {
            if (!available.has(id)) {
                throw new ContractValidationError(`Secret slot ${id} is referenced but not configured`)
            }
        }
    }
}

export function validateModelInput(value: unknown): ValidatedAPIModelInput {
    const input = record(value, 'model')
    const method = string(input.method, 'method', 10).toUpperCase()
    if (!HTTP_METHODS.has(method)) throw new ContractValidationError('HTTP method is not supported')

    const imagePlaceholder = input.imagePlaceholder
    if (imagePlaceholder !== null && imagePlaceholder !== 'file' && imagePlaceholder !== 'base64') {
        throw new ContractValidationError('Image placeholder is invalid')
    }

    const authorization = validateAuthorization(input.authorization)
    const secrets = validateSecretSlots(input.secrets)
    const headers = validateHeaders(input.headers)
    if (authorization) {
        for (const key of Object.keys(headers)) {
            if (key.toLowerCase() === authorization.headerName.toLowerCase()) delete headers[key]
        }
    } else if (Object.entries(headers).some(([key, headerValue]) =>
        SENSITIVE_HEADER_NAME.test(key) && findSecretReferences(headerValue).length === 0)) {
        throw new ContractValidationError('Credentials must use the authorization field or a secret slot')
    }

    const requestBodyType = input.requestBodyType ?? 'template'
    if (requestBodyType !== 'template' && requestBodyType !== 'multipart' && requestBodyType !== 'binary') {
        throw new ContractValidationError('Request body type is invalid')
    }
    const multipartFields = validateMultipartFields(input.multipartFields)
    if (requestBodyType === 'multipart' && multipartFields.filter(field => field.kind === 'image').length !== 1) {
        throw new ContractValidationError('Multipart requests require exactly one image field')
    }
    if (requestBodyType !== 'multipart' && multipartFields.length) {
        throw new ContractValidationError('Multipart fields require multipart request type')
    }
    const responseFormat = input.responseFormat ?? 'json'
    if (responseFormat !== 'json' && responseFormat !== 'text') {
        throw new ContractValidationError('Response format is invalid')
    }
    const providerPreset = input.providerPreset === undefined
        ? null
        : nullableString(input.providerPreset, 'provider preset', 100)
    const execution = validateExecution(input.execution)
    if (execution.type === 'poll' && responseFormat !== 'json') {
        throw new ContractValidationError('Polling requires a JSON response')
    }
    validateSecretReferences([
        input.url as string,
        ...Object.values(headers),
        ...(typeof input.body === 'string' ? [input.body] : []),
        ...multipartFields.filter(field => field.kind === 'text').map(field => field.value),
    ], secrets)

    return {
        name: string(input.name, 'name', MAX_MODEL_NAME_LENGTH).trim(),
        url: validateUrl(input.url),
        method,
        headers,
        body: nullableString(input.body, 'body', MAX_BODY_LENGTH),
        authorization,
        contentType: nullableString(input.contentType, 'content type', 200),
        imagePlaceholder: imagePlaceholder as ImagePlaceholder,
        responsePath: nullableString(input.responsePath, 'response path', MAX_RESPONSE_PATH_LENGTH),
        requestBodyType,
        multipartFields,
        responseFormat,
        execution,
        secrets,
        providerPreset,
    }
}

export function validateLegacyModel(value: unknown): APIModel {
    const input = record(value, 'legacy model')
    const authorization = input.authorization === null
        ? null
        : (() => {
            const auth = record(input.authorization, 'legacy authorization')
            if (!AUTH_TYPES.has(auth.type as AuthorizationType)) {
                throw new ContractValidationError('Legacy authorization type is invalid')
            }
            return {
                type: auth.type as AuthorizationType,
                value: string(auth.value, 'legacy authorization value', MAX_HEADER_LENGTH, true),
                headerName: string(auth.headerName, 'legacy authorization header', 200),
                ...(auth.valueEncoding === 'raw' || auth.valueEncoding === 'base64'
                    ? { valueEncoding: auth.valueEncoding as 'raw' | 'base64' }
                    : {}),
            }
        })()

    const normalized = validateModelInput({
        ...input,
        authorization: authorization
            ? {
                type: authorization.type,
                headerName: authorization.headerName,
                secret: { action: 'remove' },
                valueEncoding: authorization.valueEncoding,
            }
            : null,
    })
    const id = validateModelId(input.id)
    if (typeof input.createdAt !== 'number' || !Number.isFinite(input.createdAt) || input.createdAt < 0) {
        throw new ContractValidationError('Legacy model creation time is invalid')
    }
    return {
        ...normalized,
        id,
        createdAt: input.createdAt,
        authorization,
        secrets: [],
    }
}

export function validateModelId(value: unknown): string {
    if (typeof value !== 'string' || !/^model_[A-Za-z0-9_-]{1,100}$/.test(value)) {
        throw new ContractValidationError('Model ID is invalid')
    }
    return value
}

export function validateJobId(value: unknown): string {
    if (typeof value !== 'string' || !/^ocr_[A-Za-z0-9_-]{1,100}$/.test(value)) {
        throw new ContractValidationError('Job ID is invalid')
    }
    return value
}

export function validateImageData(value: unknown): string {
    if (typeof value !== 'string' || !/^data:image\/[A-Za-z0-9.+-]+;base64,/.test(value)) {
        throw new ContractValidationError('Image data must be a base64 image data URL')
    }
    return value
}

/** Text the renderer asks the main process to copy; large enough for any OCR result, small enough to bound memory. */
export const MAX_CLIPBOARD_TEXT_LENGTH = 2_000_000

export function validateProgressPercent(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new ContractValidationError('Progress must be a number')
    return Math.max(0, Math.min(100, Math.round(value)))
}

export function validateClipboardText(value: unknown): string {
    if (typeof value !== 'string') throw new ContractValidationError('Clipboard text must be text')
    if (value.length > MAX_CLIPBOARD_TEXT_LENGTH) {
        throw new ContractValidationError(`Clipboard text exceeds ${MAX_CLIPBOARD_TEXT_LENGTH} characters`)
    }
    return value
}

export function validateHistoryText(value: unknown): string {
    if (typeof value !== 'string') throw new ContractValidationError('History text must be text')
    if (value.length > MAX_HISTORY_TEXT_LENGTH) {
        throw new ContractValidationError(`History text exceeds ${MAX_HISTORY_TEXT_LENGTH} characters`)
    }
    return value
}

export function validateHistoryId(value: unknown): string {
    if (!isHistoryId(value)) throw new ContractValidationError('History entry ID is invalid')
    return value
}

export function validateSettingUpdate(key: unknown, value: unknown): { key: AppSettingKey; value: AppSettings[AppSettingKey] } {
    if (typeof key !== 'string' || !SETTING_KEYS.has(key as AppSettingKey)) {
        throw new ContractValidationError('Setting key is invalid')
    }
    if (key === 'ocrQuality') {
        if (value !== 'fast' && value !== 'best') throw new ContractValidationError('OCR quality is invalid')
        return { key, value }
    }
    if (key === 'translateTargetLanguage') {
        if (typeof value !== 'string' || !getTranslationLanguage(value)) {
            throw new ContractValidationError('Translation language is invalid')
        }
        return { key, value }
    }
    if (key === 'translateEngine') {
        if (value !== 'mymemory' && value !== 'model') throw new ContractValidationError('Translation engine is invalid')
        return { key, value }
    }
    if (key === 'translateModelId') {
        if (value === '') return { key, value }
        return { key, value: validateModelId(value) }
    }
    if (key === 'ocrLanguages') {
        const languages = parseOcrLanguages(value)
        if (!languages) {
            throw new ContractValidationError(`OCR languages must be 1 to ${MAX_OCR_LANGUAGES} unique supported languages`)
        }
        return { key, value: languages }
    }
    if (key === 'historyLimit') {
        if (!isHistoryLimit(value)) throw new ContractValidationError(`History limit must be a whole number from 1 to ${MAX_HISTORY_LIMIT}`)
        return { key, value }
    }
    if (typeof value !== 'boolean') throw new ContractValidationError('Setting value must be boolean')
    return { key: key as AppSettingKey, value }
}

export function validateTranslateJobId(value: unknown): string {
    if (typeof value !== 'string' || !/^tr_[A-Za-z0-9_-]{1,100}$/.test(value)) {
        throw new ContractValidationError('Translation job ID is invalid')
    }
    return value
}

export function validateTranslateRequest(value: unknown): TranslateRequest {
    const input = record(value, 'translation request')
    const jobId = validateTranslateJobId(input.jobId)
    if (typeof input.text !== 'string' || !input.text.trim()) {
        throw new ContractValidationError('Translation text is required')
    }
    if (input.text.length > MAX_TRANSLATE_TEXT_LENGTH) {
        throw new ContractValidationError(`Translation text exceeds ${MAX_TRANSLATE_TEXT_LENGTH} characters`)
    }
    if (typeof input.targetLang !== 'string' || !getTranslationLanguage(input.targetLang)) {
        throw new ContractValidationError('Translation language is invalid')
    }
    if (input.engine !== 'mymemory' && input.engine !== 'model') {
        throw new ContractValidationError('Translation engine is invalid')
    }
    const modelId = input.engine === 'model' ? validateModelId(input.modelId) : null
    return { jobId, text: input.text, targetLang: input.targetLang, engine: input.engine, modelId }
}

export function validateCaptureSessionId(value: unknown): string {
    const sessionId = string(value, 'capture session ID', 100)
    if (!/^capture_[A-Za-z0-9-]+$/.test(sessionId)) {
        throw new ContractValidationError('Capture session ID is invalid')
    }
    return sessionId
}

export function validateCaptureRegion(values: unknown[]): CaptureSelection {
    if (values.length !== 1) throw new ContractValidationError('Capture selection is invalid')
    const input = record(values[0], 'capture selection')
    const sessionId = validateCaptureSessionId(input.sessionId)
    const displayId = string(input.displayId, 'capture display ID', 100)
    if (!/^-?\d+$/.test(displayId)) throw new ContractValidationError('Capture display ID is invalid')
    const coordinates = [input.x, input.y, input.width, input.height]
    if (coordinates.some(value => typeof value !== 'number' || !Number.isFinite(value))) {
        throw new ContractValidationError('Capture region is invalid')
    }
    const [x, y, width, height] = coordinates as number[]
    if (x < 0 || y < 0 || width < 1 || height < 1 || width > 100_000 || height > 100_000) {
        throw new ContractValidationError('Capture dimensions are invalid')
    }
    return { sessionId, displayId, x, y, width, height }
}
