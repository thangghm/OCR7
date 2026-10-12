/// <reference types="vite/client" />

/**
 * Type definitions for Electron API exposed via preload
 */

interface AppSettings {
    ocrQuality: 'fast' | 'best'
    closeAfterCopy: boolean
    startWithSystem: boolean
}

interface CaptureAPI {
    start: () => void
    selectRegion: (x: number, y: number, width: number, height: number) => void
    cancel: () => void
    onComplete: (callback: (imageData: string) => void) => () => void
    onError: (callback: (error: string) => void) => () => void
}

interface SettingsAPI {
    get: () => Promise<AppSettings>
    set: (key: keyof AppSettings, value: unknown) => Promise<AppSettings>
}

interface APIModelData {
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

interface ModelsAPI {
    list: () => Promise<APIModelData[]>
    add: (data: Omit<APIModelData, 'id' | 'createdAt'>) => Promise<APIModelData>
    update: (id: string, data: Omit<APIModelData, 'id' | 'createdAt'>) => Promise<APIModelData>
    delete: (id: string) => Promise<APIModelData[]>
    get: (id: string) => Promise<APIModelData | null>
}

interface ApiAPI {
    call: (jobId: string, modelId: string, imageData: string) => Promise<{ text: string; success: boolean; error?: string }>
    cancel: (jobId: string) => void
}

interface ElectronAPI {
    ping: () => Promise<string>
    minimize: () => void
    expand: () => void
    close: () => void
    capture: CaptureAPI
    settings: SettingsAPI
    models: ModelsAPI
    api: ApiAPI
    closeAfterCopy: () => void
}

declare global {
    interface Window {
        electron: ElectronAPI
    }
}

export { AppSettings }

