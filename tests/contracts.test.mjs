import assert from 'node:assert/strict'
import test from 'node:test'
import {
    ContractValidationError,
    validateCaptureRegion,
    validateImageData,
    validateModelInput,
    validateSettingUpdate,
} from '../shared/validation.ts'

const model = (overrides = {}) => ({
    name: 'Fixture model',
    url: 'https://example.test/ocr',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"image":"{{file}}"}',
    authorization: null,
    contentType: 'application/json',
    imagePlaceholder: 'file',
    responsePath: 'text',
    ...overrides,
})

test('model validation normalizes method and removes the protected authorization header', () => {
    const result = validateModelInput(model({
        method: 'post',
        headers: { Authorization: 'must-not-remain', Accept: 'application/json' },
        authorization: {
            type: 'Bearer',
            headerName: 'Authorization',
            secret: { action: 'replace', value: 'fixture-secret' },
        },
    }))
    assert.equal(result.method, 'POST')
    assert.deepEqual(result.headers, { Accept: 'application/json' })
})

test('model validation rejects unsafe URL, unsupported method, and header injection', () => {
    for (const input of [
        model({ url: 'file:///tmp/data' }),
        model({ method: 'TRACE' }),
        model({ headers: { 'X-Test': 'ok\r\nInjected: yes' } }),
    ]) {
        assert.throws(() => validateModelInput(input), ContractValidationError)
    }
})

test('model validation requires credentials to use the protected authorization field', () => {
    for (const header of ['X-API-Key', 'X-Access-Token', 'Cookie', 'X-Subscription-Key']) {
        assert.throws(
            () => validateModelInput(model({ headers: { [header]: 'fixture-secret' } })),
            /authorization field/,
        )
    }
})

test('model validation accepts declared secret slots and rejects missing or duplicate references', () => {
    const configured = model({
        url: 'https://example.test/ocr?key={{secret.API_KEY}}',
        headers: { 'X-API-Key': 'Token {{secret.API_KEY}}' },
        secrets: [{
            id: 'api_key',
            label: 'Provider key',
            encoding: 'raw',
            secret: { action: 'replace', value: 'fixture' },
        }],
    })
    const result = validateModelInput(configured)
    assert.equal(result.secrets[0].id, 'API_KEY')

    assert.throws(
        () => validateModelInput(model({ url: 'https://example.test/ocr?key={{secret.MISSING}}' })),
        /not configured/,
    )
    assert.throws(
        () => validateModelInput({
            ...configured,
            secrets: [...configured.secrets, { ...configured.secrets[0] }],
        }),
        /unique names/,
    )
})

test('settings, image data, and capture region validators reject malformed IPC input', () => {
    assert.deepEqual(validateSettingUpdate('closeAfterCopy', true), { key: 'closeAfterCopy', value: true })
    assert.throws(() => validateSettingUpdate('unknown', true), /Setting key/)
    assert.throws(() => validateSettingUpdate('startWithSystem', 'yes'), /boolean/)
    assert.match(validateImageData('data:image/png;base64,AAAA'), /^data:image/)
    assert.throws(() => validateImageData('https://example.test/image.png'), /base64 image/)
    const selection = {
        sessionId: 'capture_fixture-1',
        displayId: '123',
        x: 1,
        y: 2,
        width: 30,
        height: 40,
    }
    assert.deepEqual(validateCaptureRegion([selection]), selection)
    assert.throws(() => validateCaptureRegion([{ ...selection, width: 0 }]), /dimensions/)
    assert.throws(() => validateCaptureRegion([{ ...selection, x: -1 }]), /dimensions/)
    assert.throws(() => validateCaptureRegion([{ ...selection, displayId: 'first' }]), /display ID/)
})
