import { randomUUID } from 'node:crypto'
import type {
    APIAuthorization,
    APIModel,
    APIModelEditorData,
    APIModelInput,
    APIModelSummary,
    APISecretSlot,
    AppErrorCode,
    SecretChange,
} from '../../shared/contracts.ts'
import { validateLegacyModel, validateModelId, validateModelInput } from '../../shared/validation.ts'

const MODELS_SCHEMA_VERSION = 3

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

interface StoredSecretSlot extends Omit<APISecretSlot, 'value'> {
    encryptedValue: string | null
}

interface StoredAPIModel extends Omit<APIModel, 'authorization' | 'secrets'> {
    authorization: StoredAuthorization | null
    secrets: StoredSecretSlot[]
}

interface ModelsStoreV3 {
    schemaVersion: typeof MODELS_SCHEMA_VERSION
    apiModels: StoredAPIModel[]
}

interface LegacyModelsStoreV2 {
    schemaVersion: 2
    apiModels: Array<Omit<StoredAPIModel,
        'requestBodyType' | 'multipartFields' | 'responseFormat' | 'execution' | 'secrets' | 'providerPreset'>>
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
    private state: ModelsStoreV3 | null = null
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
        if (this.isV3(raw)) {
            try {
                this.state = this.validateV3(raw)
            } catch (error) {
                if (error instanceof ModelRepositoryError) throw error
                throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved API models are invalid')
            }
            return
        }
        if (raw && typeof raw === 'object' && !Array.isArray(raw)
            && 'schemaVersion' in raw && !this.isLegacyV2(raw)) {
            throw new ModelRepositoryError('MIGRATION_FAILED', 'The saved model schema is not supported by this version')
        }

        const snapshot = structuredClone(raw)
        let migrated: ModelsStoreV3
        try {
            const models = this.isLegacyV2(raw)
                ? this.migrateV2(raw)
                : this.readLegacyModels(raw).map(value => this.toStored(validateLegacyModel(value)))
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
                    ...(model.authorization.valueEncoding
                        ? { valueEncoding: model.authorization.valueEncoding }
                        : {}),
                }
                : null,
            contentType: model.contentType,
            imagePlaceholder: model.imagePlaceholder,
            responsePath: model.responsePath,
            requestBodyType: model.requestBodyType,
            multipartFields: structuredClone(model.multipartFields),
            responseFormat: model.responseFormat,
            execution: structuredClone(model.execution),
            secrets: model.secrets.map(secret => ({
                id: secret.id,
                label: secret.label,
                encoding: secret.encoding,
                hasSecret: Boolean(secret.encryptedValue),
            })),
            providerPreset: model.providerPreset,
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
                    ...(model.authorization.valueEncoding
                        ? { valueEncoding: model.authorization.valueEncoding }
                        : {}),
                }
            } catch {
                throw new ModelRepositoryError(
                    'SECRET_DECRYPT_FAILED',
                    'The saved credential could not be unlocked. Edit the model and replace the credential.',
                )
            }
        }
        const secrets = model.secrets.map(secret => ({
            id: secret.id,
            label: secret.label,
            encoding: secret.encoding,
            value: secret.encryptedValue ? this.decrypt(secret.encryptedValue) : '',
        }))
        return {
            ...model,
            headers: { ...model.headers },
            multipartFields: structuredClone(model.multipartFields),
            execution: structuredClone(model.execution),
            authorization,
            secrets,
        }
    }

    createRuntimeDraft(existingId: unknown, value: unknown): APIModel {
        const input = validateModelInput(value)
        const existing = existingId === null
            ? null
            : this.getState().apiModels.find(item => item.id === validateModelId(existingId)) ?? null
        if (existingId !== null && !existing) throw new ModelRepositoryError('NOT_FOUND', 'API model was not found')

        let authorization: APIAuthorization | null = null
        if (input.authorization && input.authorization.type !== 'None') {
            authorization = {
                type: input.authorization.type,
                headerName: input.authorization.headerName,
                value: this.resolveDraftSecret(input.authorization.secret, existing?.authorization?.encryptedValue),
                ...(input.authorization.valueEncoding ? { valueEncoding: input.authorization.valueEncoding } : {}),
            }
        }
        const secrets = (input.secrets ?? []).map(secret => ({
            id: secret.id,
            label: secret.label,
            encoding: secret.encoding,
            value: this.resolveDraftSecret(
                secret.secret,
                existing?.secrets.find(item => item.id === secret.id)?.encryptedValue,
            ),
        }))
        return {
            ...input,
            requestBodyType: input.requestBodyType ?? 'template',
            multipartFields: input.multipartFields ?? [],
            responseFormat: input.responseFormat ?? 'json',
            execution: input.execution ?? { type: 'sync' },
            secrets,
            providerPreset: input.providerPreset ?? null,
            id: existing?.id ?? 'model_draft',
            createdAt: existing?.createdAt ?? this.now(),
            authorization,
        }
    }

    add(value: unknown): APIModelSummary {
        const input = validateModelInput(value)
        if (input.authorization?.secret.action === 'keep'
            || input.secrets?.some(secret => secret.secret.action === 'keep')) {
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
                ...(input.authorization.valueEncoding ? { valueEncoding: input.authorization.valueEncoding } : {}),
            }
        }
        const secrets = (input.secrets ?? []).map(secret => ({
            id: secret.id,
            label: secret.label,
            encoding: secret.encoding,
            encryptedValue: this.resolveStoredSecret(
                secret.secret,
                existing?.secrets.find(item => item.id === secret.id)?.encryptedValue,
            ),
        }))
        return {
            ...input,
            requestBodyType: input.requestBodyType ?? 'template',
            multipartFields: input.multipartFields ?? [],
            responseFormat: input.responseFormat ?? 'json',
            execution: input.execution ?? { type: 'sync' },
            secrets,
            providerPreset: input.providerPreset ?? null,
            id,
            createdAt,
            authorization,
        }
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
            secrets: model.secrets.map(secret => ({
                id: secret.id,
                label: secret.label,
                encoding: secret.encoding,
                encryptedValue: secret.value ? this.encrypt(secret.value) : null,
            })),
        }
    }

    private resolveStoredSecret(change: SecretChange, existing: string | null | undefined): string | null {
        if (change.action === 'keep') return existing ?? null
        if (change.action === 'remove') return null
        return this.encrypt(change.value)
    }

    private resolveDraftSecret(change: SecretChange, existing: string | null | undefined): string {
        if (change.action === 'replace') return change.value
        if (change.action === 'remove') return ''
        return existing ? this.decrypt(existing) : ''
    }

    private decrypt(value: string): string {
        try {
            return this.secrets.decrypt(value)
        } catch {
            throw new ModelRepositoryError(
                'SECRET_DECRYPT_FAILED',
                'A saved credential could not be unlocked. Edit the model and replace its credentials.',
            )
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
            hasSecret: Boolean(model.authorization?.encryptedValue || model.secrets.some(secret => secret.encryptedValue)),
            createdAt: model.createdAt,
        }
    }

    private persist(state: ModelsStoreV3): void {
        this.store.replace(state)
        this.state = state
    }

    private getState(): ModelsStoreV3 {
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

    private isLegacyV2(raw: unknown): raw is LegacyModelsStoreV2 {
        return Boolean(raw && typeof raw === 'object' && !Array.isArray(raw)
            && (raw as Record<string, unknown>).schemaVersion === 2)
    }

    private isV3(raw: unknown): raw is ModelsStoreV3 {
        return Boolean(raw && typeof raw === 'object' && !Array.isArray(raw)
            && (raw as Record<string, unknown>).schemaVersion === MODELS_SCHEMA_VERSION)
    }

    private migrateV2(raw: LegacyModelsStoreV2): StoredAPIModel[] {
        if (!Array.isArray(raw.apiModels)) {
            throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved API models are invalid')
        }
        return raw.apiModels.map(model => {
            if (!model || typeof model !== 'object') {
                throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved API model is invalid')
            }
            const candidate = {
                ...model,
                requestBodyType: 'template' as const,
                multipartFields: [],
                responseFormat: 'json' as const,
                execution: { type: 'sync' as const },
                secrets: [],
                providerPreset: null,
            }
            this.validateStoredModel(candidate)
            return candidate
        })
    }

    private validateV3(raw: ModelsStoreV3): ModelsStoreV3 {
        if (!Array.isArray(raw.apiModels)) {
            throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved API models are invalid')
        }
        for (const model of raw.apiModels) {
            this.validateStoredModel(model)
        }
        return structuredClone(raw)
    }

    private validateStoredModel(model: unknown): asserts model is StoredAPIModel {
        if (!model || typeof model !== 'object' || Array.isArray(model)) {
            throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved API model is invalid')
        }
        const stored = model as StoredAPIModel
        if (!Array.isArray(stored.secrets)) {
            throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved secret slots are invalid')
        }
        validateModelId(stored.id)
        if (typeof stored.createdAt !== 'number' || !Number.isFinite(stored.createdAt) || stored.createdAt < 0) {
            throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved model creation time is invalid')
        }
        validateModelInput({
            ...stored,
            authorization: stored.authorization
                ? { ...stored.authorization, secret: { action: 'remove' } }
                : null,
            secrets: stored.secrets.map(secret => ({
                ...secret,
                secret: { action: 'remove' },
            })),
        })
        if (stored.authorization
            && stored.authorization.encryptedValue !== null
            && typeof stored.authorization.encryptedValue !== 'string') {
            throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved credential is invalid')
        }
        if (stored.secrets.some(secret => secret.encryptedValue !== null
            && typeof secret.encryptedValue !== 'string')) {
            throw new ModelRepositoryError('MIGRATION_FAILED', 'Saved secret slot is invalid')
        }
    }
}
