import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { apiServiceMain } from '../electron/services/APIServiceMain.ts'
import { authCases, endpoint, makeModel, pngBase64, pngDataUrl, responseCases } from './fixtures/ocr.mjs'

beforeEach(t => {
    // Every test replaces fetch, including error paths: no credentials or live API required.
    t.mock.method(globalThis, 'fetch', async () => Response.json({ text: 'Fixture result' }))
    // Baseline logging is a separate open finding (R04); keep synthetic payloads out of test output.
    for (const level of ['log', 'warn', 'error']) t.mock.method(console, level, () => {})
})

for (const fixture of authCases) {
    test(`sends ${fixture.name} using the configured header`, async () => {
        const result = await apiServiceMain.recognize(makeModel({ authorization: fixture.auth }), pngDataUrl)
        assert.equal(result.success, true)
        assert.equal(fetch.mock.callCount(), 1)
        const [url, request] = fetch.mock.calls[0].arguments
        assert.equal(url, endpoint)
        assert.equal(request.method, 'POST')
        assert.equal(request.headers[fixture.auth.headerName], fixture.expected)
    })
}

test('does not add authorization when a new model has no credentials', async () => {
    await apiServiceMain.recognize(makeModel(), pngDataUrl)
    assert.equal(fetch.mock.callCount(), 1)
    assert.equal(new Headers(fetch.mock.calls[0].arguments[1].headers).has('Authorization'), false)
})

for (const placeholder of ['{{file}}', '{{IMG}}', '{{base64}}']) {
    test(`substitutes ${placeholder} without changing PNG bytes`, async () => {
        const result = await apiServiceMain.recognize(makeModel({ body: JSON.stringify({ image: placeholder }) }), pngDataUrl)
        assert.equal(result.success, true)
        assert.equal(fetch.mock.callCount(), 1)
        const request = fetch.mock.calls[0].arguments[1]
        assert.equal(request.headers['Content-Type'], 'application/json')
        assert.equal(JSON.parse(request.body).image, placeholder === '{{base64}}' ? pngBase64 : pngDataUrl)
    })
}

for (const fixture of responseCases) {
    test(`extracts OCR text from ${fixture.name}`, async () => {
        fetch.mock.mockImplementation(async () => Response.json(fixture.data))
        const result = await apiServiceMain.recognize(makeModel({ responsePath: fixture.path }), pngDataUrl)
        assert.deepEqual(result, { text: fixture.expected, success: true })
    })
}

test('invalid JSON fails before sending a request', async () => {
    const result = await apiServiceMain.recognize(makeModel({ body: '{broken' }), pngDataUrl)
    assert.equal(result.success, false)
    assert.equal(result.text, '')
    assert.match(result.error, /Invalid JSON/)
    assert.equal(fetch.mock.callCount(), 0)
})

test('HTTP failure returns an error instead of OCR text', async () => {
    fetch.mock.mockImplementation(async () => new Response('Synthetic rejection', { status: 401 }))
    const result = await apiServiceMain.recognize(makeModel(), pngDataUrl)
    assert.equal(result.success, false)
    assert.equal(result.text, '')
    assert.match(result.error, /401/)
})
