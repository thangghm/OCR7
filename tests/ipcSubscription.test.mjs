import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { subscribeToIpc } from '../electron/ipcSubscription.ts'

class FakeIpcRenderer extends EventEmitter {
    emitPayload(channel, payload) {
        this.emit(channel, {}, payload)
    }
}

test('disposer removes only its own listener and is idempotent', () => {
    const ipc = new FakeIpcRenderer()
    const received = []
    const disposeA = subscribeToIpc(ipc, 'capture:complete', value => received.push(`a:${value}`))
    const disposeB = subscribeToIpc(ipc, 'capture:complete', value => received.push(`b:${value}`))

    ipc.emitPayload('capture:complete', 'first')
    disposeA()
    disposeA()
    ipc.emitPayload('capture:complete', 'second')

    assert.deepEqual(received, ['a:first', 'b:first', 'b:second'])
    assert.equal(ipc.listenerCount('capture:complete'), 1)
    disposeB()
    assert.equal(ipc.listenerCount('capture:complete'), 0)
})

test('twenty mount and cleanup cycles leave no capture listeners', () => {
    const ipc = new FakeIpcRenderer()
    let calls = 0
    for (let index = 0; index < 20; index++) {
        const dispose = subscribeToIpc(ipc, 'capture:complete', () => calls++)
        dispose()
    }
    ipc.emitPayload('capture:complete', 'ignored')
    assert.equal(calls, 0)
    assert.equal(ipc.listenerCount('capture:complete'), 0)
})
