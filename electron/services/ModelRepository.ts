import { randomUUID } from 'node:crypto'
import type {
    APIAuthorization,
    APIModel,
    APIModelEditorData,
    APIModelInput,
    APIModelSummary,
    AppErrorCode,
} from '../../shared/contracts.ts'
import { validateLegacyModel, validateModelId, validateModelInput } from '../../shared/validation.ts'

const MODELS_SCHEMA_VERSION = 2

export interface SecretProtector {
    isAvailable(): boolean
    encrypt(value: string): string
    decrypt(value: string): string
}

export interface ModelsStoreAdapter {
    read(): unknown
    replace(value: unknown): void
}

interface StoredAuthorization {
    type: APIAuthorization['type']
    headerName: string
    encryptedValue: string | null
    valueEncoding?: APIAuthorization['valueEncoding']
}

interface StoredAPIModel extends Omit<APIModel, 'authorization'> {
    authorization: StoredAuthorization | null
}

interface ModelsStoreV2 {
    schemaVersion: typeof MODELS_SCHEMA_VERSION
    apiModels: StoredAPIModel[]
}

export class ModelRepositoryError extends Error {
    readonly code: AppErrorCode

    constructor(code: AppErrorCode, message: string) {
        super(message)
        this.name = 'ModelRepositoryError'
        this.code = code
    }
}

export function encodeMigrationBackup(snapshot: unknown, secrets: SecretProtector): string {
    if (!secrets.isAvailable()) {
        throw new ModelRepositoryError('STORAGE_UNAVAILABLE', 'Secure storage is unavailable for migration backup')
    }
    return secrets.encrypt(JSON.stringify(snapshot))
}

export function decodeMigrationBackup(payload: string, secrets: SecretProtector): unknown {
    if (!secrets.isAvailable()) {
        throw new ModelRepositoryError('STORAGE_UNAVAILABLE', 'Secure storage is unavailable for migration recovery')
    }
    try {
        return JSON.parse(secrets.decrypt(payload)) as unknown
    } catch {
        throw new ModelRepositoryError('MIGRATION_FAILED', 'The model migration backup could not be recovered')
    }
}

export class ModelRepository {
    private state: ModelsStoreV2 | null = null
    private readonly store: ModelsStoreAdapter
    private readonly secrets: SecretProtector
    private readonly backupBeforeMigration: (snapshot: unknown) => void
    private readonly now: () => number
    private readonly createId: () => string

    constructor(
        store: ModelsStoreAdapter,
        secrets: SecretProtector,
        backupBeforeMigration: (snapshot: unknown) => void,
        now: () => number = Date.now,
        createId: () => string = () => `model_${randomUUID()}`,
    ) {
        this.store = store
        this.secrets = secrets
        this.backupBeforeMigration = backupBeforeMigration
        this.now = now
        this.createId = createId
    }

    initialize(): void {
        const raw = this.store.read()
        if (this.isV2(raw)) {
            this.state = this.validateV2(raw)
            return
        }

        const snapshot = structuredClone(raw)
        const legacy = this.readLegacyModels(raw)
        let migrated: ModelsStoreV2
        try {
            const models = legacy.map(value => this.toStored(validateLegacyModel(value)))
            migrated = { schemaVersion: MODELS_SCHEMA_VERSION, apiModels: models }
            this.backupBeforeMigration(snapshot)
            this.store.replace(migrated)
        } catch (error) {
            try {
                this.store.replace(snapshot)
            } catch {
                // The original migration error is more useful; the backup callback already ran before writes.
            }
            if (error instanceof ModelRepositoryError) throw error
            throw new ModelRepositoryError('MIGRATION_FAILED', 'Could not migrate saved API models')
        }
        this.state = migrated
    }

    list(): APIModelSummary[] {
        return this.getState().apiModels.map(model => this.toSummary(model))
    }

    getEditorData(idValue: unknown): APIModelEditorData | null {
        const id = validateModelId(idValue)
        const model = this.getState().apiModels.find(item => item.id === id)
        if (!model) return null
        return {
            id: model.id,
            name: model.name,
            url: model.url,
            method: model.method,
            headers: { ...model.headers },
            body: model.body,
            authorization: model.authorization
                ? {
                    type: model.authorization.type,
                    headerName: model.authorization.headerName,
                    hasSecret: Boolean(model.authorization.encryptedValue),
                    valueEncoding: model.authorization.valueEncoding,
                }
                : null,
            contentType: model.contentType,
            imagePlaceholder: model.imagePlaceholder,
            responsePath: model.responsePath,
            createdAt: model.createdAt,
        }
    }

    getRuntimeModel(idValue: unknown): APIModel | null {
        const id = validateModelId(idValue)
        const model = this.getState().apiModels.find(item => item.id === id)
        if (!model) return null

        let authorization: APIAuthorization | null = null
        if (model.authorization?.encryptedValue) {
            try {
                authorization = {
                    type: model.authorization.type,
                    headerName: model.authorization.headerName,
                    value: this.secrets.decrypt(model.authorization.encryptedValue),
                    valueEncoding: model.authorization.valueEncoding,
                }
            } catch {
                throw new ModelRepositoryError(
                    'SECRET_DECRYPT_FAILED',
                    'The saved credential could not be unlocked. Edit the model and replace the credential.',
                )
            }
        }
        return { ...model, headers: { ...model.headers }, authorization }
    }

    add(value: unknown): APIModelSummary {
        const input = validateModelInput(value)
        if (input.authorization?.secret.action === 'keep') {
            throw new ModelRepositoryError('INVALID_REQUEST', 'A new model cannot keep an existing credential')
        }
        const model = this.fromInput(input, null, this.createId(), this.now())
        const state = this.getState()
        this.persist({ ...state, apiModels: [...state.apiModels, model] })
        return this.toSummary(model)
    }

    update(idValue: unknown, value: unknown): APIModelSummary {
        const id = validateModelId(idValue)
        const input = validateModelInput(value)
        const state = this.getState()
        const index = state.apiModels.findIndex(item => item.id === id)
        if (index < 0) throw new ModelRepositoryError('NOT_FOUND', 'API model was not found')
        const existing = state.apiModels[index]
        const updated = this.fromInput(input, existing, id, existing.createdAt)
        const models = [...state.apiModels]
        models[index] = updated
        this.persist({ ...state, apiModels: models })
        return this.toSummary(updated)
    }

    delete(idValue: unknown): APIModelSummary[] {
        const id = validateModelId(idValue)
        const state = this.getState()
        const models = state.apiModels.filter(item => item.id !== id)
        if (models.length === state.apiModels.length) {
            throw new ModelRepositoryError('NOT_FOUND', 'API model was not found')
        }
        this.persist({ ...state, apiModels: models })
        return models.map(model => this.toSummary(model))
    }

    private fromInput(input: APIModelInput, existing: StoredAPIModel | null, id: string, createdAt: number): StoredAPIModel {
        let authorization: StoredAuthorization | null = null
        if (input.authorization && input.authorization.type !== 'None') {
            let encryptedValue: string | null
            switch (input.authorization.secret.action) {
                case 'keep':
                    encryptedValue = existing?.authorization?.encryptedValue ?? null
                    break
                case 'remove':
                    encryptedValue = null
                    break
                case 'replace':
                    encryptedValue = this.encrypt(input.authorization.secret.value)
                    break
            }
            authorization = {
                type: input.authorization.type,
                headerName: input.authorization.headerName,
                encryptedValue,
                valueEncoding: input.authorization.valueEncoding,
            }
        }
        return { ...input, id, createdAt, authorization }
    }

    private toStored(model: APIModel): StoredAPIModel {
        return {
            ...model,
            authorization: model.authorization && model.authorization.type !== 'None'
                ? {
                    type: model.authorization.type,
                    headerName: model.authorization.headerName,
                    encryptedValue: model.authorization.value ? this.encrypt(model.authorization.value) : null,
                    valueEncoding: model.authorization.valueEncoding,
                }
                : null,
        }
    }

    private encrypt(value: string): string {
        if (!this.secrets.isAvailable()) {
            throw new ModelRepositoryError(
                'STORAGE_UNAVAILABLE',
                'Secure credential storage is unavailable on this system',
            )
        }
        return this.secrets.encrypt(value)
    }

    private toSummary(model: StoredAPIModel): APIModelSummary {
        return {
            id: model.id,
            name: model.name,
            method: model.method,
            endpointHost: new URL(model.url).hostname,
            hasSecret: Boolean(model.authorization?.encryptedValue),
            createdAt: model.createdAt,
        }
    }

    private persist(state: ModelsStoreV2): void {
        this.store.replace(state)
        this.state = state
    }

    private getState(): ModelsStoreV2 {
        if (!this.state) throw new ModelRepositoryError('INTERNAL_ERROR', 'Model repository is not initialized')
        return this.state
    }

    private readLegacyModels(raw: unknown): unknown[] {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
        const models = (raw as Record<string, unknown>).apiModels
        if (models === undefined) return []
        if (!Array.isArray(models)) throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved API models are invalid')
        return models
    }

    private isV2(raw: unknown): raw is ModelsStoreV2 {
        return Boolean(raw && typeof raw === 'object' && !Array.isArray(raw)
            && (raw as Record<string, unknown>).schemaVersion === MODELS_SCHEMA_VERSION)
    }

    private validateV2(raw: ModelsStoreV2): ModelsStoreV2 {
        if (!Array.isArray(raw.apiModels)) {
            throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved API models are invalid')
        }
        for (const model of raw.apiModels) {
            validateLegacyModel({
                ...model,
                authorization: model.authorization
                    ? { ...model.authorization, value: '' }
                    : null,
            })
            if (model.authorization
                && model.authorization.encryptedValue !== null
                && typeof model.authorization.encryptedValue !== 'string') {
                throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved credential is invalid')
            }
        }
        return structuredClone(raw)
    }
}
