import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    hasDraggedFiles,
    isSupportedImageType,
    pickDroppedImage,
    SUPPORTED_IMAGE_ACCEPT,
} from '../src/features/ocr/imageFile.ts'

test('upload and drag-and-drop accept the same image types', () => {
    for (const type of ['image/png', 'image/jpeg', 'image/jpg', 'image/bmp', 'image/webp']) {
        assert.equal(isSupportedImageType(type), true)
        assert.ok(SUPPORTED_IMAGE_ACCEPT.split(',').includes(type))
    }
    for (const type of ['image/gif', 'image/svg+xml', 'application/pdf', 'text/html', '']) {
        assert.equal(isSupportedImageType(type), false)
    }
})

test('only drags carrying files are handled, so text drags inside the editor are left alone', () => {
    assert.equal(hasDraggedFiles(['Files']), true)
    assert.equal(hasDraggedFiles(['text/uri-list', 'Files']), true)
    assert.equal(hasDraggedFiles(['text/plain']), false)
    assert.equal(hasDraggedFiles([]), false)
    assert.equal(hasDraggedFiles(null), false)
})

test('the first supported image is picked from a multi-file drop', () => {
    const notes = { name: 'notes.txt', type: 'text/plain' }
    const scan = { name: 'scan.png', type: 'image/png' }
    const photo = { name: 'photo.jpg', type: 'image/jpeg' }

    assert.equal(pickDroppedImage([notes, scan, photo]), scan)
    assert.equal(pickDroppedImage([photo]), photo)
    assert.equal(pickDroppedImage([notes, { name: 'page.html', type: 'text/html' }]), null)
    assert.equal(pickDroppedImage([]), null)
})
