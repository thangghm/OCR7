import type {
    BrowserWindow,
    IpcMain,
    IpcMainEvent,
    IpcMainInvokeEvent,
} from 'electron'
import type { AppSettings, AutoCopyResult, CaptureSelection, HistoryEntry, HotkeyStatus, IPCResult } from '../../shared/contracts.ts'
import { err, ok } from '../../shared/contracts.ts'
import {
    ContractValidationError,
    validateCaptureRegion,
    validateCaptureSessionId,
    validateClipboardText,
    validateHistoryId,
    validateProgressPercent,
    validateHistoryText,
    validateImageData,
    validateJobId,
    validateModelId,
    validateSettingUpdate,
    validateTranslateJobId,
    validateTranslateRequest,
} from '../../shared/validation.ts'
import type { APIRequestRegistry } from '../services/APIRequestRegistry'
import type { APIServiceMain } from '../services/APIServiceMain'
import type { TranslationServiceMain } from '../services/TranslationServiceMain'
import { HotkeyError } from '../services/HotkeyManager.ts'
import { ModelRepository, ModelRepositoryError } from '../services/ModelRepository.ts'
import { canUseIpc } from './security.ts'
import type { IpcCapability } from './security.ts'

interface SettingsAccess {
    get(): AppSettings
    set<K extends keyof AppSettings>(key: K, value: AppSettings[K]): AppSettings
}

interface HistoryAccess {
    list(): HistoryEntry[]
    add(text: string): boolean
    delete(id: string): HistoryEntry[]
    trim(): void
    clear(): void
}

interface HotkeyAccess {
    getStatus(): HotkeyStatus
    set(accelerator: string): HotkeyStatus
    setSuspended(suspended: boolean): void
}

interface RegisterAppIpcOptions {
    ipcMain: IpcMain
    getMainWindow: () => BrowserWindow | null
    getOverlayWindows: () => BrowserWindow[]
    minimizeMainWindow: () => void
    toggleMainWindowSize: () => void
    hideMainWindow: () => void
    startCapture: () => void
    cancelCapture: (sessionId: string) => void
    captureRegion: (selection: CaptureSelection) => Promise<void>
    closeAfterCopy: () => void
    settings: SettingsAccess
    autoCopy: (text: string) => AutoCopyResult
    notifyOcrFailed: () => void
    notifyProgress: (percent: number) => void
    hotkeys: HotkeyAccess
    history: HistoryAccess
    models: ModelRepository
    apiRequests: APIRequestRegistry
    apiService: APIServiceMain
    translationService: TranslationServiceMain
    applyStartWithSystem: (enabled?: boolean) => void
}

type HandlerDisposer = () => void

function toError(error: unknown): IPCResult<never> {
    if (error instanceof ContractValidationError) return err('INVALID_REQUEST', error.message)
    if (error instanceof ModelRepositoryError || error instanceof HotkeyError) return err(error.code, error.message)
    console.warn('[IPC] handler failed', { reason: 'internal' })
    return err('INTERNAL_ERROR', 'The operation could not be completed')
}

function senderContext(
    event: IpcMainEvent | IpcMainInvokeEvent,
    getMainWindow: () => BrowserWindow | null,
    getOverlayWindows: () => BrowserWindow[],
) {
    return {
        senderId: event.sender.id,
        senderFrameId: event.senderFrame?.routingId ?? -1,
        mainFrameId: event.sender.mainFrame.routingId,
        mainWindowSenderId: getMainWindow()?.webContents.id ?? null,
        overlaySenderIds: new Set(getOverlayWindows().map(window => window.webContents.id)),
    }
}

function authorized(
    event: IpcMainEvent | IpcMainInvokeEvent,
    capability: IpcCapability,
    options: RegisterAppIpcOptions,
): boolean {
    const allowed = canUseIpc(capability, senderContext(event, options.getMainWindow, options.getOverlayWindows))
    if (!allowed) console.warn('[IPC] rejected sender', { capability })
    return allowed
}

export function registerAppIpc(options: RegisterAppIpcOptions): HandlerDisposer {
    const { ipcMain } = options
    const handledChannels: string[] = []
    const listeners: Array<{ channel: string; listener: (event: IpcMainEvent, ...args: unknown[]) => void }> = []

    const handle = <T>(
        channel: string,
        capability: IpcCapability,
        handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<T> | T,
    ) => {
        ipcMain.handle(channel, async (event, ...args): Promise<IPCResult<T>> => {
            if (!authorized(event, capability, options)) return err('FORBIDDEN', 'IPC sender is not allowed')
            try {
                return ok(await handler(event, ...args))
            } catch (error) {
                return toError(error)
            }
        })
        handledChannels.push(channel)
    }

    const on = (
        channel: string,
        capability: IpcCapability,
        listener: (event: IpcMainEvent, ...args: unknown[]) => void,
    ) => {
        const secured = (event: IpcMainEvent, ...args: unknown[]) => {
            if (!authorized(event, capability, options)) return
            try {
                listener(event, ...args)
            } catch {
                console.warn('[IPC] event rejected', { channel, reason: 'invalid-request' })
            }
        }
        ipcMain.on(channel, secured)
        listeners.push({ channel, listener: secured })
    }

    handle('ping', 'main', () => 'pong')
    on('window:minimize', 'main', () => options.minimizeMainWindow())
    on('window:expand', 'main', () => options.toggleMainWindowSize())
    on('window:close', 'main', () => options.hideMainWindow())
    on('window:closeAfterCopy', 'main', () => options.closeAfterCopy())

    handle('settings:get', 'main', () => options.settings.get())
    handle('settings:set', 'main', (_event, key, value) => {
        const update = validateSettingUpdate(key, value)
        if (update.key === 'startWithSystem') options.applyStartWithSystem(update.value as boolean)
        const settings = options.settings.set(update.key, update.value)
        if (update.key === 'historyLimit') options.history.trim()
        return settings
    })

    handle('clipboard:autoCopy', 'main', (_event, text) => options.autoCopy(validateClipboardText(text)))
    on('notify:ocrFailed', 'main', () => options.notifyOcrFailed())
    on('notify:progress', 'main', (_event, percent) => options.notifyProgress(validateProgressPercent(percent)))

    handle('history:list', 'main', () => options.history.list())
    handle('history:add', 'main', (_event, text) => {
        const validated = validateHistoryText(text)
        // The setting is checked here, not in the renderer, so a stale window cannot keep recording.
        if (!options.settings.get().historyEnabled) return false
        return options.history.add(validated)
    })
    handle('history:delete', 'main', (_event, id) => options.history.delete(validateHistoryId(id)))
    handle('history:clear', 'main', () => options.history.clear())

    handle('hotkey:getStatus', 'main', () => options.hotkeys.getStatus())
    handle('hotkey:set', 'main', (_event, accelerator) => {
        if (typeof accelerator !== 'string') throw new ContractValidationError('Shortcut must be text')
        // The shortcut is saved only after the operating system accepted it.
        const status = options.hotkeys.set(accelerator)
        options.settings.set('captureHotkey', status.accelerator)
        return status
    })
    on('hotkey:setSuspended', 'main', (_event, suspended) => {
        if (typeof suspended !== 'boolean') throw new ContractValidationError('Suspend flag must be boolean')
        options.hotkeys.setSuspended(suspended)
    })

    handle('models:list', 'main', () => options.models.list())
    handle('models:get', 'main', (_event, id) => options.models.getEditorData(validateModelId(id)))
    handle('models:add', 'main', (_event, model) => options.models.add(model))
    handle('models:update', 'main', (_event, id, model) => options.models.update(validateModelId(id), model))
    handle('models:delete', 'main', (_event, id) => options.models.delete(validateModelId(id)))

    on('capture:start', 'main', () => options.startCapture())
    on('capture:cancel', 'overlay', (_event, sessionId) => {
        options.cancelCapture(validateCaptureSessionId(sessionId))
    })
    on('capture:region', 'overlay', (_event, ...args) => {
        const selection = validateCaptureRegion(args)
        void options.captureRegion(selection)
    })

    handle('api:call', 'main', async (event, jobIdValue, modelIdValue, imageValue) => {
        const jobId = validateJobId(jobIdValue)
        const modelId = validateModelId(modelIdValue)
        const imageData = validateImageData(imageValue)
        const model = options.models.getRuntimeModel(modelId)
        if (!model) throw new ModelRepositoryError('NOT_FOUND', 'API model was not found')

        const controller = options.apiRequests.start(event.sender.id, jobId)
        const cancelWhenRendererCloses = () => options.apiRequests.cancelOwner(event.sender.id)
        event.sender.once('destroyed', cancelWhenRendererCloses)
        try {
            return await options.apiService.recognize(model, imageData, undefined, { signal: controller.signal })
        } finally {
            event.sender.removeListener('destroyed', cancelWhenRendererCloses)
            options.apiRequests.finish(event.sender.id, jobId, controller)
        }
    })

    handle('api:test', 'main', async (event, jobIdValue, modelIdValue, modelValue, imageValue) => {
        const jobId = validateJobId(jobIdValue)
        const modelId = modelIdValue === null ? null : validateModelId(modelIdValue)
        const imageData = validateImageData(imageValue)
        const model = options.models.createRuntimeDraft(modelId, modelValue)
        const controller = options.apiRequests.start(event.sender.id, jobId)
        const cancelWhenRendererCloses = () => options.apiRequests.cancelOwner(event.sender.id)
        event.sender.once('destroyed', cancelWhenRendererCloses)
        try {
            return await options.apiService.test(model, imageData, { signal: controller.signal, timeoutMs: 30_000 })
        } finally {
            event.sender.removeListener('destroyed', cancelWhenRendererCloses)
            options.apiRequests.finish(event.sender.id, jobId, controller)
        }
    })

    on('api:cancel', 'main', (event, jobIdValue) => {
        const jobId = validateJobId(jobIdValue)
        options.apiRequests.cancel(event.sender.id, jobId)
    })

    handle('translate:call', 'main', async (event, requestValue) => {
        const request = validateTranslateRequest(requestValue)
        const model = request.engine === 'model' && request.modelId
            ? options.models.getRuntimeModel(request.modelId)
            : null
        if (request.engine === 'model' && !model) {
            throw new ModelRepositoryError('NOT_FOUND', 'Translation model was not found')
        }

        const controller = options.apiRequests.start(event.sender.id, request.jobId)
        const cancelWhenRendererCloses = () => options.apiRequests.cancelOwner(event.sender.id)
        event.sender.once('destroyed', cancelWhenRendererCloses)
        try {
            return await options.translationService.translate(request, model, { signal: controller.signal })
        } finally {
            event.sender.removeListener('destroyed', cancelWhenRendererCloses)
            options.apiRequests.finish(event.sender.id, request.jobId, controller)
        }
    })

    on('translate:cancel', 'main', (event, jobIdValue) => {
        options.apiRequests.cancel(event.sender.id, validateTranslateJobId(jobIdValue))
    })

    return () => {
        for (const channel of handledChannels) ipcMain.removeHandler(channel)
        for (const { channel, listener } of listeners) ipcMain.removeListener(channel, listener)
    }
}
