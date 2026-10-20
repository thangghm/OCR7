import { contextBridge, ipcRenderer } from 'electron'
import type {
    APIModelEditorData,
    APIModelInput,
    APIModelSummary,
    APIRecognitionResult,
    APITestResult,
    AppErrorCode,
    AppSettings,
    CaptureSelection,
    AutoCopyResult,
    ElectronAPI,
    HistoryEntry,
    HotkeyStatus,
    IPCResult,
    TranslateRequest,
    TranslateResult,
    WritableSettingKey,
} from '../shared/contracts'
import { subscribeToIpc, Unsubscribe } from './ipcSubscription'

class BridgeError extends Error {
    constructor(public readonly code: AppErrorCode, message: string) {
        super(message)
        this.name = 'BridgeError'
    }
}

function unwrap<T>(result: IPCResult<T>): T {
    if (result.ok) return result.value
    throw new BridgeError(result.error.code, result.error.message)
}

async function invoke<T>(channel: string, ...args: unknown[]): Promise<T> {
    const result = await ipcRenderer.invoke(channel, ...args) as IPCResult<T>
    if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean') {
        throw new BridgeError('INTERNAL_ERROR', 'Invalid response from the main process')
    }
    return unwrap(result)
}

const electronApi: ElectronAPI = {
    platform: process.platform,
    ping: () => invoke<string>('ping'),
    minimize: () => ipcRenderer.send('window:minimize'),
    expand: () => ipcRenderer.send('window:expand'),
    close: () => ipcRenderer.send('window:close'),

    capture: {
        start: () => ipcRenderer.send('capture:start'),
        selectRegion: (selection: CaptureSelection) => ipcRenderer.send('capture:region', selection),
        cancel: (sessionId: string) => ipcRenderer.send('capture:cancel', sessionId),
        onComplete: (callback: (imageData: string) => void): Unsubscribe =>
            subscribeToIpc(ipcRenderer, 'capture:complete', callback),
        onError: (callback: (error: string) => void): Unsubscribe =>
            subscribeToIpc(ipcRenderer, 'capture:error', callback),
    },

    settings: {
        get: () => invoke<AppSettings>('settings:get'),
        set: <K extends WritableSettingKey>(key: K, value: AppSettings[K]) =>
            invoke<AppSettings>('settings:set', key, value),
    },

    models: {
        list: () => invoke<APIModelSummary[]>('models:list'),
        add: (model: APIModelInput) => invoke<APIModelSummary>('models:add', model),
        update: (id: string, model: APIModelInput) =>
            invoke<APIModelSummary>('models:update', id, model),
        delete: (id: string) => invoke<APIModelSummary[]>('models:delete', id),
        get: (id: string) => invoke<APIModelEditorData | null>('models:get', id),
    },

    api: {
        call: (jobId: string, modelId: string, imageData: string) =>
            invoke<APIRecognitionResult>('api:call', jobId, modelId, imageData),
        cancel: (jobId: string) => ipcRenderer.send('api:cancel', jobId),
        test: (jobId: string, modelId: string | null, model: APIModelInput, imageData: string) =>
            invoke<APITestResult>('api:test', jobId, modelId, model, imageData),
    },

    translate: {
        call: (request: TranslateRequest) => invoke<TranslateResult>('translate:call', request),
        cancel: (jobId: string) => ipcRenderer.send('translate:cancel', jobId),
    },

    hotkey: {
        getStatus: () => invoke<HotkeyStatus>('hotkey:getStatus'),
        set: (accelerator: string) => invoke<HotkeyStatus>('hotkey:set', accelerator),
        setSuspended: (suspended: boolean) => ipcRenderer.send('hotkey:setSuspended', suspended),
    },

    clipboard: {
        autoCopy: (text: string) => invoke<AutoCopyResult>('clipboard:autoCopy', text),
    },

    history: {
        list: () => invoke<HistoryEntry[]>('history:list'),
        add: (text: string) => invoke<boolean>('history:add', text),
        delete: (id: string) => invoke<HistoryEntry[]>('history:delete', id),
        clear: () => invoke<void>('history:clear'),
    },

    notify: {
        ocrFailed: () => ipcRenderer.send('notify:ocrFailed'),
        progress: (percent: number) => ipcRenderer.send('notify:progress', percent),
    },

    closeAfterCopy: () => ipcRenderer.send('window:closeAfterCopy'),
}

contextBridge.exposeInMainWorld('electron', electronApi)
