import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { guardNavigation } from '../electron/navigationGuard.ts'

class FakeWebContents extends EventEmitter {
    constructor(url) {
        super()
        this.url = url
        this.windowOpenHandler = null
    }

    getURL() {
        return this.url
    }

    setWindowOpenHandler(handler) {
        this.windowOpenHandler = handler
    }

    navigate(url) {
        let prevented = false
        this.emit('will-navigate', { preventDefault: () => { prevented = true } }, url)
        return prevented
    }
}

test('a dropped file cannot replace the app page', (t) => {
    t.mock.method(console, 'warn', () => {})
    const contents = new FakeWebContents('file:///C:/Program%20Files/OCR7/resources/app.asar/dist/index.html')
    guardNavigation(contents)

    assert.equal(contents.navigate('file:///C:/Users/fixture/Downloads/page.html'), true)
    assert.equal(contents.navigate('file:///C:/Users/fixture/Pictures/scan.png'), true)
    assert.equal(contents.navigate('https://example.invalid/'), true)
})

test('reloading the current page stays allowed', (t) => {
    t.mock.method(console, 'warn', () => {})
    const contents = new FakeWebContents('http://localhost:5173/')
    guardNavigation(contents)

    assert.equal(contents.navigate('http://localhost:5173/'), false)
})

test('pages cannot open new windows', (t) => {
    t.mock.method(console, 'warn', () => {})
    const contents = new FakeWebContents('http://localhost:5173/overlay.html?sessionId=capture_1&displayId=1')
    guardNavigation(contents)

    assert.deepEqual(contents.windowOpenHandler({ url: 'https://example.invalid/' }), { action: 'deny' })
})

test('blocked navigation logs never contain the target path', (t) => {
    const warn = t.mock.method(console, 'warn', () => {})
    const contents = new FakeWebContents('http://localhost:5173/')
    guardNavigation(contents)

    contents.navigate('file:///C:/Users/fixture/Documents/private-scan.png')
    const logged = JSON.stringify(warn.mock.calls.map(call => call.arguments))
    assert.ok(!logged.includes('private-scan'))
    assert.ok(!logged.includes('fixture'))
})
