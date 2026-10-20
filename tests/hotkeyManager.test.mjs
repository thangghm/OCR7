import assert from 'node:assert/strict'
import test from 'node:test'
import { HotkeyError, HotkeyManager } from '../electron/services/HotkeyManager.ts'

const DEFAULT = 'CommandOrControl+Alt+Shift+C'

function setup({ taken = [], platform = 'win32', suspendTimeoutMs } = {}) {
    const registered = new Map()
    const unavailable = new Set(taken)
    let triggers = 0
    const shortcuts = {
        register(accelerator, callback) {
            if (unavailable.has(accelerator)) return false
            registered.set(accelerator, callback)
            return true
        },
        unregister(accelerator) { registered.delete(accelerator) },
        unregisterAll() { registered.clear() },
    }
    const manager = new HotkeyManager({ shortcuts, platform, onTrigger: () => { triggers++ }, suspendTimeoutMs })
    return { manager, registered, triggers: () => triggers }
}

test('init registers the saved shortcut and reports when another app already owns it', () => {
    const free = setup()
    assert.deepEqual(free.manager.init(DEFAULT), { accelerator: DEFAULT, registered: true })
    free.registered.get(DEFAULT)()
    assert.equal(free.triggers(), 1)

    const busy = setup({ taken: [DEFAULT] })
    // The choice is kept so the user can see it and change it; it just is not active.
    assert.deepEqual(busy.manager.init(DEFAULT), { accelerator: DEFAULT, registered: false })
    assert.deepEqual(setup().manager.init(''), { accelerator: '', registered: false })
})

test('changing the shortcut swaps registrations only after the new one is accepted', () => {
    const { manager, registered } = setup()
    manager.init(DEFAULT)
    assert.deepEqual(manager.set('Ctrl+Shift+Alt+K'), { accelerator: 'CommandOrControl+Alt+Shift+K', registered: true })
    assert.deepEqual([...registered.keys()], ['CommandOrControl+Alt+Shift+K'])
})

test('a shortcut owned by another app is rejected and the previous one keeps working', () => {
    const { manager, registered } = setup({ taken: ['CommandOrControl+Alt+Shift+K'] })
    manager.init(DEFAULT)
    assert.throws(() => manager.set('CommandOrControl+Alt+Shift+K'), error => error instanceof HotkeyError && error.code === 'HOTKEY_IN_USE')
    assert.deepEqual(manager.getStatus(), { accelerator: DEFAULT, registered: true })
    assert.deepEqual([...registered.keys()], [DEFAULT])
})

test('invalid shortcuts are refused before anything is unregistered', () => {
    const { manager, registered } = setup()
    manager.init(DEFAULT)
    assert.throws(() => manager.set('Shift+C'), /two modifier/)
    assert.deepEqual([...registered.keys()], [DEFAULT])
})

test('an empty shortcut turns the hotkey off', () => {
    const { manager, registered } = setup()
    manager.init(DEFAULT)
    assert.deepEqual(manager.set(''), { accelerator: '', registered: false })
    assert.equal(registered.size, 0)
})

test('suspending stops delivery while recording and resuming restores it', () => {
    const { manager, registered } = setup()
    manager.init(DEFAULT)
    manager.setSuspended(true)
    assert.equal(registered.size, 0)
    assert.equal(manager.getStatus().registered, false)
    manager.setSuspended(false)
    assert.deepEqual([...registered.keys()], [DEFAULT])
    assert.equal(manager.getStatus().registered, true)
})

test('a suspension that is never lifted ends by itself', async () => {
    const { manager, registered } = setup({ suspendTimeoutMs: 10 })
    manager.init(DEFAULT)
    manager.setSuspended(true)
    await new Promise(resolve => setTimeout(resolve, 40))
    assert.deepEqual([...registered.keys()], [DEFAULT])
})

test('a new shortcut set while suspended ends the suspension', () => {
    const { manager, registered } = setup()
    manager.init(DEFAULT)
    manager.setSuspended(true)
    manager.set('CommandOrControl+Alt+Shift+K')
    manager.setSuspended(false)
    assert.deepEqual([...registered.keys()], ['CommandOrControl+Alt+Shift+K'])
})

test('dispose releases every registration', () => {
    const { manager, registered } = setup()
    manager.init(DEFAULT)
    manager.dispose()
    assert.equal(registered.size, 0)
})
