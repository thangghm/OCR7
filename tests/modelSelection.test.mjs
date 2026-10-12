import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    DEFAULT_MODEL_ID,
    selectedModelAfterDeletion,
} from '../src/features/models/modelSelection.ts'

test('deleting the selected API model switches selection to Tesseract', () => {
    assert.equal(selectedModelAfterDeletion('model_selected', 'model_selected'), DEFAULT_MODEL_ID)
})

test('deleting another API model preserves the current selection', () => {
    assert.equal(selectedModelAfterDeletion('model_selected', 'model_other'), 'model_selected')
})
