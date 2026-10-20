import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { registerAppIpc } from '../electron/ipc/registerAppIpc.ts'

beforeEach(t => t.mock.method(console, 'warn', () => {}))

class FakeIpcMain {
    handlers = new Map()
    listeners = new Map()
    handle(channel, handler) { this.handlers.set(channel, handler) }
    removeHandler(channel) { this.handlers.delete(channel) }
    on(channel, listener) { this.listeners.set(channel, listener) }
    removeListener(channel, listener) {
        if (this.listeners.get(channel) === listener) this.listeners.delete(channel)
    }
}

const webContents = id => ({ id, mainFrame: { routingId: 1 } })
const event = (id, frameId = 1) => ({
    sender: {
        ...webContents(id),
        once() {},
        removeListener() {},
    },
    senderFrame: { routingId: frameId },
})

function setup() {
    const ipcMain = new FakeIpcMain()
    const calls = { history: [], historyDeleted: [], historyCleared: 0, historyTrimmed: 0, historyEnabled: true, copied: [], failureNotices: 0, progress: [], hotkeySet: [], suspended: [], settingWrites: 0, api: 0, apiTest: 0, draft: 0, capture: 0, translate: 0, cancelled: [], translateModel: null }
    const mainWindow = { webContents: webContents(10) }
    const overlay = { webContents: webContents(20) }
    const options = {
        ipcMain,
        getMainWindow: () => mainWindow,
        getOverlayWindows: () => [overlay],
        minimizeMainWindow() {},
        toggleMainWindowSize() {},
        hideMainWindow() {},
        startCapture: () => { calls.capture++ },
        cancelCapture() {},
        async captureRegion() {},
        closeAfterCopy() {},
        settings: {
            get: () => ({ ocrQuality: 'fast', closeAfterCopy: false, startWithSystem: false, historyEnabled: calls.historyEnabled }),
            set: () => {
                calls.settingWrites++
                return { ocrQuality: 'fast', closeAfterCopy: false, startWithSystem: false }
            },
        },
        autoCopy: text => {
            calls.copied.push(text)
            return { copied: text.trim() !== '', length: text.length }
        },
        notifyOcrFailed: () => { calls.failureNotices++ },
        notifyProgress: percent => { calls.progress.push(percent) },
        history: {
            list: () => [],
            add: text => { calls.history.push(text); return true },
            delete: id => { calls.historyDeleted.push(id); return [] },
            trim: () => { calls.historyTrimmed++ },
            clear: () => { calls.historyCleared++ },
        },
        hotkeys: {
            getStatus: () => ({ accelerator: '', registered: false }),
            set: accelerator => {
                calls.hotkeySet.push(accelerator)
                return { accelerator, registered: true }
            },
            setSuspended: suspended => { calls.suspended.push(suspended) },
        },
        models: {
            list: () => [],
            getEditorData: () => null,
            add: () => { throw new Error('not used') },
            update: () => { throw new Error('not used') },
            delete: () => [],
            getRuntimeModel: () => { throw new Error('model lookup must not run for invalid image input') },
            createRuntimeDraft: () => {
                calls.draft++
                return { id: 'model_draft' }
            },
        },
        apiRequests: {
            start: () => new AbortController(),
            finish() {},
            cancel: (_owner, jobId) => { calls.cancelled.push(jobId) },
            cancelOwner() {},
        },
        apiService: {
            recognize: () => { calls.api++; throw new Error('not used') },
            test: async () => {
                calls.apiTest++
                return { success: true, durationMs: 1, textPreview: 'fixture' }
            },
        },
        translationService: {
            translate: async (request, model) => {
                calls.translate++
                calls.translateModel = model
                return { success: true, text: 'xin chao ' + request.text.length }
            },
        },
        applyStartWithSystem() {},
    }
    const dispose = registerAppIpc(options)
    return { ipcMain, calls, dispose }
}

test('malformed settings and API payloads are rejected before side effects', async () => {
    const { ipcMain, calls, dispose } = setup()
    const settingsResult = await ipcMain.handlers.get('settings:set')(event(10), 'startWithSystem', 'yes')
    assert.deepEqual(settingsResult, {
        ok: false,
        error: { code: 'INVALID_REQUEST', message: 'Setting value must be boolean' },
    })
    assert.equal(calls.settingWrites, 0)

    const apiResult = await ipcMain.handlers.get('api:call')(
        event(10),
        'ocr_fixture',
        'model_fixture',
        'https://example.test/not-image-data',
    )
    assert.equal(apiResult.ok, false)
    assert.equal(apiResult.error.code, 'INVALID_REQUEST')
    assert.equal(calls.api, 0)

    const testResult = await ipcMain.handlers.get('api:test')(
        event(10),
        'ocr_fixture',
        null,
        {},
        'https://example.test/not-image-data',
    )
    assert.equal(testResult.ok, false)
    assert.equal(testResult.error.code, 'INVALID_REQUEST')
    assert.equal(calls.draft, 0)
    assert.equal(calls.apiTest, 0)
    dispose()
})

test('connection test validates a draft and returns only the safe test result', async () => {
    const { ipcMain, calls, dispose } = setup()
    const result = await ipcMain.handlers.get('api:test')(
        event(10),
        'ocr_fixture',
        null,
        { fixture: true },
        'data:image/png;base64,AA==',
    )

    assert.deepEqual(result, {
        ok: true,
        value: { success: true, durationMs: 1, textPreview: 'fixture' },
    })
    assert.equal(calls.draft, 1)
    assert.equal(calls.apiTest, 1)
    dispose()
})

test('sender capabilities prevent overlays from calling main APIs and main window from selecting regions', async () => {
    const { ipcMain, calls, dispose } = setup()
    const result = await ipcMain.handlers.get('settings:get')(event(20))
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'FORBIDDEN')

    ipcMain.listeners.get('capture:start')(event(20))
    ipcMain.listeners.get('capture:region')(event(10), {
        sessionId: 'capture_fixture', displayId: '1', x: 1, y: 2, width: 3, height: 4,
    })
    ipcMain.listeners.get('capture:region')(event(20), {
        sessionId: 'capture_fixture', displayId: 'invalid', x: 1, y: 2, width: 3, height: 4,
    })
    assert.equal(calls.capture, 0)
    dispose()
})

test('translate:call validates input before any side effect and returns the service result', async () => {
    const { ipcMain, calls, dispose } = setup()
    const call = ipcMain.handlers.get('translate:call')
    const valid = { jobId: 'tr_1', text: 'hello', targetLang: 'vi', engine: 'mymemory', modelId: null }

    for (const bad of [
        null,
        { ...valid, jobId: 'ocr_1' },
        { ...valid, text: '   ' },
        { ...valid, targetLang: 'xx' },
        { ...valid, engine: 'google' },
        { ...valid, engine: 'model', modelId: 'not-a-model' },
    ]) {
        const result = await call(event(10), bad)
        assert.equal(result.ok, false)
        assert.equal(result.error.code, 'INVALID_REQUEST')
    }
    assert.equal(calls.translate, 0)

    const result = await call(event(10), valid)
    assert.deepEqual(result, { ok: true, value: { success: true, text: 'xin chao 5' } })
    assert.equal(calls.translate, 1)
    dispose()
})

test('translate channels reject the overlay sender and translate:cancel validates the job ID', async () => {
    const { ipcMain, calls, dispose } = setup()
    const valid = { jobId: 'tr_1', text: 'hello', targetLang: 'vi', engine: 'mymemory', modelId: null }
    const forbidden = await ipcMain.handlers.get('translate:call')(event(20), valid)
    assert.equal(forbidden.error.code, 'FORBIDDEN')
    assert.equal(calls.translate, 0)

    const cancel = ipcMain.listeners.get('translate:cancel')
    cancel(event(20), 'tr_1')
    cancel(event(10), 'ocr_1')
    assert.deepEqual(calls.cancelled, [])
    cancel(event(10), 'tr_1')
    assert.deepEqual(calls.cancelled, ['tr_1'])
    dispose()
})

test('hotkey channels validate input, check the sender, and only save accepted shortcuts', async () => {
    const { ipcMain, calls, dispose } = setup()
    assert.deepEqual(await ipcMain.handlers.get('hotkey:set')(event(10), 42), {
        ok: false,
        error: { code: 'INVALID_REQUEST', message: 'Shortcut must be text' },
    })
    assert.equal(calls.hotkeySet.length, 0)

    const forbidden = await ipcMain.handlers.get('hotkey:set')(event(20), 'CommandOrControl+Alt+Shift+K')
    assert.equal(forbidden.ok, false)
    assert.equal(forbidden.error.code, 'FORBIDDEN')
    assert.equal(calls.hotkeySet.length, 0)

    const saved = await ipcMain.handlers.get('hotkey:set')(event(10), 'CommandOrControl+Alt+Shift+K')
    assert.deepEqual(saved, { ok: true, value: { accelerator: 'CommandOrControl+Alt+Shift+K', registered: true } })
    assert.equal(calls.settingWrites, 1)

    // The generic settings channel must not be able to store a shortcut the OS never accepted.
    const direct = await ipcMain.handlers.get('settings:set')(event(10), 'captureHotkey', 'CommandOrControl+Alt+Shift+K')
    assert.equal(direct.ok, false)
    assert.equal(calls.settingWrites, 1)

    ipcMain.listeners.get('hotkey:setSuspended')(event(10), 'yes')
    ipcMain.listeners.get('hotkey:setSuspended')(event(20), true)
    ipcMain.listeners.get('hotkey:setSuspended')(event(10), true)
    assert.deepEqual(calls.suspended, [true])
    dispose()
})

test('auto-copy and failure notices accept only the main window and bounded text', async () => {
    const { ipcMain, calls, dispose } = setup()
    const bad = await ipcMain.handlers.get('clipboard:autoCopy')(event(10), { text: 'not a string' })
    assert.equal(bad.ok, false)
    assert.equal(bad.error.code, 'INVALID_REQUEST')
    const tooLong = await ipcMain.handlers.get('clipboard:autoCopy')(event(10), 'x'.repeat(2_000_001))
    assert.equal(tooLong.ok, false)
    const foreign = await ipcMain.handlers.get('clipboard:autoCopy')(event(20), 'hello')
    assert.equal(foreign.error.code, 'FORBIDDEN')
    assert.equal(calls.copied.length, 0)

    assert.deepEqual(await ipcMain.handlers.get('clipboard:autoCopy')(event(10), 'hello'), {
        ok: true,
        value: { copied: true, length: 5 },
    })
    assert.deepEqual(calls.copied, ['hello'])

    ipcMain.listeners.get('notify:ocrFailed')(event(20))
    assert.equal(calls.failureNotices, 0)
    ipcMain.listeners.get('notify:ocrFailed')(event(10))
    assert.equal(calls.failureNotices, 1)

    ipcMain.listeners.get('notify:progress')(event(20), 40)
    ipcMain.listeners.get('notify:progress')(event(10), 40.4)
    ipcMain.listeners.get('notify:progress')(event(10), 250)
    ipcMain.listeners.get('notify:progress')(event(10), 'x')
    assert.deepEqual(calls.progress, [40, 100])
    dispose()
})

test('history channels validate input, check the sender, and honour the history setting', async () => {
    const { ipcMain, calls, dispose } = setup()
    const add = ipcMain.handlers.get('history:add')
    assert.equal((await add(event(10), 42)).ok, false)
    assert.equal((await add(event(20), 'hello')).error.code, 'FORBIDDEN')
    assert.equal((await add(event(10), 'x'.repeat(200_001))).ok, false)
    assert.deepEqual(calls.history, [])

    assert.deepEqual(await add(event(10), 'hello'), { ok: true, value: true })
    assert.deepEqual(calls.history, ['hello'])

    calls.historyEnabled = false
    assert.deepEqual(await add(event(10), 'ignored'), { ok: true, value: false })
    assert.deepEqual(calls.history, ['hello'])

    assert.equal((await ipcMain.handlers.get('history:delete')(event(10), '../etc')).ok, false)
    assert.deepEqual(calls.historyDeleted, [])
    assert.equal((await ipcMain.handlers.get('history:delete')(event(10), 'hist_1_1')).ok, true)
    assert.deepEqual(calls.historyDeleted, ['hist_1_1'])

    assert.equal((await ipcMain.handlers.get('history:clear')(event(20))).ok, false)
    assert.equal(calls.historyCleared, 0)
    assert.equal((await ipcMain.handlers.get('history:clear')(event(10))).ok, true)
    assert.equal(calls.historyCleared, 1)

    // A new history limit trims the stored results right away; other settings leave them alone.
    assert.equal((await ipcMain.handlers.get('settings:set')(event(10), 'historyLimit', 5)).ok, true)
    assert.equal(calls.historyTrimmed, 1)
    assert.equal((await ipcMain.handlers.get('settings:set')(event(10), 'historyLimit', 51)).ok, false)
    assert.equal((await ipcMain.handlers.get('settings:set')(event(10), 'autoCopy', true)).ok, true)
    assert.equal(calls.historyTrimmed, 1)
    dispose()
})
