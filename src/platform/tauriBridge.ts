/**
 * Implements the `window.electron` contract on top of Tauri, so the React UI runs unchanged in the
 * Tauri build. Capture, OCR, settings, API models and translation go to the Rust side, which also
 * keeps the credentials of saved models.
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type {
    APIRecognitionResult,
    APITestResult,
    AppSettings,
    ElectronAPI,
    HistoryEntry,
    HotkeyStatus,
    OCRResult,
    TranslateResult,
} from '../../shared/contracts'
import { checkHotkey } from '../../shared/hotkey'
import { addHistoryEntry, isHistoryId, normalizeHistory } from '../../shared/history'
import { normalizeSettings } from '../../shared/settings'
import { validateSettingUpdate } from '../../shared/validation'

/** Rust commands fail with plain text; the UI reads `error.message`, so the text becomes an Error. */
async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    try {
        return await invoke<T>(command, args)
    } catch (error) {
        throw error instanceof Error ? error : new Error(typeof error === 'string' ? error : 'The request failed')
    }
}

function subscribe<T>(event: string, callback: (payload: T) => void): () => void {
    let unlisten: (() => void) | null = null
    let cancelled = false
    void listen<T>(event, message => callback(message.payload)).then(stop => {
        if (cancelled) stop()
        else unlisten = stop
    })
    return () => {
        cancelled = true
        unlisten?.()
    }
}

async function readSettings(): Promise<AppSettings> {
    return normalizeSettings(await invoke<unknown>('store_read', { name: 'settings' }))
}

async function readHistory(): Promise<HistoryEntry[]> {
    const settings = await readSettings()
    return normalizeHistory(await invoke<unknown>('store_read', { name: 'history' }), settings.historyLimit)
}

function writeStore(name: string, value: unknown): Promise<void> {
    return invoke('store_write', { name, value })
}

let historySequence = 0

const tauriApi: ElectronAPI = {
    // Replaced by the real platform in installTauriBridge.
    platform: 'darwin',
    ping: async () => 'pong',
    minimize: () => void invoke('window_minimize'),
    expand: () => void invoke('window_toggle_size'),
    close: () => void invoke('window_hide'),

    capture: {
        start: () => void invoke('capture_start'),
        selectRegion: selection => void invoke('capture_region', { selection }),
        cancel: sessionId => void invoke('capture_cancel', { sessionId }),
        onComplete: callback => subscribe<string>('capture:complete', callback),
        onError: callback => subscribe<string>('capture:error', callback),
    },

    settings: {
        get: readSettings,
        set: async (key, value) => {
            const update = validateSettingUpdate(key, value)
            // The system's sign-in list is changed first, so a refusal leaves the saved setting as it was.
            if (update.key === 'startWithSystem') await call('autostart_apply', { enabled: update.value })
            const next = { ...await readSettings(), [update.key]: update.value }
            await writeStore('settings', next)
            if (update.key === 'historyLimit') await writeStore('history', await readHistory())
            return next
        },
    },

    // The Rust side checks every input again and keeps credentials in the operating system's store.
    models: {
        list: () => call('models_list'),
        add: model => call('models_add', { model }),
        update: (id, model) => call('models_update', { id, model }),
        delete: id => call('models_delete', { id }),
        get: id => call('models_get', { id }),
    },

    // Requests are built and sent by Rust from the saved model, so credentials never reach the page.
    api: {
        call: (jobId, modelId, imageData) => call<APIRecognitionResult>('api_call', { jobId, modelId, imageData }),
        cancel: jobId => void call('api_cancel', { jobId }).catch(() => undefined),
        test: (jobId, modelId, model, imageData) => call<APITestResult>('api_test', { jobId, modelId, model, imageData }),
    },

    translate: {
        call: request => call<TranslateResult>('translate_call', { request }),
        cancel: jobId => void call('translate_cancel', { jobId }).catch(() => undefined),
    },

    hotkey: {
        getStatus: () => invoke('hotkey_status'),
        set: async accelerator => {
            // The same rules as the Electron build; an empty value turns the shortcut off.
            const checked = accelerator === ''
                ? { ok: true as const, accelerator: '' }
                : checkHotkey(accelerator, window.electron.platform)
            if (!checked.ok) throw new Error(checked.reason)
            return invoke<HotkeyStatus>('hotkey_set', { accelerator: checked.accelerator })
        },
        setSuspended: suspended => void invoke('hotkey_set_suspended', { suspended }),
    },

    history: {
        list: readHistory,
        add: async text => {
            const settings = await readSettings()
            if (!settings.historyEnabled) return false
            const current = await readHistory()
            const now = Date.now()
            const next = addHistoryEntry(current, text, `hist_${now}_${++historySequence}`, now, settings.historyLimit)
            if (next === current) return false
            await writeStore('history', next)
            return true
        },
        delete: async id => {
            if (!isHistoryId(id)) throw new Error('History id is invalid')
            const next = (await readHistory()).filter(entry => entry.id !== id)
            await writeStore('history', next)
            return next
        },
        clear: () => writeStore('history', []),
    },

    // Hides the window only when the "close after copy" setting is on, as in the Electron build.
    closeAfterCopy: () => {
        void readSettings()
            .then(settings => (settings.closeAfterCopy ? invoke('window_hide') : undefined))
            .catch(() => undefined)
    },

    // Apple Vision on macOS; removed on platforms without a native OCR, so Tesseract is used.
    ocr: {
        recognize: (imageData, language) => invoke<OCRResult>('ocr_recognize', { imageData, language }),
    },
}

interface PlatformInfo {
    platform: NodeJS.Platform
    nativeOcr: boolean
}

export async function installTauriBridge(): Promise<void> {
    const info = await invoke<PlatformInfo>('platform_info')
    const { ocr, ...rest } = tauriApi
    window.electron = { ...rest, platform: info.platform, ...(info.nativeOcr ? { ocr } : {}) }
}
