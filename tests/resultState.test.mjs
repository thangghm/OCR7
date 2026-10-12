import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    beginOCRResult,
    completeOCRResult,
    displayOCRResult,
    editOCRResult,
    failOCRResult,
} from '../src/features/ocr/resultState.ts'

test('formatting and copy-facing text are derived from the user-edited result', () => {
    const recognized = completeOCRResult('Original OCR')
    const edited = editOCRResult(recognized, 'nỘi DUNG đã sửa')

    assert.equal(displayOCRResult(edited, 'none'), 'nỘi DUNG đã sửa')
    assert.equal(displayOCRResult(edited, 'upper'), 'NỘI DUNG ĐÃ SỬA')
    assert.equal(displayOCRResult(edited, 'lower'), 'nội dung đã sửa')
    assert.equal(displayOCRResult(edited, 'sentence'), 'Nội dung đã sửa')
    assert.equal(edited.rawText, 'Original OCR')
})

test('a failed replacement job cannot reveal the previous successful text through formatting', () => {
    const first = completeOCRResult('Result A')
    assert.equal(displayOCRResult(first, 'upper'), 'RESULT A')

    const pending = beginOCRResult()
    assert.equal(displayOCRResult(pending, 'none'), '')

    const failed = failOCRResult('Request B failed')
    assert.equal(failed.rawText, '')
    assert.equal(failed.editedText, '')
    assert.equal(displayOCRResult(failed, 'upper'), 'Error: Request B failed')
})
