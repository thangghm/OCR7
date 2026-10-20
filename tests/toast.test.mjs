import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { isToastPending, parseToastParams, sanitizeToast, toastMessage, toastQuery, toastTone } from '../shared/toast.ts'
import { ContractValidationError, validateClipboardText } from '../shared/validation.ts'

const params = query => new URLSearchParams(query)

test('toast messages carry a count but never recognized text', () => {
    assert.equal(toastMessage({ kind: 'copied', count: 1234 }), 'Copied · 1,234 characters')
    assert.equal(toastMessage({ kind: 'copied', count: 1 }), 'Copied · 1 character')
    assert.equal(toastMessage({ kind: 'empty' }), 'No text found')
    assert.equal(toastTone('copied'), 'success')
    assert.equal(toastTone('empty'), 'warning')
    assert.equal(toastTone('ocr-failed'), 'error')
})

test('a toast survives the trip through page query parameters', () => {
    for (const payload of [
        { kind: 'copied', count: 42 },
        { kind: 'empty' },
        { kind: 'ocr-failed' },
        { kind: 'capture-failed' },
        { kind: 'permission' },
        { kind: 'selecting' },
        { kind: 'working', percent: 64 },
    ]) {
        assert.deepEqual(parseToastParams(params(toastQuery(payload))), payload)
    }
})

test('unknown kinds and malformed counts are ignored instead of rendered', () => {
    assert.equal(parseToastParams(params('kind=<script>alert(1)</script>')), null)
    assert.equal(parseToastParams(params('')), null)
    assert.deepEqual(parseToastParams(params('kind=copied&count=-5')), { kind: 'copied', count: 0 })
    assert.deepEqual(parseToastParams(params('kind=copied&count=abc')), { kind: 'copied', count: 0 })
    assert.deepEqual(parseToastParams(params('kind=empty&count=9')), { kind: 'empty' })
})

test('working and selecting notices stay until replaced and show progress', () => {
    assert.equal(toastMessage({ kind: 'working', percent: 64 }), 'Reading text · 64%')
    assert.equal(toastMessage({ kind: 'working', percent: 400 }), 'Reading text · 100%')
    assert.equal(toastMessage({ kind: 'selecting' }), 'Select an area · Esc to cancel')
    assert.equal(toastTone('working'), 'info')
    assert.equal(isToastPending('selecting'), true)
    assert.equal(isToastPending('working'), true)
    assert.equal(isToastPending('copied'), false)
    assert.deepEqual(parseToastParams(params('kind=working&percent=abc')), { kind: 'working', percent: 0 })
})

test('only fixed payloads are sanitized for the page', () => {
    assert.deepEqual(sanitizeToast({ kind: 'working', percent: 12.6, text: 'secret' }), { kind: 'working', percent: 13 })
    assert.deepEqual(sanitizeToast({ kind: 'copied', count: -3, text: 'secret' }), { kind: 'copied', count: 0 })
    assert.equal(sanitizeToast({ kind: 'nope' }), null)
    assert.equal(sanitizeToast('copied'), null)
    assert.equal(sanitizeToast(null), null)
})

test('clipboard text must be a bounded string', () => {
    assert.equal(validateClipboardText('hello'), 'hello')
    assert.equal(validateClipboardText(''), '')
    for (const value of [null, 5, {}, ['a'], 'x'.repeat(2_000_001)]) {
        assert.throws(() => validateClipboardText(value), ContractValidationError)
    }
})

test('the toast page is part of the renderer build', () => {
    assert.match(readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8'), /toast:\s*'toast\.html'/)
    assert.match(readFileSync(new URL('../toast.html', import.meta.url), 'utf8'), /src\/toast\/main\.ts/)
})
