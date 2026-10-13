import assert from 'node:assert/strict'
import test from 'node:test'
import {
    decodeMigrationBackup,
    encodeMigrationBackup,
    ModelRepository,
} from '../electron/services/ModelRepository.ts'

const legacyModel = (overrides = {}) => ({
    id: 'model_fixture',
    name: 'Fixture model',
    url: 'https://example.test/ocr',
    method: 'POST',
    headers: {},
    body: '{"image":"{{file}}"}',
    authorization: { type: 'Bearer', value: 'legacy-secret', headerName: 'Authorization' },
    contentType: 'application/json',
    imagePlaceholder: 'file',
    responsePath: 'text',
    createdAt: 10,
    ...overrides,
})

const input = (secret, overrides = {}) => ({
    name: 'Fixture model',
    url: 'https://example.test/ocr',
    method: 'POST',
    headers: {},
    body: '{"image":"{{file}}"}',
    authorization: { type: 'Bearer', headerName: 'Authorization', secret },
    contentType: 'application/json',
    imagePlaceholder: 'file',
    responsePath: 'text',
    ...overrides,
})

class MemoryStore {
    constructor(value) { this.value = structuredClone(value) }
    read() { return structuredClone(this.value) }
    replace(value) { this.value = structuredClone(value) }
}

const protector = {
    isAvailable: () => true,
    encrypt: value => `protected:${Buffer.from(value).toString('base64')}`,
    decrypt: value => Buffer.from(value.slice('protected:'.length), 'base64').toString(),
}

function repository(store, backups = []) {
    return new ModelRepository(store, protector, snapshot => backups.push(structuredClone(snapshot)), () => 20, () => 'model_new')
}

test('legacy migration backs up data, encrypts credentials, and never exposes them in list or edit DTOs', () => {
    const store = new MemoryStore({ apiModels: [legacyModel()] })
    const backups = []
    const models = repository(store, backups)
    models.initialize()

    assert.deepEqual(backups, [{ apiModels: [legacyModel()] }])
    assert.equal(store.value.schemaVersion, 3)
    assert.equal(JSON.stringify(store.value).includes('legacy-secret'), false)
    assert.deepEqual(models.list(), [{
        id: 'model_fixture',
        name: 'Fixture model',
        method: 'POST',
        endpointHost: 'example.test',
        hasSecret: true,
        createdAt: 10,
    }])
    const editor = models.getEditorData('model_fixture')
    assert.equal(editor.authorization.hasSecret, true)
    assert.equal(JSON.stringify(editor).includes('legacy-secret'), false)
    assert.equal(models.getRuntimeModel('model_fixture').authorization.value, 'legacy-secret')
})

test('edit credential supports explicit keep, replace, and remove states', () => {
    const store = new MemoryStore({ apiModels: [legacyModel()] })
    const models = repository(store)
    models.initialize()

    models.update('model_fixture', input({ action: 'keep' }, { name: 'Kept' }))
    assert.equal(models.getRuntimeModel('model_fixture').authorization.value, 'legacy-secret')

    models.update('model_fixture', input({ action: 'replace', value: 'replacement-secret' }))
    assert.equal(models.getRuntimeModel('model_fixture').authorization.value, 'replacement-secret')

    models.update('model_fixture', input({ action: 'remove' }))
    assert.equal(models.getEditorData('model_fixture').authorization.hasSecret, false)
    assert.equal(models.getRuntimeModel('model_fixture').authorization, null)
})

test('Basic encoding and custom header survive migration and edit round-trips', () => {
    const basic = legacyModel({
        authorization: {
            type: 'Basic',
            value: 'demo:päss',
            headerName: 'X-Upstream-Authorization',
            valueEncoding: 'raw',
        },
    })
    const store = new MemoryStore({ apiModels: [basic] })
    const models = repository(store)
    models.initialize()

    assert.deepEqual(models.getEditorData('model_fixture').authorization, {
        type: 'Basic',
        headerName: 'X-Upstream-Authorization',
        hasSecret: true,
        valueEncoding: 'raw',
    })

    models.update('model_fixture', input({ action: 'keep' }, {
        authorization: {
            type: 'Basic',
            headerName: 'X-New-Authorization',
            valueEncoding: 'base64',
            secret: { action: 'keep' },
        },
    }))
    assert.deepEqual(models.getRuntimeModel('model_fixture').authorization, {
        type: 'Basic',
        value: 'demo:päss',
        headerName: 'X-New-Authorization',
        valueEncoding: 'base64',
    })
})

test('selecting no authorization removes the old authorization configuration', () => {
    const store = new MemoryStore({ apiModels: [legacyModel()] })
    const models = repository(store)
    models.initialize()

    models.update('model_fixture', input(undefined, { authorization: null }))

    assert.equal(models.getEditorData('model_fixture').authorization, null)
    assert.equal(models.getRuntimeModel('model_fixture').authorization, null)
    assert.equal(store.value.apiModels[0].authorization, null)
})

test('migration failure preserves legacy data for recovery', () => {
    const original = { apiModels: [legacyModel()] }
    const store = new MemoryStore(original)
    const unavailable = { isAvailable: () => false, encrypt: () => '', decrypt: () => '' }
    const models = new ModelRepository(store, unavailable, () => assert.fail('backup cannot run without encryption'))

    assert.throws(() => models.initialize(), error => error.code === 'STORAGE_UNAVAILABLE')
    assert.deepEqual(store.value, original)
})

test('encrypted migration backup can be recovered by the same OS protector', () => {
    const snapshot = { apiModels: [legacyModel()] }
    const payload = encodeMigrationBackup(snapshot, protector)
    assert.equal(payload.includes('legacy-secret'), false)
    assert.deepEqual(decodeMigrationBackup(payload, protector), snapshot)
})

test('decrypt failure is explicit and does not rewrite the stored credential', () => {
    const store = new MemoryStore({ apiModels: [legacyModel()] })
    const models = repository(store)
    models.initialize()
    const before = structuredClone(store.value)
    const broken = new ModelRepository(store, {
        ...protector,
        decrypt: () => { throw new Error('synthetic failure') },
    }, () => {})
    broken.initialize()

    assert.throws(() => broken.getRuntimeModel('model_fixture'), error => error.code === 'SECRET_DECRYPT_FAILED')
    assert.deepEqual(store.value, before)
})

test('schema v3 models without authorization reload without another migration', () => {
    const store = new MemoryStore({ apiModels: [legacyModel({ authorization: null })] })
    const models = repository(store)
    models.initialize()
    const migrated = structuredClone(store.value)
    const reloaded = repository(store)
    reloaded.initialize()

    assert.equal(reloaded.list()[0].hasSecret, false)
    assert.deepEqual(store.value, migrated)
})

test('schema v2 migrates to v3 with encrypted authorization and safe defaults', () => {
    const v2Model = {
        ...legacyModel(),
        authorization: {
            type: 'Bearer',
            headerName: 'Authorization',
            encryptedValue: protector.encrypt('v2-secret'),
        },
    }
    const original = { schemaVersion: 2, apiModels: [v2Model] }
    const store = new MemoryStore(original)
    const backups = []
    const models = repository(store, backups)

    models.initialize()

    assert.deepEqual(backups, [original])
    assert.equal(store.value.schemaVersion, 3)
    assert.deepEqual(models.getEditorData('model_fixture'), {
        id: 'model_fixture',
        name: 'Fixture model',
        url: 'https://example.test/ocr',
        method: 'POST',
        headers: {},
        body: '{"image":"{{file}}"}',
        authorization: {
            type: 'Bearer',
            headerName: 'Authorization',
            hasSecret: true,
        },
        contentType: 'application/json',
        imagePlaceholder: 'file',
        responsePath: 'text',
        requestBodyType: 'template',
        multipartFields: [],
        responseFormat: 'json',
        execution: { type: 'sync' },
        secrets: [],
        providerPreset: null,
        createdAt: 10,
    })
    assert.equal(models.getRuntimeModel('model_fixture').authorization.value, 'v2-secret')
})

test('named secret slots are encrypted and support keep, replace, remove, and draft testing', () => {
    const store = new MemoryStore({ apiModels: [] })
    const models = repository(store)
    models.initialize()
    const secretInput = (secret, overrides = {}) => ({
        ...input({ action: 'remove' }, {
            authorization: null,
            url: 'https://example.test/ocr?key={{secret.API_KEY}}',
            secrets: [{
                id: 'API_KEY',
                label: 'Provider API key',
                encoding: 'bearer',
                secret,
            }],
        }),
        ...overrides,
    })

    models.add(secretInput({ action: 'replace', value: 'named-secret' }))
    assert.equal(JSON.stringify(store.value).includes('named-secret'), false)
    assert.equal(models.getEditorData('model_new').secrets[0].hasSecret, true)
    assert.equal(models.getRuntimeModel('model_new').secrets[0].value, 'named-secret')

    const draft = models.createRuntimeDraft('model_new', secretInput({ action: 'keep' }))
    assert.equal(draft.secrets[0].value, 'named-secret')

    models.update('model_new', secretInput({ action: 'replace', value: 'replacement' }))
    assert.equal(models.getRuntimeModel('model_new').secrets[0].value, 'replacement')
    models.update('model_new', secretInput({ action: 'remove' }))
    assert.equal(models.getEditorData('model_new').secrets[0].hasSecret, false)
    assert.equal(models.getRuntimeModel('model_new').secrets[0].value, '')
})

test('malformed v3 secret storage is rejected without rewriting the saved data', () => {
    const original = {
        schemaVersion: 3,
        apiModels: [{
            ...legacyModel({ authorization: null }),
            requestBodyType: 'template',
            multipartFields: [],
            responseFormat: 'json',
            execution: { type: 'sync' },
            secrets: null,
            providerPreset: null,
        }],
    }
    const store = new MemoryStore(original)
    const models = repository(store)

    assert.throws(() => models.initialize(), error => error.code === 'MIGRATION_FAILED')
    assert.deepEqual(store.value, original)
})

test('a newer model schema is never downgraded or rewritten', () => {
    const original = { schemaVersion: 4, apiModels: [] }
    const store = new MemoryStore(original)
    const models = repository(store)

    assert.throws(
        () => models.initialize(),
        error => error.code === 'MIGRATION_FAILED' && /not supported/.test(error.message),
    )
    assert.deepEqual(store.value, original)
})
