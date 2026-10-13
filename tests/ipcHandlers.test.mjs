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
    const calls = { settingWrites: 0, api: 0, capture: 0 }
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
            get: () => ({ ocrQuality: 'fast', closeAfterCopy: false, startWithSystem: false }),
            set: () => {
                calls.settingWrites++
                return { ocrQuality: 'fast', closeAfterCopy: false, startWithSystem: false }
            },
        },
        models: {
            list: () => [],
            getEditorData: () => null,
            add: () => { throw new Error('not used') },
            update: () => { throw new Error('not used') },
            delete: () => [],
            getRuntimeModel: () => { throw new Error('model lookup must not run for invalid image input') },
        },
        apiRequests: {},
        apiService: { recognize: () => { calls.api++; throw new Error('not used') } },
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
