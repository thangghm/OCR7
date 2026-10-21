import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const windowsConfig = JSON.parse(readFileSync(new URL('../src-tauri/tauri.windows.conf.json', import.meta.url), 'utf8'))

test('on Windows the main window leaves file drops to the page', () => {
    // The page handles dropped images with HTML5 drag and drop (src/App.tsx). Tauri's own drag-drop
    // handler is on by default and, on Windows, swallows those events, so a dropped image does nothing.
    const main = windowsConfig.app.windows.find(window => window.label === 'main')
    assert.ok(main, 'the Windows config describes the main window')
    assert.equal(main.dragDropEnabled, false)
})
