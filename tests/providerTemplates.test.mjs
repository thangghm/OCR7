import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseImageDataUrl, replaceImagePlaceholders } from '../shared/imagePayload.ts'
import { OCR_PROVIDER_TEMPLATES, getOCRProviderEndpointHost, getOCRProviderTemplate } from '../shared/providerTemplates.ts'
import { validateModelInput } from '../shared/validation.ts'

test('built-in OCR provider templates are unique and valid model inputs', () => {
    assert.equal(new Set(OCR_PROVIDER_TEMPLATES.map(template => template.id)).size, OCR_PROVIDER_TEMPLATES.length)

    for (const template of OCR_PROVIDER_TEMPLATES) {
        const input = template.createInput(template.defaultName, { action: 'replace', value: 'test-key' })
        const validated = validateModelInput(input)

        assert.equal(validated.providerPreset, template.id)
        assert.equal(validated.authorization?.secret.action, 'replace')
        assert.match(validated.url, /^https:\/\//)
        assert.ok(validated.responsePath)
    }
})

test('provider image payloads preserve the captured image MIME type and bytes', () => {
    const image = parseImageDataUrl('data:image/webp;base64,UklGRg==')

    for (const template of OCR_PROVIDER_TEMPLATES) {
        const input = template.createInput(template.defaultName, { action: 'replace', value: 'test-key' })
        if (input.requestBodyType === 'multipart') {
            assert.equal(input.body, null)
            assert.equal(input.multipartFields.filter(field => field.kind === 'image').length, 1)
            continue
        }
        assert.ok(input.body)
        const requestBody = replaceImagePlaceholders(input.body, image)
        assert.doesNotMatch(requestBody, /\{\{(?:file|img|base64|mime)\}\}/i)
        assert.match(requestBody, /UklGRg==/)
        if (/\{\{mime\}\}/i.test(input.body)) assert.match(requestBody, /image\/webp/)
    }
})

test('provider templates keep credentials out of editable headers', () => {
    for (const template of OCR_PROVIDER_TEMPLATES) {
        const input = template.createInput(template.defaultName, { action: 'keep' })
        assert.deepEqual(input.authorization?.secret, { action: 'keep' })
        assert.ok(!Object.keys(input.headers).some(header =>
            header.toLowerCase() === input.authorization?.headerName.toLowerCase()))
    }
})

test('every provider has picker metadata and an https endpoint host', () => {
    for (const template of OCR_PROVIDER_TEMPLATES) {
        assert.match(template.mark, /^[A-Z0-9]{2}$/)
        assert.ok(['vision', 'ocr'].includes(template.kind))
        assert.ok(template.defaultModel)
        assert.ok(getOCRProviderEndpointHost(template))
        assert.equal(getOCRProviderTemplate(template.id), template)
    }
    assert.equal(getOCRProviderTemplate('json-base64'), null)
})

test('OpenAI-compatible and Cloud Vision templates use the documented request shapes', () => {
    const body = id => JSON.parse(getOCRProviderTemplate(id).createInput('n', { action: 'keep' }).body)

    for (const id of ['openrouter', 'groq', 'deepseek']) {
        const content = body(id).messages[0].content
        assert.equal(content[1].image_url.url, '{{file}}')
    }
    const vision = body('google-vision')
    assert.equal(vision.requests[0].image.content, '{{base64}}')
    assert.equal(vision.requests[0].features[0].type, 'DOCUMENT_TEXT_DETECTION')
})

test('OCR.space uploads the capture as a multipart file with an apikey header', () => {
    const input = getOCRProviderTemplate('ocr-space').createInput('n', { action: 'keep' })
    assert.equal(input.requestBodyType, 'multipart')
    assert.equal(input.authorization.headerName, 'apikey')
    assert.deepEqual(input.multipartFields[0], { name: 'file', kind: 'image', value: 'capture' })
})
