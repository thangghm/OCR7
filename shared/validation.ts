import type {
    APIModel,
    APIModelInput,
    AppSettingKey,
    AppSettings,
    AuthorizationType,
    CaptureSelection,
    ImagePlaceholder,
    SecretChange,
} from './contracts.ts'

const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])
const AUTH_TYPES = new Set<AuthorizationType>(['Bearer', 'Basic', 'API-Key', 'None'])
const SETTING_KEYS = new Set<AppSettingKey>(['ocrQuality', 'closeAfterCopy', 'startWithSystem'])
const MAX_MODEL_NAME_LENGTH = 100
const MAX_URL_LENGTH = 2_048
const MAX_HEADERS = 50
const MAX_HEADER_LENGTH = 8_192
const MAX_BODY_LENGTH = 1024 * 1024
const MAX_RESPONSE_PATH_LENGTH = 500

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

function validateSecretChange(value: unknown): SecretChange {
    const input = record(value, 'authorization secret')
    if (input.action === 'keep' || input.action === 'remove') return { action: input.action }
    if (input.action === 'replace') {
        return { action: 'replace', value: string(input.value, 'authorization value', MAX_HEADER_LENGTH) }
    }
    throw new ContractValidationError('Authorization secret action is invalid')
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

export function validateModelInput(value: unknown): APIModelInput {
    const input = record(value, 'model')
    const method = string(input.method, 'method', 10).toUpperCase()
    if (!HTTP_METHODS.has(method)) throw new ContractValidationError('HTTP method is not supported')

    const imagePlaceholder = input.imagePlaceholder
    if (imagePlaceholder !== null && imagePlaceholder !== 'file' && imagePlaceholder !== 'base64') {
        throw new ContractValidationError('Image placeholder is invalid')
    }

    const authorization = validateAuthorization(input.authorization)
    const headers = validateHeaders(input.headers)
    if (authorization) {
        for (const key of Object.keys(headers)) {
            if (key.toLowerCase() === authorization.headerName.toLowerCase()) delete headers[key]
        }
    } else if (Object.keys(headers).some(key => /authorization|api[-_]?key/i.test(key))) {
        throw new ContractValidationError('Credentials must use the authorization field')
    }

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
    return { ...normalized, id, createdAt: input.createdAt, authorization }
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

export function validateSettingUpdate(key: unknown, value: unknown): { key: AppSettingKey; value: AppSettings[AppSettingKey] } {
    if (typeof key !== 'string' || !SETTING_KEYS.has(key as AppSettingKey)) {
        throw new ContractValidationError('Setting key is invalid')
    }
    if (key === 'ocrQuality') {
        if (value !== 'fast' && value !== 'best') throw new ContractValidationError('OCR quality is invalid')
        return { key, value }
    }
    if (typeof value !== 'boolean') throw new ContractValidationError('Setting value must be boolean')
    return { key: key as AppSettingKey, value }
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
