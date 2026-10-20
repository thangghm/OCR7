import assert from 'node:assert/strict'
import test from 'node:test'
import {
    DEFAULT_CAPTURE_HOTKEY,
    checkHotkey,
    formatHotkey,
    hotkeyFromKeyEvent,
    isStoredHotkeyValue,
    parseHotkey,
} from '../shared/hotkey.ts'

const press = (code, modifiers = {}) => ({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...modifiers })

test('the default shortcut is valid on both platforms', () => {
    for (const platform of ['win32', 'darwin']) {
        assert.deepEqual(checkHotkey(DEFAULT_CAPTURE_HOTKEY, platform), { ok: true, accelerator: DEFAULT_CAPTURE_HOTKEY })
    }
})

test('aliases and modifier order normalize to one canonical accelerator', () => {
    assert.deepEqual(checkHotkey('shift+option+cmd+c', 'darwin'), { ok: true, accelerator: 'CommandOrControl+Alt+Shift+C' })
    assert.deepEqual(checkHotkey('Shift+Alt+Ctrl+k', 'win32'), { ok: true, accelerator: 'CommandOrControl+Alt+Shift+K' })
    // A physical Control on macOS stays distinct from Command.
    assert.deepEqual(checkHotkey('Control+Alt+Shift+C', 'darwin'), { ok: true, accelerator: 'Control+Alt+Shift+C' })
})

test('shortcuts that are too weak or unsupported are refused with a reason', () => {
    for (const [value, platform] of [
        ['C', 'win32'],
        ['Shift+C', 'win32'],
        ['Ctrl+C', 'win32'],
        ['Alt+Shift+C', 'darwin'],
        ['Shift+Alt+C', 'darwin'],
        ['Ctrl+Alt+Space', 'win32'],
        ['Ctrl+Alt+Alt+C', 'win32'],
        ['Ctrl+Alt+', 'win32'],
        ['Super+Alt+C', 'win32'],
        ['Cmd+Shift+4', 'darwin'],
        ['Cmd+Shift+Q', 'darwin'],
        [42, 'win32'],
        ['', 'win32'],
    ]) {
        const result = checkHotkey(value, platform)
        assert.equal(result.ok, false, `${value} on ${platform}`)
        assert.ok(result.reason.length > 0)
    }
})

test('stored values are either empty (off) or well formed', () => {
    assert.equal(isStoredHotkeyValue(''), true)
    assert.equal(isStoredHotkeyValue('CommandOrControl+Alt+Shift+C'), true)
    for (const value of ['nope', 'Ctrl+', 42, null, undefined]) assert.equal(isStoredHotkeyValue(value), false)
    assert.equal(parseHotkey('Ctrl+Alt+F13'), null)
})

test('key presses convert to accelerators, ignoring modifier-only presses and the Windows key', () => {
    assert.equal(hotkeyFromKeyEvent(press('KeyC', { metaKey: true, altKey: true, shiftKey: true }), 'darwin'), 'CommandOrControl+Alt+Shift+C')
    assert.equal(hotkeyFromKeyEvent(press('KeyC', { ctrlKey: true, altKey: true, shiftKey: true }), 'darwin'), 'Control+Alt+Shift+C')
    assert.equal(hotkeyFromKeyEvent(press('Digit7', { ctrlKey: true, shiftKey: true }), 'win32'), 'CommandOrControl+Shift+7')
    assert.equal(hotkeyFromKeyEvent(press('F9', { ctrlKey: true, altKey: true }), 'win32'), 'CommandOrControl+Alt+F9')
    assert.equal(hotkeyFromKeyEvent(press('AltLeft', { altKey: true }), 'win32'), null)
    assert.equal(hotkeyFromKeyEvent(press('KeyC', { metaKey: true, altKey: true }), 'win32'), null)
    assert.equal(hotkeyFromKeyEvent(press('Space', { ctrlKey: true }), 'win32'), null)
})

test('shortcuts are shown the way each platform writes them', () => {
    assert.equal(formatHotkey('CommandOrControl+Alt+Shift+C', 'darwin'), '⌥⇧⌘C')
    assert.equal(formatHotkey('Control+Alt+Shift+C', 'darwin'), '⌃⌥⇧C')
    assert.equal(formatHotkey('CommandOrControl+Alt+Shift+C', 'win32'), 'Ctrl+Alt+Shift+C')
    assert.equal(formatHotkey('', 'win32'), 'Off')
})
