import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractOCRText } from '../shared/responseExtraction.ts'

test('extracts nested and wildcard response paths', () => {
    assert.deepEqual(
        extractOCRText({ result: { lines: [{ text: 'Một' }] } }, 'result.lines.0.text'),
        { ok: true, text: 'Một' },
    )
    assert.deepEqual(
        extractOCRText({ pages: [{ text: 'Một' }, { text: 'Hai' }] }, 'pages.*.text'),
        { ok: true, text: 'Một\n\nHai' },
    )
})

test('rejects a configured response path that is missing or empty', () => {
    const expected = {
        ok: false,
        error: {
            code: 'RESPONSE_INVALID',
            message: 'Configured response path was not found or was empty',
        },
    }
    assert.deepEqual(extractOCRText({ result: {} }, 'result.text'), expected)
    assert.deepEqual(extractOCRText({ result: { text: '   ' } }, 'result.text'), expected)
})

test('recognizes supported provider shapes without an explicit path', () => {
    assert.deepEqual(
        extractOCRText({ candidates: [{ content: { parts: [{ text: 'Một' }, { text: 'Hai' }] } }] }, null),
        { ok: true, text: 'Một\nHai' },
    )
    assert.deepEqual(
        extractOCRText({ response: { extracted_text: 'Nội dung' } }, null),
        { ok: true, text: 'Nội dung' },
    )
})

test('does not turn unrecognized JSON into a successful OCR result', () => {
    assert.deepEqual(extractOCRText({ status: 'ok', usage: { tokens: 12 } }, null), {
        ok: false,
        error: {
            code: 'RESPONSE_INVALID',
            message: 'API response did not contain recognizable OCR text',
        },
    })
})
