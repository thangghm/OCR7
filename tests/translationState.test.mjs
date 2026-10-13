import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
    beginTranslation,
    completeTranslation,
    displayTranslation,
    failTranslation,
    IDLE_TRANSLATION,
    isTranslationStale,
} from '../src/features/ocr/translationState.ts'

test('a finished translation is kept only for the text it was made from', () => {
    const started = beginTranslation('Hello')
    assert.equal(started.status, 'translating')

    const done = completeTranslation(started, 'Hello', 'Xin chào')
    assert.deepEqual(done, { status: 'done', sourceText: 'Hello', translatedText: 'Xin chào', errorMessage: null })

    assert.equal(completeTranslation(started, 'Hello edited', 'Xin chào'), IDLE_TRANSLATION)
    assert.equal(failTranslation(started, 'Different', 'boom'), IDLE_TRANSLATION)
})

test('results are ignored unless a translation is in flight', () => {
    assert.equal(completeTranslation(IDLE_TRANSLATION, '', 'late'), IDLE_TRANSLATION)
    const done = completeTranslation(beginTranslation('A'), 'A', 'B')
    assert.equal(completeTranslation(done, 'A', 'C'), IDLE_TRANSLATION)
})

test('failures keep the message and clear translated text', () => {
    const failed = failTranslation(beginTranslation('Hello'), 'Hello', 'Quota used up')
    assert.equal(failed.status, 'error')
    assert.equal(failed.errorMessage, 'Quota used up')
    assert.equal(failed.translatedText, '')
})

test('staleness follows edits to the source text', () => {
    assert.equal(isTranslationStale(IDLE_TRANSLATION, 'anything'), false)
    const done = completeTranslation(beginTranslation('Hello'), 'Hello', 'Xin chào')
    assert.equal(isTranslationStale(done, 'Hello'), false)
    assert.equal(isTranslationStale(done, 'Hello!'), true)
})

test('case formatting applies to the translated text', () => {
    const done = completeTranslation(beginTranslation('Hello'), 'Hello', 'Xin chào Thế Giới')

    assert.equal(displayTranslation(done, 'none'), 'Xin chào Thế Giới')
    assert.equal(displayTranslation(done, 'upper'), 'XIN CHÀO THẾ GIỚI')
    assert.equal(displayTranslation(done, 'lower'), 'xin chào thế giới')
    assert.equal(displayTranslation(done, 'sentence'), 'Xin chào thế giới')
})
