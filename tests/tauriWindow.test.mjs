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

const baseConfig = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'))

test('the page runs under a content security policy that allows only what it loads', () => {
    const csp = baseConfig.app.security.csp
    assert.equal(typeof csp, 'string', 'a policy is set')
    const directives = Object.fromEntries(csp.split(';').map(part => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]))
    assert.deepEqual(directives['default-src'], ["'self'"])
    assert.deepEqual(directives['object-src'], ["'none'"])
    // Scripts: the app itself, the WebAssembly core of the text recogniser, and its CDN. Never inline or eval.
    assert.ok(!directives['script-src'].includes("'unsafe-inline'"))
    assert.ok(!directives['script-src'].includes("'unsafe-eval'"))
    // Network from the page is limited to the app, the Tauri bridge and the recogniser's CDN; API calls go through Rust.
    for (const source of directives['connect-src']) {
        assert.ok(["'self'", 'ipc:', 'http://ipc.localhost', 'https://cdn.jsdelivr.net'].includes(source), `unexpected connect-src ${source}`)
    }
})
