import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseImageDataUrl, replaceImagePlaceholders } from '../shared/imagePayload.ts'
import { OCR_PROVIDER_TEMPLATES } from '../shared/providerTemplates.ts'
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
        assert.ok(input.body)
        const requestBody = replaceImagePlaceholders(input.body, image)
        assert.doesNotMatch(requestBody, /\{\{(?:file|img|base64|mime)\}\}/i)
        assert.match(requestBody, /UklGRg==/)
        if (input.imagePlaceholder === 'base64') assert.match(requestBody, /image\/webp/)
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
