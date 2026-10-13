import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    buildLLMTranslateRequest,
    buildMyMemoryUrl,
    canModelTranslate,
    getTranslationLanguage,
    parseMyMemoryResponse,
    splitForMyMemory,
} from '../shared/translation.ts'
import {
    validateSettingUpdate,
    validateTranslateJobId,
} from '../shared/validation.ts'

const bytes = value => new TextEncoder().encode(value).length

test('segments stay within the MyMemory byte limit and keep reading order', () => {
    const sentence = 'Đây là một câu tiếng Việt khá dài để thử giới hạn byte. '
    const text = sentence.repeat(30).trim()
    const segments = splitForMyMemory(text, 120)

    assert.ok(segments.length > 5)
    for (const segment of segments) assert.ok(bytes(segment.text) <= 120)
    const rebuilt = segments.map(segment => segment.text + segment.suffix).join('')
    assert.equal(rebuilt.replace(/\s+/g, ' ').trim(), text.replace(/\s+/g, ' '))
})

test('line breaks and blank lines survive segmentation', () => {
    const segments = splitForMyMemory('First line\n\nSecond line\r\nThird')
    assert.deepEqual(segments, [
        { text: 'First line', suffix: '\n' },
        { text: '', suffix: '\n' },
        { text: 'Second line', suffix: '\n' },
        { text: 'Third', suffix: '' },
    ])
})

test('a single unbroken run longer than the limit is split on code points', () => {
    const text = '日本語'.repeat(100)
    const segments = splitForMyMemory(text, 60)

    for (const segment of segments) {
        assert.ok(bytes(segment.text) <= 60)
        assert.doesNotMatch(segment.text, /�/)
    }
    assert.equal(segments.map(segment => segment.text).join(''), text)
})

test('MyMemory URL encodes text and requests automatic source detection', () => {
    const url = new URL(buildMyMemoryUrl('a & b|c', 'zh-CN'))
    assert.equal(url.origin, 'https://api.mymemory.translated.net')
    assert.equal(url.searchParams.get('q'), 'a & b|c')
    assert.equal(url.searchParams.get('langpair'), 'Autodetect|zh-CN')
})

test('MyMemory responses map success, quota and malformed shapes', () => {
    assert.deepEqual(
        parseMyMemoryResponse({ responseData: { translatedText: 'Xin chào' }, responseStatus: 200, quotaFinished: false }),
        { ok: true, text: 'Xin chào' },
    )
    assert.equal(parseMyMemoryResponse({ responseData: { translatedText: 'x' }, responseStatus: 200, quotaFinished: true }).code, 'LIMIT_EXCEEDED')
    assert.equal(parseMyMemoryResponse({ responseData: { translatedText: 'x' }, responseStatus: '429' }).code, 'LIMIT_EXCEEDED')
    assert.equal(
        parseMyMemoryResponse({
            responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY' },
            responseStatus: 200,
        }).code,
        'LIMIT_EXCEEDED',
    )
    assert.equal(parseMyMemoryResponse({ responseData: {}, responseStatus: 500 }).code, 'PROVIDER_ERROR')
    assert.equal(parseMyMemoryResponse({ responseData: { translatedText: '  ' }, responseStatus: 200 }).code, 'RESPONSE_INVALID')
    assert.equal(parseMyMemoryResponse('nope').code, 'RESPONSE_INVALID')
})

test('only general LLM providers can translate', () => {
    for (const id of ['openai', 'openrouter', 'groq', 'deepseek', 'gemini', 'anthropic']) assert.equal(canModelTranslate(id), true)
    for (const id of ['mistral', 'google-vision', 'ocr-space', 'json-base64', null]) assert.equal(canModelTranslate(id), false)
})

test('LLM translate requests reuse the saved model name and treat text as data', () => {
    const saved = JSON.stringify({ model: 'gpt-4.1-mini', messages: [] })
    const openai = buildLLMTranslateRequest({ providerPreset: 'openai', body: saved }, 'Hello', 'Vietnamese')
    const body = JSON.parse(openai.body)
    assert.equal(body.model, 'gpt-4.1-mini')
    assert.equal(openai.responsePath, 'choices.0.message.content')
    assert.match(body.messages[0].content, /Vietnamese/)
    assert.match(body.messages[0].content, /<text>\nHello\n<\/text>/)
    assert.doesNotMatch(openai.body, /image_url/)

    const gemini = buildLLMTranslateRequest({ providerPreset: 'gemini', body: '{"contents":[]}' }, 'Hi', 'French')
    assert.equal(JSON.parse(gemini.body).contents[0].parts[0].text.includes('French'), true)
    assert.equal(gemini.responsePath, 'candidates.0.content.parts.*.text')

    const claude = buildLLMTranslateRequest(
        { providerPreset: 'anthropic', body: JSON.stringify({ model: 'claude-x', max_tokens: 1 }) },
        'Hi',
        'German',
    )
    assert.equal(JSON.parse(claude.body).model, 'claude-x')
    assert.equal(claude.responsePath, 'content.*.text')

    assert.equal(buildLLMTranslateRequest({ providerPreset: 'mistral', body: saved }, 'Hi', 'German'), null)
    assert.equal(buildLLMTranslateRequest({ providerPreset: 'openai', body: 'not json' }, 'Hi', 'German'), null)
})

test('translation settings and job IDs are validated', () => {
    assert.deepEqual(validateSettingUpdate('translateTargetLanguage', 'ja'), { key: 'translateTargetLanguage', value: 'ja' })
    assert.throws(() => validateSettingUpdate('translateTargetLanguage', 'klingon'))
    assert.deepEqual(validateSettingUpdate('translateEngine', 'model'), { key: 'translateEngine', value: 'model' })
    assert.throws(() => validateSettingUpdate('translateEngine', 'google'))
    assert.deepEqual(validateSettingUpdate('translateModelId', ''), { key: 'translateModelId', value: '' })
    assert.throws(() => validateSettingUpdate('translateModelId', 'abc'))

    assert.equal(validateTranslateJobId('tr_123_4'), 'tr_123_4')
    assert.throws(() => validateTranslateJobId('ocr_123'))
    assert.ok(getTranslationLanguage('vi'))
    assert.equal(getTranslationLanguage('xx'), null)
})
