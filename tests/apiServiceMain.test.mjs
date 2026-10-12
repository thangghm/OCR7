import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import {
    APIServiceMain,
    MAX_API_IMAGE_BYTES,
    MAX_API_RESPONSE_BYTES,
    apiServiceMain,
} from '../electron/services/APIServiceMain.ts'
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

test('preserves a WebP data URL in file placeholders', async () => {
    const webpBase64 = 'UklGRg=='
    const webpDataUrl = `data:image/webp;base64,${webpBase64}`
    const result = await apiServiceMain.recognize(
        makeModel({ body: '{"image":"{{FiLe}}","bytes":"{{BASE64}}"}' }),
        webpDataUrl,
    )

    assert.equal(result.success, true)
    const body = JSON.parse(fetch.mock.calls[0].arguments[1].body)
    assert.deepEqual(body, { image: webpDataUrl, bytes: webpBase64 })
})

for (const fixture of responseCases) {
    test(`extracts OCR text from ${fixture.name}`, async () => {
        fetch.mock.mockImplementation(async () => Response.json(fixture.data))
        const result = await apiServiceMain.recognize(makeModel({ responsePath: fixture.path }), pngDataUrl)
        assert.deepEqual(result, { text: fixture.expected, success: true })
    })
}

test('missing configured response path is an explicit failure', async () => {
    fetch.mock.mockImplementation(async () => Response.json({ result: {} }))
    const result = await apiServiceMain.recognize(makeModel({ responsePath: 'result.text' }), pngDataUrl)

    assert.deepEqual(result, {
        text: '',
        success: false,
        error: {
            code: 'RESPONSE_INVALID',
            message: 'Configured response path was not found or was empty',
        },
    })
})

test('unrecognized JSON is not returned as OCR text', async () => {
    fetch.mock.mockImplementation(async () => Response.json({ status: 'ok', usage: { tokens: 12 } }))
    const result = await apiServiceMain.recognize(makeModel(), pngDataUrl)

    assert.deepEqual(result, {
        text: '',
        success: false,
        error: {
            code: 'RESPONSE_INVALID',
            message: 'API response did not contain recognizable OCR text',
        },
    })
})

test('invalid JSON fails before sending a request', async () => {
    const result = await apiServiceMain.recognize(makeModel({ body: '{broken' }), pngDataUrl)
    assert.equal(result.success, false)
    assert.equal(result.text, '')
    assert.deepEqual(result.error, { code: 'INVALID_REQUEST', message: 'Invalid JSON in request body' })
    assert.equal(fetch.mock.callCount(), 0)
})

test('HTTP failure returns an error instead of OCR text', async () => {
    fetch.mock.mockImplementation(async () => new Response('Synthetic rejection', { status: 401 }))
    const result = await apiServiceMain.recognize(makeModel(), pngDataUrl)
    assert.equal(result.success, false)
    assert.equal(result.text, '')
    assert.deepEqual(result.error, { code: 'PROVIDER_ERROR', message: 'API request failed with status 401' })
})

test('external cancellation aborts an in-flight response body', async () => {
    const controller = new AbortController()
    fetch.mock.mockImplementation(async () => new Response(new ReadableStream({ start() {} }), {
        headers: { 'Content-Type': 'application/json' },
    }))
    const request = apiServiceMain.recognize(makeModel(), pngDataUrl, undefined, { signal: controller.signal })
    controller.abort()
    const result = await request
    assert.deepEqual(result, {
        text: '',
        success: false,
        error: { code: 'CANCELLED', message: 'API request cancelled' },
    })
})

test('timeout remains active while the response body is pending', async () => {
    fetch.mock.mockImplementation(async () => new Response(new ReadableStream({ start() {} }), {
        headers: { 'Content-Type': 'application/json' },
    }))
    const service = new APIServiceMain()
    const result = await service.recognize(makeModel(), pngDataUrl, undefined, { timeoutMs: 10 })
    assert.deepEqual(result, {
        text: '',
        success: false,
        error: { code: 'TIMEOUT', message: 'API request timed out after 10 ms' },
    })
})

test('rejects declared oversized responses before reading their body', async () => {
    fetch.mock.mockImplementation(async () => new Response('{}', {
        headers: { 'Content-Length': String(MAX_API_RESPONSE_BYTES + 1) },
    }))
    const result = await apiServiceMain.recognize(makeModel(), pngDataUrl)
    assert.equal(result.success, false)
    assert.equal(result.error.code, 'LIMIT_EXCEEDED')
    assert.match(result.error.message, /10 MB/)
})

test('rejects images over the API payload limit before fetch', async () => {
    const oversized = `data:image/png;base64,${'A'.repeat(Math.ceil((MAX_API_IMAGE_BYTES + 1) * 4 / 3))}`
    const result = await apiServiceMain.recognize(makeModel(), oversized)
    assert.equal(result.success, false)
    assert.equal(result.error.code, 'LIMIT_EXCEEDED')
    assert.match(result.error.message, /20 MB/)
    assert.equal(fetch.mock.callCount(), 0)
})

test('logs and returned errors never expose request or provider secrets', async () => {
    const marker = 'DO_NOT_LOG_SECRET_MARKER'
    fetch.mock.mockImplementation(async () => new Response(marker, { status: 403 }))
    const model = makeModel({
        url: `${endpoint}?token=${marker}`,
        body: JSON.stringify({ image: '{{file}}', prompt: marker }),
        authorization: { type: 'Bearer', value: marker, headerName: 'Authorization' },
    })
    const result = await apiServiceMain.recognize(model, pngDataUrl)
    const logText = ['log', 'warn', 'error']
        .flatMap(level => console[level].mock.calls)
        .flatMap(call => call.arguments)
        .map(value => typeof value === 'string' ? value : JSON.stringify(value))
        .join(' ')

    assert.equal(logText.includes(marker), false)
    assert.equal(JSON.stringify(result).includes(marker), false)
})
