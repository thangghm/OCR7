import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    detectImagePlaceholder,
    parseImageDataUrl,
    replaceImagePlaceholders,
} from '../shared/imagePayload.ts'

for (const [name, mimeType, base64] of [
    ['JPEG', 'image/jpeg', '/9j/AA=='],
    ['WebP', 'image/webp', 'UklGRg=='],
    ['BMP', 'image/bmp', 'Qk0AAA=='],
]) {
    test(`preserves ${name} MIME and bytes when replacing image placeholders`, () => {
        const dataUrl = `data:${mimeType};base64,${base64}`
        const image = parseImageDataUrl(dataUrl)
        const result = replaceImagePlaceholders(
            '{"file":"{{FILE}}","img":"{{img}}","bytes":"{{BaSe64}}","mime":"{{MIME}}"}',
            image,
        )

        assert.deepEqual(image, { dataUrl, mimeType, base64 })
        assert.deepEqual(JSON.parse(result), { file: dataUrl, img: dataUrl, bytes: base64, mime: mimeType })
    })
}

test('placeholder detection and replacement use the same case-insensitive vocabulary', () => {
    assert.equal(detectImagePlaceholder('{"image":"{{BaSe64}}"}'), 'base64')
    assert.equal(detectImagePlaceholder('{"image":"{{ImG}}"}'), 'file')
    assert.equal(detectImagePlaceholder('{"image":"@capture.png"}'), null)
})

test('rejects values that are not base64 image data URLs', () => {
    assert.throws(() => parseImageDataUrl('plain-base64'), /base64 image data URL/)
    assert.throws(() => parseImageDataUrl('data:text/plain;base64,SGVsbG8='), /base64 image data URL/)
})
