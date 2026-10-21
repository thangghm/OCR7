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

test('resolves named secrets in URL, headers, and JSON body with configured encodings', async () => {
    const model = makeModel({
        url: `${endpoint}?key={{secret.RAW}}`,
        headers: { 'X-Provider-Token': '{{secret.TOKEN}}' },
        body: '{"image":"{{base64}}","login":"{{secret.LOGIN}}"}',
        secrets: [
            { id: 'RAW', label: 'Raw', encoding: 'raw', value: 'raw-value' },
            { id: 'TOKEN', label: 'Token', encoding: 'bearer', value: 'token-value' },
            { id: 'LOGIN', label: 'Login', encoding: 'basic', value: 'demo:pass' },
        ],
    })

    const result = await apiServiceMain.recognize(model, pngDataUrl)

    assert.equal(result.success, true)
    const [url, request] = fetch.mock.calls[0].arguments
    assert.equal(url, `${endpoint}?key=raw-value`)
    assert.equal(request.headers['X-Provider-Token'], 'Bearer token-value')
    assert.deepEqual(JSON.parse(request.body), {
        image: pngBase64,
        login: 'Basic ZGVtbzpwYXNz',
    })
})

test('returns a plain text provider response without JSON parsing', async () => {
    fetch.mock.mockImplementation(async () => new Response('  Plain OCR result\n'))

    const result = await apiServiceMain.recognize(makeModel({ responseFormat: 'text' }), pngDataUrl)

    assert.deepEqual(result, { text: 'Plain OCR result', success: true })
})

test('a reply declared as plain text is the text itself, and other non-JSON replies stay errors', async () => {
    const reply = (body, type) => new Response(body, { headers: type ? { 'Content-Type': type } : {} })
    fetch.mock.mockImplementation(async () => reply('  Plain OCR result\n', 'text/plain; charset=utf-8'))
    assert.deepEqual(await apiServiceMain.recognize(makeModel(), pngDataUrl), { text: 'Plain OCR result', success: true })

    fetch.mock.mockImplementation(async () => reply('<html>login</html>', 'text/html'))
    assert.equal((await apiServiceMain.recognize(makeModel(), pngDataUrl)).error.message, 'API returned invalid JSON')

    fetch.mock.mockImplementation(async () => reply('Plain OCR result', 'application/octet-stream'))
    assert.equal((await apiServiceMain.recognize(makeModel(), pngDataUrl)).error.code, 'RESPONSE_INVALID')

    fetch.mock.mockImplementation(async () => reply('{"text": "from json"}', 'text/plain'))
    assert.deepEqual(await apiServiceMain.recognize(makeModel(), pngDataUrl), { text: 'from json', success: true })
})

test('sends the decoded image as a binary body with its original MIME type', async () => {
    await apiServiceMain.recognize(makeModel({
        requestBodyType: 'binary',
        body: null,
        contentType: null,
    }), pngDataUrl)

    const request = fetch.mock.calls[0].arguments[1]
    assert.equal(request.headers['Content-Type'], 'image/png')
    assert.equal(request.body instanceof Blob, true)
    assert.equal(request.body.type, 'image/png')
    assert.deepEqual(Buffer.from(await request.body.arrayBuffer()), Buffer.from(pngBase64, 'base64'))
})

test('builds multipart image and secret text fields without forcing a content-type boundary', async () => {
    await apiServiceMain.recognize(makeModel({
        headers: { 'Content-Type': 'application/json' },
        requestBodyType: 'multipart',
        body: null,
        multipartFields: [
            { name: 'file', kind: 'image', value: 'capture' },
            { name: 'project', kind: 'text', value: '{{secret.PROJECT}}' },
        ],
        secrets: [{ id: 'PROJECT', label: 'Project', encoding: 'raw', value: 'fixture-project' }],
    }), pngDataUrl)

    const request = fetch.mock.calls[0].arguments[1]
    assert.equal(new Headers(request.headers).has('Content-Type'), false)
    assert.equal(request.body instanceof FormData, true)
    assert.equal(request.body.get('project'), 'fixture-project')
    const image = request.body.get('file')
    assert.equal(image instanceof Blob, true)
    assert.equal(image.type, 'image/png')
    assert.equal(image.name, 'capture.png')
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), Buffer.from(pngBase64, 'base64'))
})

test('submits once and polls a relative operation URL until the provider succeeds', async () => {
    const responses = [
        new Response('{"accepted":true}', {
            status: 202,
            headers: { 'Operation-Location': '/operations/fixture' },
        }),
        Response.json({ status: 'running' }),
        Response.json({ status: 'succeeded', result: { text: 'Polled OCR result' } }),
    ]
    fetch.mock.mockImplementation(async () => responses.shift())
    const progress = []
    const result = await apiServiceMain.recognize(makeModel({
        url: `${endpoint}?token={{secret.TOKEN}}`,
        secrets: [{ id: 'TOKEN', label: 'Token', encoding: 'raw', value: 'fixture' }],
        responsePath: 'result.text',
        execution: {
            type: 'poll',
            operationSource: 'header',
            operationSelector: 'Operation-Location',
            statusPath: 'status',
            successValues: ['succeeded'],
            failureValues: ['failed'],
            intervalMs: 1,
            maxAttempts: 3,
        },
    }), pngDataUrl, update => progress.push(update))

    assert.deepEqual(result, { text: 'Polled OCR result', success: true })
    assert.equal(fetch.mock.callCount(), 3)
    assert.equal(fetch.mock.calls[0].arguments[1].method, 'POST')
    assert.equal(fetch.mock.calls[1].arguments[0], 'https://example.test/operations/fixture')
    assert.equal(fetch.mock.calls[1].arguments[1].method, 'GET')
    assert.equal(progress.some(update => update.status.includes('Waiting for provider')), true)
})

test('cancelling while polling stops before another provider request', async () => {
    fetch.mock.mockImplementation(async () => new Response('{"operation":"/operations/fixture"}', { status: 202 }))
    const controller = new AbortController()
    const request = apiServiceMain.recognize(makeModel({
        execution: {
            type: 'poll',
            operationSource: 'body',
            operationSelector: 'operation',
            statusPath: 'status',
            successValues: ['done'],
            failureValues: ['failed'],
            intervalMs: 100,
            maxAttempts: 2,
        },
    }), pngDataUrl, undefined, { signal: controller.signal })
    controller.abort()

    assert.deepEqual(await request, {
        text: '',
        success: false,
        error: { code: 'CANCELLED', message: 'API request cancelled' },
    })
    assert.equal(fetch.mock.callCount(), 1)
})

test('polling rejects a cross-origin operation URL before forwarding provider credentials', async () => {
    fetch.mock.mockImplementation(async () => new Response('{}', {
        status: 202,
        headers: { 'Operation-Location': 'https://other.example/operations/fixture' },
    }))
    const result = await apiServiceMain.recognize(makeModel({
        authorization: { type: 'Bearer', headerName: 'Authorization', value: 'fixture-secret' },
        execution: {
            type: 'poll',
            operationSource: 'header',
            operationSelector: 'Operation-Location',
            statusPath: 'status',
            successValues: ['done'],
            failureValues: ['failed'],
            intervalMs: 1,
            maxAttempts: 1,
        },
    }), pngDataUrl)

    assert.equal(result.success, false)
    assert.deepEqual(result.error, {
        code: 'RESPONSE_INVALID',
        message: 'Polling operation URL must use the provider origin',
    })
    assert.equal(fetch.mock.callCount(), 1)
})

test('connection test returns a bounded preview and the elapsed duration', async () => {
    fetch.mock.mockImplementation(async () => Response.json({ text: 'x'.repeat(250) }))

    const result = await apiServiceMain.test(makeModel(), pngDataUrl)

    assert.equal(result.success, true)
    assert.equal(result.textPreview.length, 200)
    assert.equal(typeof result.durationMs, 'number')
})
