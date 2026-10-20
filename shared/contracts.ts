export type OCRJobId = string
export type OCRJobEngine = 'tesseract' | 'api'
export type OCRJobState = 'idle' | 'initializing' | 'running' | 'cancelling' | 'success' | 'error'

export interface OCRResult {
    text: string
    confidence: number
}

export type AppErrorCode =
    | 'INVALID_REQUEST'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'STORAGE_UNAVAILABLE'
    | 'MIGRATION_FAILED'
    | 'SECRET_DECRYPT_FAILED'
    | 'NETWORK_ERROR'
    | 'TIMEOUT'
    | 'CANCELLED'
    | 'PROVIDER_ERROR'
    | 'RESPONSE_INVALID'
    | 'LIMIT_EXCEEDED'
    | 'HOTKEY_IN_USE'
    | 'INTERNAL_ERROR'

export interface AppError {
    code: AppErrorCode
    message: string
}

export type IPCResult<T> =
    | { ok: true; value: T }
    | { ok: false; error: AppError }

export const ok = <T>(value: T): IPCResult<T> => ({ ok: true, value })
export const err = (code: AppErrorCode, message: string): IPCResult<never> => ({
    ok: false,
    error: { code, message },
})

export type TranslateEngine = 'mymemory' | 'model'

export interface AppSettings {
    ocrQuality: 'fast' | 'best'
    closeAfterCopy: boolean
    startWithSystem: boolean
    translateTargetLanguage: string
    translateEngine: TranslateEngine
    /** Saved API model used when `translateEngine` is `model`; empty when unset. */
    translateModelId: string
    /** Copy the recognized text to the clipboard as soon as OCR finishes. */
    autoCopy: boolean
    /** Run the text cleanup before auto-copy (and when the cleanup button is used). */
    autoCleanup: boolean
    /** Keep the most recent recognized texts (text only, never images). */
    historyEnabled: boolean
    /** How many results the history keeps, 1 to 50. */
    historyLimit: number
    /** One to three OCR language codes, in priority order. */
    ocrLanguages: string[]
    /** Global capture shortcut in Electron accelerator syntax; empty when turned off. Changed only through the hotkey channel. */
    captureHotkey: string
}

/** A recognized text kept in the history (text only, never the image). */
export interface HistoryEntry {
    id: string
    text: string
    createdAt: number
}

export interface AutoCopyResult {
    /** False when the text was blank, so the clipboard was left alone. */
    copied: boolean
    length: number
}

export interface HotkeyStatus {
    /** The shortcut the user chose ('' = off). */
    accelerator: string
    /** False when another application owns the shortcut or delivery is paused. */
    registered: boolean
}

export type AppSettingKey = keyof AppSettings
/** Keys the renderer may write through the generic settings channel. */
export type WritableSettingKey = Exclude<AppSettingKey, 'captureHotkey'>

export type AuthorizationType = 'Bearer' | 'Basic' | 'API-Key' | 'None'
export type BasicValueEncoding = 'raw' | 'base64'
export type ImagePlaceholder = 'file' | 'base64' | null
export type APIRequestBodyType = 'template' | 'multipart' | 'binary'
export type APIResponseFormat = 'json' | 'text'
export type APISecretEncoding = 'raw' | 'bearer' | 'basic'

export interface APISecretSlot {
    id: string
    label: string
    value: string
    encoding: APISecretEncoding
}

export interface APISecretSlotInput {
    id: string
    label: string
    encoding: APISecretEncoding
    secret: SecretChange
}

export interface APISecretSlotEditor {
    id: string
    label: string
    encoding: APISecretEncoding
    hasSecret: boolean
}

export interface APIMultipartField {
    name: string
    kind: 'text' | 'image'
    value: string
}

export type APIExecutionConfig =
    | { type: 'sync' }
    | {
        type: 'poll'
        operationSource: 'header' | 'body'
        operationSelector: string
        statusPath: string
        successValues: string[]
        failureValues: string[]
        intervalMs: number
        maxAttempts: number
    }

export interface CaptureSelection {
    sessionId: string
    displayId: string
    x: number
    y: number
    width: number
    height: number
}

export interface APIAuthorization {
    type: AuthorizationType
    value: string
    headerName: string
    valueEncoding?: BasicValueEncoding
}

/** Full model used only inside the main process. */
export interface APIModel {
    id: string
    name: string
    url: string
    method: string
    headers: Record<string, string>
    body: string | null
    authorization: APIAuthorization | null
    contentType: string | null
    imagePlaceholder: ImagePlaceholder
    responsePath: string | null
    requestBodyType: APIRequestBodyType
    multipartFields: APIMultipartField[]
    responseFormat: APIResponseFormat
    execution: APIExecutionConfig
    secrets: APISecretSlot[]
    providerPreset: string | null
    createdAt: number
}

/** Safe list item. It intentionally contains no request body, headers, URL, or secret. */
export interface APIModelSummary {
    id: string
    name: string
    method: string
    endpointHost: string
    hasSecret: boolean
    createdAt: number
}

export interface APIModelEditorAuthorization {
    type: AuthorizationType
    headerName: string
    hasSecret: boolean
    valueEncoding?: BasicValueEncoding
}

/** Editable configuration returned to the renderer without credential material. */
export interface APIModelEditorData {
    id: string
    name: string
    url: string
    method: string
    headers: Record<string, string>
    body: string | null
    authorization: APIModelEditorAuthorization | null
    contentType: string | null
    imagePlaceholder: ImagePlaceholder
    responsePath: string | null
    requestBodyType: APIRequestBodyType
    multipartFields: APIMultipartField[]
    responseFormat: APIResponseFormat
    execution: APIExecutionConfig
    secrets: APISecretSlotEditor[]
    providerPreset: string | null
    createdAt: number
}

export type SecretChange =
    | { action: 'keep' }
    | { action: 'replace'; value: string }
    | { action: 'remove' }

export interface APIModelInputAuthorization {
    type: AuthorizationType
    headerName: string
    secret: SecretChange
    valueEncoding?: BasicValueEncoding
}

export interface APIModelInput {
    name: string
    url: string
    method: string
    headers: Record<string, string>
    body: string | null
    authorization: APIModelInputAuthorization | null
    contentType: string | null
    imagePlaceholder: ImagePlaceholder
    responsePath: string | null
    requestBodyType?: APIRequestBodyType
    multipartFields?: APIMultipartField[]
    responseFormat?: APIResponseFormat
    execution?: APIExecutionConfig
    secrets?: APISecretSlotInput[]
    providerPreset?: string | null
}

export interface APITestResult {
    success: boolean
    durationMs: number
    textPreview: string
    error?: AppError
}

export interface APIRecognitionResult {
    text: string
    success: boolean
    error?: AppError
}

export interface TranslateRequest {
    jobId: string
    text: string
    targetLang: string
    engine: TranslateEngine
    modelId: string | null
}

export interface TranslateResult {
    text: string
    success: boolean
    error?: AppError
}

export interface ElectronAPI {
    platform: NodeJS.Platform
    ping: () => Promise<string>
    minimize: () => void
    expand: () => void
    close: () => void
    capture: {
        start: () => void
        selectRegion: (selection: CaptureSelection) => void
        cancel: (sessionId: string) => void
        onComplete: (callback: (imageData: string) => void) => () => void
        onError: (callback: (error: string) => void) => () => void
    }
    settings: {
        get: () => Promise<AppSettings>
        set: <K extends WritableSettingKey>(key: K, value: AppSettings[K]) => Promise<AppSettings>
    }
    models: {
        list: () => Promise<APIModelSummary[]>
        add: (data: APIModelInput) => Promise<APIModelSummary>
        update: (id: string, data: APIModelInput) => Promise<APIModelSummary>
        delete: (id: string) => Promise<APIModelSummary[]>
        get: (id: string) => Promise<APIModelEditorData | null>
    }
    api: {
        call: (jobId: OCRJobId, modelId: string, imageData: string) => Promise<APIRecognitionResult>
        cancel: (jobId: OCRJobId) => void
        test: (jobId: OCRJobId, modelId: string | null, model: APIModelInput, imageData: string) => Promise<APITestResult>
    }
    translate: {
        call: (request: TranslateRequest) => Promise<TranslateResult>
        cancel: (jobId: string) => void
    }
    hotkey: {
        getStatus: () => Promise<HotkeyStatus>
        set: (accelerator: string) => Promise<HotkeyStatus>
        /** Pauses the global shortcut while a new combination is recorded. */
        setSuspended: (suspended: boolean) => void
    }
    clipboard: {
        /** Copies recognized text from the main process, which works while the window is hidden. */
        autoCopy: (text: string) => Promise<AutoCopyResult>
    }
    history: {
        list: () => Promise<HistoryEntry[]>
        /** Stores a result when the history setting is on; resolves to whether it was stored. */
        add: (text: string) => Promise<boolean>
        delete: (id: string) => Promise<HistoryEntry[]>
        clear: () => Promise<void>
    }
    notify: {
        /** Lets a hidden OCR7 tell the user that recognition failed. */
        ocrFailed: () => void
        /** Moves the progress bar of the corner notice while OCR7 runs hidden (0-100). */
        progress: (percent: number) => void
    }
    closeAfterCopy: () => void
    /** Present in builds that read text with the operating system's OCR instead of Tesseract. */
    ocr?: {
        recognize: (imageData: string, language: string) => Promise<OCRResult>
    }
}
