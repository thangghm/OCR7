import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { TranslationServiceMain } from '../electron/services/TranslationServiceMain.ts'
import { makeModel } from './fixtures/ocr.mjs'

const service = new TranslationServiceMain()
let logs = []

beforeEach(t => {
    logs = []
    for (const level of ['log', 'warn', 'error']) {
        t.mock.method(console, level, (...args) => { logs.push(JSON.stringify(args)) })
    }
})

const myMemory = text => Response.json({
    responseData: { translatedText: text },
    responseStatus: 200,
    quotaFinished: false,
})

test('MyMemory translates segments in order and keeps line breaks', async t => {
    const seen = []
    t.mock.method(globalThis, 'fetch', async url => {
        const q = new URL(url).searchParams.get('q')
        seen.push(q)
        return myMemory(`[${q}]`)
    })

    const result = await service.translate({ text: 'One\n\nTwo', targetLang: 'vi', engine: 'mymemory' }, null)

    assert.deepEqual(result, { success: true, text: '[One]\n\n[Two]' })
    assert.deepEqual(seen, ['One', 'Two'])
})

test('MyMemory quota exhaustion is reported without partial text', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({
        responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY' },
        responseStatus: 429,
        quotaFinished: true,
    }))

    const result = await service.translate({ text: 'Hello', targetLang: 'vi', engine: 'mymemory' }, null)

    assert.equal(result.success, false)
    assert.equal(result.text, '')
    assert.equal(result.error.code, 'LIMIT_EXCEEDED')
})

test('network failures and HTTP errors become safe errors', async t => {
    t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('connect ECONNREFUSED 10.0.0.1') })
    const network = await service.translate({ text: 'Hello', targetLang: 'vi', engine: 'mymemory' }, null)
    assert.equal(network.error.code, 'NETWORK_ERROR')
    assert.doesNotMatch(network.error.message, /10\.0\.0\.1/)

    t.mock.method(globalThis, 'fetch', async () => new Response('Bad gateway', { status: 502 }))
    const http = await service.translate({ text: 'Hello', targetLang: 'vi', engine: 'mymemory' }, null)
    assert.equal(http.error.code, 'PROVIDER_ERROR')
})

test('cancelling between segments stops further requests', async t => {
    const controller = new AbortController()
    let calls = 0
    t.mock.method(globalThis, 'fetch', async () => {
        calls++
        controller.abort()
        return myMemory('done')
    })

    const result = await service.translate(
        { text: 'First\nSecond\nThird', targetLang: 'vi', engine: 'mymemory' },
        null,
        { signal: controller.signal },
    )

    assert.equal(result.success, false)
    assert.equal(result.error.code, 'CANCELLED')
    assert.equal(calls, 1)
})

test('timeout aborts a slow provider', async t => {
    t.mock.method(globalThis, 'fetch', (_url, init) => new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    }))

    const result = await service.translate(
        { text: 'Hello', targetLang: 'vi', engine: 'mymemory' },
        null,
        { timeoutMs: 20 },
    )

    assert.equal(result.error.code, 'TIMEOUT')
})

test('model engine sends a text-only request with the saved credentials', async t => {
    t.mock.method(globalThis, 'fetch', async (url, init) => {
        assert.equal(url, 'https://api.openai.com/v1/chat/completions')
        assert.equal(init.headers.Authorization, 'Bearer fixture-token')
        const body = JSON.parse(init.body)
        assert.equal(body.model, 'gpt-4.1-mini')
        assert.doesNotMatch(init.body, /image|base64/i)
        return Response.json({ choices: [{ message: { content: 'Xin chào' } }] })
    })
    const model = makeModel({
        url: 'https://api.openai.com/v1/chat/completions',
        providerPreset: 'openai',
        body: '{"model":"gpt-4.1-mini","messages":[]}',
        authorization: { type: 'Bearer', value: 'fixture-token', headerName: 'Authorization' },
        secrets: [],
    })

    const result = await service.translate({ text: 'Hello', targetLang: 'vi', engine: 'model' }, model)

    assert.deepEqual(result, { success: true, text: 'Xin chào' })
})

test('model engine rejects missing and non-translating models before any request', async t => {
    t.mock.method(globalThis, 'fetch', async () => { throw new Error('must not be called') })

    const missing = await service.translate({ text: 'Hi', targetLang: 'vi', engine: 'model' }, null)
    assert.equal(missing.error.code, 'NOT_FOUND')

    const ocrOnly = await service.translate(
        { text: 'Hi', targetLang: 'vi', engine: 'model' },
        makeModel({ providerPreset: 'mistral', secrets: [] }),
    )
    assert.equal(ocrOnly.error.code, 'INVALID_REQUEST')
})

test('logs never contain the translated text or credentials', async t => {
    t.mock.method(globalThis, 'fetch', async () => myMemory('SECRET-OCR-CONTENT'))
    await service.translate({ text: 'SECRET-OCR-CONTENT', targetLang: 'vi', engine: 'mymemory' }, null)

    assert.ok(logs.length > 0)
    assert.ok(logs.every(line => !line.includes('SECRET-OCR-CONTENT')))
})
