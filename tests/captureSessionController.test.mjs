import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CaptureSessionController } from '../electron/services/CaptureSessionController.ts'

function fakeTimers() {
    let nextHandle = 1
    const callbacks = new Map()
    return {
        schedule(callback) {
            const handle = nextHandle++
            callbacks.set(handle, callback)
            return handle
        },
        cancel(handle) { callbacks.delete(handle) },
        run(handle) {
            const callback = callbacks.get(handle)
            callbacks.delete(handle)
            callback?.()
        },
        handles() { return [...callbacks.keys()] },
    }
}

test('starting a new capture clears the previous preparation timer', () => {
    const timers = fakeTimers()
    const ids = ['capture_first', 'capture_second']
    const ready = []
    const sessions = new CaptureSessionController(
        () => ids.shift(),
        callback => timers.schedule(callback),
        handle => timers.cancel(handle),
    )

    sessions.begin(id => ready.push(id))
    const [firstTimer] = timers.handles()
    sessions.begin(id => ready.push(id))
    const [secondTimer] = timers.handles()

    assert.notEqual(firstTimer, secondTimer)
    timers.run(firstTimer)
    timers.run(secondTimer)
    assert.deepEqual(ready, ['capture_second'])
    assert.deepEqual(sessions.snapshot, { id: 'capture_second', phase: 'selecting' })
})

test('only the active selecting session can claim a capture', () => {
    const timers = fakeTimers()
    const sessions = new CaptureSessionController(
        () => 'capture_current',
        callback => timers.schedule(callback),
        handle => timers.cancel(handle),
    )
    sessions.begin(() => {})
    timers.run(timers.handles()[0])

    assert.equal(sessions.claimSelection('capture_stale'), false)
    assert.equal(sessions.claimSelection('capture_current'), true)
    assert.equal(sessions.claimSelection('capture_current'), false)
    assert.deepEqual(sessions.snapshot, { id: 'capture_current', phase: 'capturing' })
})

test('cancel resolves owned compositor delays and prevents late completion', async () => {
    const timers = fakeTimers()
    const sessions = new CaptureSessionController(
        () => 'capture_current',
        callback => timers.schedule(callback),
        handle => timers.cancel(handle),
    )
    sessions.begin(() => {})
    timers.run(timers.handles()[0])
    sessions.claimSelection('capture_current')
    const delay = sessions.delay('capture_current', 150)

    assert.equal(sessions.cancel('capture_current'), true)
    assert.equal(await delay, false)
    assert.equal(sessions.complete('capture_current'), false)
    assert.equal(timers.handles().length, 0)
})
