import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCURL, findImagePlaceholder, maskSensitiveValue } from '../src/utils/curlParser.ts'
import { endpoint } from './fixtures/ocr.mjs'

test('imports a JSON request with a bearer header and Unicode content', () => {
    const body = '{"prompt":"Đọc ảnh","image":"{{base64}}"}'
    const parsed = parseCURL(`curl '${endpoint}' -H 'Authorization: Bearer fixture-token' --data-raw '${body}'`)
    assert.equal(parsed.isValid, true)
    assert.equal(parsed.url, endpoint)
    assert.equal(parsed.method, 'POST')
    assert.equal(parsed.body, body)
    assert.equal(parsed.contentType, 'application/json')
    assert.deepEqual(parsed.authorization, { type: 'Bearer', value: 'fixture-token', headerName: 'Authorization' })
})

test('imports a multiline request and preserves an explicit method', () => {
    const parsed = parseCURL(`curl '${endpoint}' \\\n        --request PUT \\\n        --header 'Content-Type: application/json' \\\n        --data '{"image":"{{file}}"}'`)
    assert.equal(parsed.isValid, true)
    assert.equal(parsed.method, 'PUT')
    assert.equal(parsed.headers['Content-Type'], 'application/json')
    assert.equal(parsed.body, '{"image":"{{file}}"}')
})

test('imports a custom API key header without losing its name', () => {
    const parsed = parseCURL(`curl ${endpoint} -H 'x-api-key: fixture-key'`)
    assert.deepEqual(parsed.authorization, { type: 'API-Key', value: 'fixture-key', headerName: 'x-api-key' })
})

test('rejects commands without curl or without a URL', () => {
    assert.equal(parseCURL(`wget ${endpoint}`).isValid, false)
    assert.equal(parseCURL('curl -X POST').isValid, false)
})

for (const [placeholder, type] of [['{{base64}}', 'base64'], ['{{file}}', 'file'], ['{{IMG}}', 'file']]) {
    test(`detects ${placeholder} in the model body`, () => {
        assert.deepEqual(findImagePlaceholder(`{"image":"${placeholder}"}`), { hasPlaceholder: true, type, path: null })
    })
}

test('does not invent an image placeholder for an empty body', () => {
    assert.deepEqual(findImagePlaceholder(null), { hasPlaceholder: false, type: null, path: null })
})

test('masks short secrets completely and limits visible characters of long values', () => {
    assert.equal(maskSensitiveValue('abc'), '•••')
    assert.equal(maskSensitiveValue('123456789012'), '1234••••9012')
})
