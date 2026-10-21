import assert from 'node:assert/strict'
import test from 'node:test'
import { formatOcrLanguageTag, parseOcrLanguages } from '../shared/ocrLanguages.ts'
import { DEFAULT_SETTINGS, normalizeSettings } from '../shared/settings.ts'
import { ContractValidationError, validateSettingUpdate } from '../shared/validation.ts'

test('a store written by an older version keeps its values and gains the new defaults', () => {
    const legacy = {
        ocrQuality: 'best',
        closeAfterCopy: true,
        startWithSystem: true,
        translateTargetLanguage: 'fr',
        translateEngine: 'model',
        translateModelId: 'model_abc123',
    }
    assert.deepEqual(normalizeSettings(legacy), {
        ...legacy,
        autoCleanup: false,
        theme: 'auto',
        historyEnabled: false,
        historyLimit: 10,
        ocrLanguages: ['eng'],
        captureHotkey: 'CommandOrControl+Alt+Shift+C',
    })
})

test('the removed automatic copy setting is dropped from stored data and rejected as an update', () => {
    assert.equal('autoCopy' in normalizeSettings({ autoCopy: true }), false)
    assert.throws(() => validateSettingUpdate('autoCopy', true), ContractValidationError)
})

test('malformed stored settings fall back per key without discarding valid ones', () => {
    const result = normalizeSettings({
        ocrQuality: 'ultra',
        closeAfterCopy: 'yes',
        theme: 'sepia',
        translateTargetLanguage: 'zz-not-a-language',
        translateModelId: 'not-a-model-id',
        ocrLanguages: ['eng', 'eng'],
        captureHotkey: 'Ctrl+Nope',
        historyLimit: 80,
    })
    assert.equal(result.historyLimit, DEFAULT_SETTINGS.historyLimit)
    assert.equal(result.captureHotkey, DEFAULT_SETTINGS.captureHotkey)
    assert.equal(result.ocrQuality, DEFAULT_SETTINGS.ocrQuality)
    assert.equal(result.closeAfterCopy, false)
    assert.equal(result.theme, 'auto')
    assert.equal(result.translateTargetLanguage, DEFAULT_SETTINGS.translateTargetLanguage)
    assert.equal(result.translateModelId, '')
    assert.deepEqual(result.ocrLanguages, ['eng'])
    assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS)
    assert.deepEqual(normalizeSettings([1, 2]), DEFAULT_SETTINGS)
})

test('OCR language lists are limited to three unique supported languages', () => {
    assert.deepEqual(parseOcrLanguages(['vie', 'eng', 'kor']), ['vie', 'eng', 'kor'])
    for (const invalid of [[], ['vie', 'eng', 'kor', 'jpn'], ['eng', 'eng'], ['xx'], 'eng', null, [1]]) {
        assert.equal(parseOcrLanguages(invalid), null)
    }
    assert.equal(formatOcrLanguageTag(['vie', 'eng', 'kor']), 'Vi-En-Kr')
    assert.equal(formatOcrLanguageTag(['eng']), 'En')
})

test('the theme is light, dark or auto and nothing else', () => {
    for (const theme of ['light', 'dark', 'auto']) {
        assert.equal(normalizeSettings({ theme }).theme, theme)
        assert.deepEqual(validateSettingUpdate('theme', theme), { key: 'theme', value: theme })
    }
    assert.equal(DEFAULT_SETTINGS.theme, 'auto')
    for (const invalid of ['Dark', 'system', '', null, true, 1]) {
        assert.equal(normalizeSettings({ theme: invalid }).theme, 'auto')
        assert.throws(() => validateSettingUpdate('theme', invalid), ContractValidationError)
    }
})

test('new settings are validated before they reach the store', () => {
    assert.deepEqual(validateSettingUpdate('ocrLanguages', ['vie', 'eng']), { key: 'ocrLanguages', value: ['vie', 'eng'] })
    for (const key of ['autoCleanup', 'historyEnabled']) {
        assert.deepEqual(validateSettingUpdate(key, true), { key, value: true })
        assert.throws(() => validateSettingUpdate(key, 'true'), ContractValidationError)
    }
    assert.deepEqual(validateSettingUpdate('historyLimit', 50), { key: 'historyLimit', value: 50 })
    for (const invalid of [0, 51, 7.5, '20']) {
        assert.throws(() => validateSettingUpdate('historyLimit', invalid), ContractValidationError)
    }
    assert.throws(() => validateSettingUpdate('ocrLanguages', ['vie', 'eng', 'kor', 'jpn']), ContractValidationError)
    assert.throws(() => validateSettingUpdate('ocrLanguages', ['klingon']), ContractValidationError)
    assert.throws(() => validateSettingUpdate('unknownKey', true), ContractValidationError)
    // The shortcut is only written after the OS accepted it, so the generic channel refuses it.
    assert.throws(() => validateSettingUpdate('captureHotkey', 'CommandOrControl+Alt+Shift+K'), ContractValidationError)
})
