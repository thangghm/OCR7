/**
 * SettingsModal Component
 * 
 * Minimalist settings dialog matching UI/Setting Dialog.png
 * Features:
 * - Scrollable content area
 * - Close after copy toggle
 * - Shortcut icons
 * - API Model management list
 */

import { useState, useEffect } from 'react'
import { parseCURL, ParsedCURL, findImagePlaceholder } from '../utils/curlParser'
import type {
    APIExecutionConfig,
    APIModelInput,
    APIModelSummary,
    APIRequestBodyType,
    APIResponseFormat,
    APISecretEncoding,
} from '../../shared/contracts'
import {
    API_PROVIDER_PRESETS,
    getAPIProviderPreset,
    getOCRProviderTemplate,
    OCR_PROVIDER_TEMPLATES,
    type OCRProviderId,
} from '../../shared/providerTemplates'
import './SettingsModal.css'

interface SettingsModalProps {
    isOpen: boolean
    onClose: () => void
    selectedModelId: string
    onModelsChange?: (change: { type: 'saved' | 'deleted'; modelId?: string }) => void
}

interface SecretDraft {
    id: string
    label: string
    encoding: APISecretEncoding
    value: string
    hasStoredSecret: boolean
    removeStoredSecret: boolean
}

interface HeaderDraft {
    name: string
    value: string
}

interface MultipartTextDraft {
    name: string
    value: string
}

function createAPITestImage(): string {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 160
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not create the API test image')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = '#000000'
    context.font = 'bold 42px Arial'
    context.fillText('OCR7 TEST 123', 40, 95)
    return canvas.toDataURL('image/png')
}

export function SettingsModal({
    isOpen,
    onClose,
    selectedModelId,
    onModelsChange
}: SettingsModalProps) {
    const [isAdding, setIsAdding] = useState(false)
    const [addModelMode, setAddModelMode] = useState<'provider' | 'curl'>('provider')
    const [selectedProviderId, setSelectedProviderId] = useState<OCRProviderId>('openai')
    const [editingModelId, setEditingModelId] = useState<string | null>(null)
    const [modelName, setModelName] = useState('')
    const [curlText, setCurlText] = useState('')
    const [parsedCurl, setParsedCurl] = useState<ParsedCURL | null>(null)
    const [parseError, setParseError] = useState('')
    const [apiModels, setApiModels] = useState<APIModelSummary[]>([])
    const [isLoading, setIsLoading] = useState(false)
    const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)

    // General settings
    const [closeAfterCopy, setCloseAfterCopy] = useState(false)
    const [startWithSystem, setStartWithSystem] = useState(false)
    const [isLoadingSettings, setIsLoadingSettings] = useState(false)

    // Editable parsed fields
    const [editUrl, setEditUrl] = useState('')
    const [editMethod, setEditMethod] = useState('POST')
    const [editBody, setEditBody] = useState('')
    const [editAuthType, setEditAuthType] = useState<'Bearer' | 'Basic' | 'API-Key' | 'None'>('Bearer')
    const [editAuthValue, setEditAuthValue] = useState('')
    const [editAuthHeaderName, setEditAuthHeaderName] = useState('Authorization')
    const [editAuthValueEncoding, setEditAuthValueEncoding] = useState<'raw' | 'base64'>('raw')
    const [hasStoredSecret, setHasStoredSecret] = useState(false)
    const [removeStoredSecret, setRemoveStoredSecret] = useState(false)
    const [editResponsePath, setEditResponsePath] = useState('')  // e.g. "pages.0.markdown"
    const [requestBodyType, setRequestBodyType] = useState<APIRequestBodyType>('template')
    const [multipartImageField, setMultipartImageField] = useState('file')
    const [multipartTextFields, setMultipartTextFields] = useState<MultipartTextDraft[]>([])
    const [editHeaders, setEditHeaders] = useState<HeaderDraft[]>([])
    const [responseFormat, setResponseFormat] = useState<APIResponseFormat>('json')
    const [executionType, setExecutionType] = useState<'sync' | 'poll'>('sync')
    const [operationSource, setOperationSource] = useState<'header' | 'body'>('header')
    const [operationSelector, setOperationSelector] = useState('operation-location')
    const [pollStatusPath, setPollStatusPath] = useState('status')
    const [pollSuccessValues, setPollSuccessValues] = useState('succeeded,completed')
    const [pollFailureValues, setPollFailureValues] = useState('failed,cancelled')
    const [pollIntervalMs, setPollIntervalMs] = useState(1000)
    const [pollMaxAttempts, setPollMaxAttempts] = useState(60)
    const [secretSlots, setSecretSlots] = useState<SecretDraft[]>([])
    const [providerPreset, setProviderPreset] = useState<string | null>(null)
    const [isTesting, setIsTesting] = useState(false)

    // Load settings and models when modal opens
    useEffect(() => {
        if (isOpen) {
            loadSettings()
            loadModels()
        }
    }, [isOpen])

    const loadSettings = async () => {
        try {
            setIsLoadingSettings(true)
            const settings = await window.electron?.settings?.get()
            if (settings) {
                setCloseAfterCopy(settings.closeAfterCopy)
                setStartWithSystem(settings.startWithSystem)
                console.log('[SettingsModal] Loaded settings:', settings)
            }
        } catch (error) {
            console.warn('[SettingsModal] Failed to load settings')
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to load settings' })
        } finally {
            setIsLoadingSettings(false)
        }
    }

    const handleToggleSetting = async (key: 'closeAfterCopy' | 'startWithSystem', value: boolean) => {
        const previous = key === 'closeAfterCopy' ? closeAfterCopy : startWithSystem
        try {
            setFeedback(null)
            if (key === 'closeAfterCopy') setCloseAfterCopy(value)
            if (key === 'startWithSystem') setStartWithSystem(value)
            await window.electron?.settings?.set(key, value)
            console.log('[SettingsModal] Setting updated:', key, '=', value)
        } catch (error) {
            if (key === 'closeAfterCopy') setCloseAfterCopy(previous)
            if (key === 'startWithSystem') setStartWithSystem(previous)
            console.warn('[SettingsModal] Failed to update setting')
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to update setting' })
        }
    }

    const loadModels = async () => {
        try {
            const models = await window.electron?.models?.list()
            if (models) {
                setApiModels(models)
                console.log('[SettingsModal] Loaded models:', models.length)
            }
        } catch (error) {
            console.warn('[SettingsModal] Failed to load models')
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to load models' })
        }
    }

    if (!isOpen) return null

    // Handle overlay click to close
    const handleOverlayClick = (e: React.MouseEvent) => {
        if (e.target === e.currentTarget) {
            onClose()
            handleReset()
        }
    }

    const toggleAddMode = () => {
        if (isAdding) {
            handleReset()
        } else {
            handleReset()
            setIsAdding(true)
            setModelName(OCR_PROVIDER_TEMPLATES[0].defaultName)
        }
    }

    const handleSelectProvider = (providerId: OCRProviderId) => {
        const provider = getOCRProviderTemplate(providerId)
        if (!provider) return
        if (providerPreset !== providerId) {
            setEditAuthValue('')
            setHasStoredSecret(false)
            setRemoveStoredSecret(false)
        }
        setSelectedProviderId(providerId)
        setProviderPreset(providerId)
        setModelName(provider.defaultName)
        setFeedback(null)
    }

    const handleOpenProviderTab = () => {
        const storedProvider = getOCRProviderTemplate(providerPreset)
        setAddModelMode('provider')
        if (storedProvider) {
            setSelectedProviderId(storedProvider.id)
            return
        }
        const defaultProvider = OCR_PROVIDER_TEMPLATES[0]
        setSelectedProviderId(defaultProvider.id)
        setProviderPreset(defaultProvider.id)
        setModelName(defaultProvider.defaultName)
        setEditAuthValue('')
        setHasStoredSecret(false)
        setRemoveStoredSecret(false)
    }

    const handleParse = () => {
        if (curlText.trim()) {
            const result = parseCURL(curlText)
            console.log('[SettingsModal] Parsed cURL configuration', { isValid: result.isValid, method: result.method })

            if (result.isValid) {
                setParsedCurl(result)
                setParseError('')
                // Initialize editable fields from parsed result
                setEditUrl(result.url)
                setEditMethod(result.method)
                // Format JSON body for readability
                if (result.body) {
                    try {
                        const parsed = JSON.parse(result.body)
                        setEditBody(JSON.stringify(parsed, null, 2))
                    } catch {
                        // Not valid JSON, use as-is
                        setEditBody(result.body)
                    }
                } else {
                    setEditBody('')
                }
                if (result.authorization) {
                    setEditAuthType(result.authorization.type)
                    setEditAuthValue(result.authorization.value)
                    setEditAuthHeaderName(result.authorization.headerName)
                    setEditAuthValueEncoding(result.authorization.valueEncoding ?? 'raw')
                } else {
                    setEditAuthType('None')
                    setEditAuthValue('')
                    setEditAuthHeaderName('Authorization')
                    setEditAuthValueEncoding('raw')
                }
                setHasStoredSecret(false)
                setRemoveStoredSecret(false)
                setEditHeaders(Object.entries(result.headers).map(([name, value]) => ({ name, value })))
                setRequestBodyType('template')
                setMultipartTextFields([])
                setResponseFormat('json')
                setExecutionType('sync')
                setSecretSlots([])
                setProviderPreset(null)
            } else {
                setParsedCurl(null)
                setParseError(result.error || 'Invalid cURL command')
            }
        }
    }

    const handleUsePreset = (presetId: string) => {
        const preset = getAPIProviderPreset(presetId)
        if (!preset) return
        setParsedCurl({
            url: '',
            method: preset.defaults.method,
            headers: { ...preset.defaults.headers },
            authorization: null,
            body: preset.defaults.body,
            contentType: preset.defaults.contentType,
            isValid: true,
        })
        setEditUrl('')
        setEditMethod(preset.defaults.method)
        setEditBody(preset.defaults.body ?? '')
        setEditAuthType('None')
        setEditAuthValue('')
        setEditHeaders(Object.entries(preset.defaults.headers).map(([name, value]) => ({ name, value })))
        setRequestBodyType(preset.defaults.requestBodyType ?? 'template')
        setMultipartImageField(preset.defaults.multipartFields?.find(field => field.kind === 'image')?.name ?? 'file')
        setMultipartTextFields(preset.defaults.multipartFields
            ?.filter(field => field.kind === 'text')
            .map(field => ({ name: field.name, value: field.value })) ?? [])
        setResponseFormat(preset.defaults.responseFormat ?? 'json')
        setExecutionType('sync')
        setProviderPreset(preset.id)
        setParseError('')
    }

    function handleReset() {
        setIsAdding(false)
        setAddModelMode('provider')
        setSelectedProviderId('openai')
        setEditingModelId(null)
        setParsedCurl(null)
        setParseError('')
        setModelName('')
        setCurlText('')
        setEditUrl('')
        setEditMethod('POST')
        setEditBody('')
        setEditAuthType('Bearer')
        setEditAuthValue('')
        setEditAuthHeaderName('Authorization')
        setEditAuthValueEncoding('raw')
        setHasStoredSecret(false)
        setRemoveStoredSecret(false)
        setEditResponsePath('')
        setEditHeaders([])
        setRequestBodyType('template')
        setMultipartImageField('file')
        setMultipartTextFields([])
        setResponseFormat('json')
        setExecutionType('sync')
        setOperationSource('header')
        setOperationSelector('operation-location')
        setPollStatusPath('status')
        setPollSuccessValues('succeeded,completed')
        setPollFailureValues('failed,cancelled')
        setPollIntervalMs(1000)
        setPollMaxAttempts(60)
        setSecretSlots([])
        setProviderPreset(null)
        setFeedback(null)
    }

    const listValues = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean)

    const buildModelInput = (): APIModelInput => {
        if (!parsedCurl) throw new Error('Import a cURL command or choose a request template first')
        const placeholder = requestBodyType === 'template' ? findImagePlaceholder(editBody) : { type: null }
        const headers = Object.fromEntries(editHeaders
            .filter(header => header.name.trim())
            .map(header => [header.name.trim(), header.value]))
        const contentType = Object.entries(headers)
            .find(([name]) => name.toLowerCase() === 'content-type')?.[1] ?? null
        const execution: APIExecutionConfig = executionType === 'sync'
            ? { type: 'sync' }
            : {
                type: 'poll',
                operationSource,
                operationSelector,
                statusPath: pollStatusPath,
                successValues: listValues(pollSuccessValues),
                failureValues: listValues(pollFailureValues),
                intervalMs: pollIntervalMs,
                maxAttempts: pollMaxAttempts,
            }
        return {
            name: modelName.trim() || 'API test',
            url: editUrl,
            method: editMethod,
            headers,
            body: requestBodyType === 'template' ? editBody || null : null,
            authorization: editAuthType !== 'None' ? {
                type: editAuthType,
                headerName: editAuthHeaderName || 'Authorization',
                ...(editAuthType === 'Basic' ? { valueEncoding: editAuthValueEncoding } : {}),
                secret: editAuthValue
                    ? { action: 'replace', value: editAuthValue }
                    : removeStoredSecret
                        ? { action: 'remove' }
                        : hasStoredSecret
                            ? { action: 'keep' }
                            : { action: 'remove' },
            } : null,
            contentType,
            imagePlaceholder: placeholder.type,
            responsePath: responseFormat === 'json' ? editResponsePath.trim() || null : null,
            requestBodyType,
            multipartFields: requestBodyType === 'multipart'
                ? [
                    { name: multipartImageField, kind: 'image', value: 'capture' },
                    ...multipartTextFields.map(field => ({
                        name: field.name,
                        kind: 'text' as const,
                        value: field.value,
                    })),
                ]
                : [],
            responseFormat,
            execution,
            secrets: secretSlots.map(secret => ({
                id: secret.id,
                label: secret.label,
                encoding: secret.encoding,
                secret: secret.value
                    ? { action: 'replace', value: secret.value }
                    : secret.removeStoredSecret
                        ? { action: 'remove' }
                        : secret.hasStoredSecret
                            ? { action: 'keep' }
                            : { action: 'remove' },
            })),
            providerPreset,
        }
    }

    const buildProviderModelInput = (): APIModelInput => {
        const provider = getOCRProviderTemplate(selectedProviderId)
        if (!provider) throw new Error('Choose a supported provider')
        const secret = editAuthValue
            ? { action: 'replace' as const, value: editAuthValue }
            : hasStoredSecret
                ? { action: 'keep' as const }
                : { action: 'remove' as const }
        return provider.createInput(modelName.trim() || provider.defaultName, secret)
    }

    const buildActiveModelInput = (): APIModelInput => addModelMode === 'provider'
        ? buildProviderModelInput()
        : buildModelInput()

    const handleSaveModel = async () => {
        const providerReady = addModelMode === 'provider' && (editAuthValue.trim() || hasStoredSecret)
        const advancedReady = addModelMode === 'curl' && parsedCurl && modelName.trim()
        if (!providerReady && !advancedReady) return

        setIsLoading(true)
        try {
            setFeedback(null)
            const modelData = buildActiveModelInput()

            if (editingModelId) {
                // Update existing model
                const updated = await window.electron.models.update(editingModelId, modelData)
                setApiModels(models => models.map(model => model.id === updated.id ? updated : model))
                onModelsChange?.({ type: 'saved', modelId: updated.id })
                console.log('[SettingsModal] Model updated successfully')
            } else {
                // Add new model
                const added = await window.electron.models.add(modelData)
                setApiModels(models => [...models, added])
                onModelsChange?.({ type: 'saved', modelId: added.id })
                console.log('[SettingsModal] Model saved successfully')
            }
            handleReset()
            setFeedback({ kind: 'success', message: 'API model saved' })
        } catch (error) {
            console.warn('[SettingsModal] Failed to save model')
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to save model' })
        } finally {
            setIsLoading(false)
        }
    }

    const handleTestModel = async () => {
        const providerReady = addModelMode === 'provider' && (editAuthValue.trim() || hasStoredSecret)
        const advancedReady = addModelMode === 'curl' && parsedCurl && editUrl.trim()
        if (!providerReady && !advancedReady) return
        setIsTesting(true)
        setFeedback(null)
        const jobId = `ocr_test_${Date.now()}`
        try {
            const result = await window.electron.api.test(
                jobId,
                editingModelId,
                buildActiveModelInput(),
                createAPITestImage(),
            )
            setFeedback(result.success
                ? { kind: 'success', message: `API test passed in ${result.durationMs} ms: ${result.textPreview || 'response accepted'}` }
                : { kind: 'error', message: result.error?.message || 'API test failed' })
        } catch (error) {
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'API test failed' })
        } finally {
            setIsTesting(false)
        }
    }

    const handleDeleteModel = async (modelId: string) => {
        try {
            setFeedback(null)
            const models = await window.electron.models.delete(modelId)
            console.log('[SettingsModal] Model deleted:', modelId)
            setApiModels(models)
            onModelsChange?.({ type: 'deleted', modelId })
            setFeedback({
                kind: 'success',
                message: selectedModelId === modelId
                    ? 'Selected model deleted; switched to Default (Tesseract)'
                    : 'API model deleted',
            })
        } catch (error) {
            console.warn('[SettingsModal] Failed to delete model')
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to delete model' })
        }
    }

    const handleEditModel = async (summary: APIModelSummary) => {
        try {
            const model = await window.electron.models.get(summary.id)
            if (!model) return
            setIsAdding(true)
            setEditingModelId(model.id)
            setModelName(model.name)
            setEditUrl(model.url)
            setEditMethod(model.method)
            setEditBody(model.body || '')
            setEditHeaders(Object.entries(model.headers).map(([name, value]) => ({ name, value })))
            setEditResponsePath(model.responsePath || '')
            setEditAuthValue('')
            setRemoveStoredSecret(false)
            setHasStoredSecret(model.authorization?.hasSecret ?? false)
            setEditAuthType(model.authorization?.type ?? 'None')
            setEditAuthHeaderName(model.authorization?.headerName ?? 'Authorization')
            setEditAuthValueEncoding(model.authorization?.valueEncoding ?? 'raw')
            setRequestBodyType(model.requestBodyType)
            setMultipartImageField(model.multipartFields.find(field => field.kind === 'image')?.name ?? 'file')
            setMultipartTextFields(model.multipartFields
                .filter(field => field.kind === 'text')
                .map(field => ({ name: field.name, value: field.value })))
            setResponseFormat(model.responseFormat)
            setExecutionType(model.execution.type)
            if (model.execution.type === 'poll') {
                setOperationSource(model.execution.operationSource)
                setOperationSelector(model.execution.operationSelector)
                setPollStatusPath(model.execution.statusPath)
                setPollSuccessValues(model.execution.successValues.join(','))
                setPollFailureValues(model.execution.failureValues.join(','))
                setPollIntervalMs(model.execution.intervalMs)
                setPollMaxAttempts(model.execution.maxAttempts)
            }
            setSecretSlots(model.secrets.map(secret => ({
                ...secret,
                value: '',
                hasStoredSecret: secret.hasSecret,
                removeStoredSecret: false,
            })))
            setProviderPreset(model.providerPreset)
            const provider = getOCRProviderTemplate(model.providerPreset)
            if (provider) {
                setAddModelMode('provider')
                setSelectedProviderId(provider.id)
            } else {
                setAddModelMode('curl')
            }
            setParsedCurl({
                url: model.url,
                method: model.method,
                headers: model.headers,
                authorization: model.authorization
                    ? {
                        type: model.authorization.type,
                        value: '',
                        headerName: model.authorization.headerName,
                        valueEncoding: model.authorization.valueEncoding,
                    }
                    : null,
                body: model.body,
                contentType: model.contentType,
                isValid: true
            })
        } catch (error) {
            console.warn('[SettingsModal] Failed to load model for editing')
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to load model for editing' })
        }
    }

    return (
        <div className="settings-overlay" onClick={handleOverlayClick}>
            <div className="settings-content">
                {feedback && (
                    <div
                        className={`settings-feedback ${feedback.kind}`}
                        role={feedback.kind === 'error' ? 'alert' : 'status'}
                    >
                        {feedback.message}
                    </div>
                )}
                {/* General Section */}
                <div className="general-section">
                    <div className="section-header">
                        <span className="label">General</span>
                    </div>
                    <div className="settings-row">
                        <span className="label">Start with system</span>
                        <label className="toggle-switch">
                            <input
                                type="checkbox"
                                checked={startWithSystem}
                                onChange={(e) => handleToggleSetting('startWithSystem', e.target.checked)}
                                disabled={isLoadingSettings}
                            />
                            <span className="slider"></span>
                        </label>
                    </div>
                    <div className="settings-row">
                        <span className="label">Close window after copy</span>
                        <label className="toggle-switch">
                            <input
                                type="checkbox"
                                checked={closeAfterCopy}
                                onChange={(e) => handleToggleSetting('closeAfterCopy', e.target.checked)}
                                disabled={isLoadingSettings}
                            />
                            <span className="slider"></span>
                        </label>
                    </div>
                </div>

                {/* API Model Section */}
                <div className="api-model-section">
                    <div className="section-header">
                        <span className="label">API Model</span>
                        <button
                            className={`add-btn ${isAdding ? 'cancel' : ''}`}
                            onClick={toggleAddMode}
                        >
                            {isAdding ? 'Cancel' : (
                                <><span className="plus">+</span> Add New</>
                            )}
                        </button>
                    </div>

                    {!isAdding ? (
                        <div className="model-list">
                            {/* Default Tesseract */}
                            <div className="model-item">
                                <div className="model-info">
                                    <div className="model-name">Default (Tesseract)</div>
                                    <div className="model-sub">Built-In</div>
                                </div>
                            </div>

                            {/* Saved API Models */}
                            {apiModels.map((model) => (
                                <div key={model.id} className="model-item api-model">
                                    <div className="model-info">
                                        <div className="model-name">{model.name}</div>
                                        <div className="model-sub">{model.method} • {model.endpointHost}</div>
                                    </div>
                                    <div className="model-actions">
                                        <button
                                            className="edit-model-btn"
                                            onClick={() => handleEditModel(model)}
                                            title="Edit model"
                                        >
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
                                                <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" />
                                            </svg>
                                        </button>
                                        <button
                                            className="delete-model-btn"
                                            onClick={() => handleDeleteModel(model.id)}
                                            title="Delete model"
                                        >
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                                            </svg>
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    ) : (
                        /* Add Model Form */
                        <div className="add-model-form">
                            <div className="add-model-tabs" role="tablist" aria-label="Add model method">
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={addModelMode === 'provider'}
                                    className={`add-model-tab ${addModelMode === 'provider' ? 'active' : ''}`}
                                    onClick={handleOpenProviderTab}
                                >
                                    Providers
                                </button>
                                <button
                                    type="button"
                                    role="tab"
                                    aria-selected={addModelMode === 'curl'}
                                    className={`add-model-tab ${addModelMode === 'curl' ? 'active' : ''}`}
                                    onClick={() => setAddModelMode('curl')}
                                >
                                    Advanced cURL
                                </button>
                            </div>

                            {addModelMode === 'provider' && (() => {
                                const selectedProvider = getOCRProviderTemplate(selectedProviderId)
                                const providerCredentialReady = Boolean(editAuthValue.trim() || hasStoredSecret)
                                return selectedProvider && (
                                    <div className="provider-setup" role="tabpanel">
                                        <div className="provider-grid" aria-label="OCR provider">
                                            {OCR_PROVIDER_TEMPLATES.map(provider => (
                                                <button
                                                    type="button"
                                                    key={provider.id}
                                                    className={`provider-card ${selectedProviderId === provider.id ? 'selected' : ''}`}
                                                    onClick={() => handleSelectProvider(provider.id)}
                                                    aria-pressed={selectedProviderId === provider.id}
                                                >
                                                    <span className="provider-name">{provider.name}</span>
                                                    <span className="provider-description">{provider.description}</span>
                                                    <span className="provider-model">{provider.defaultModel}</span>
                                                </button>
                                            ))}
                                        </div>

                                        <div className="form-group provider-key-field">
                                            <label>{selectedProvider.credentialLabel}</label>
                                            <input
                                                type="password"
                                                className="styled-input auth-value-input"
                                                value={editAuthValue}
                                                onChange={(e) => {
                                                    setEditAuthValue(e.target.value)
                                                    if (e.target.value) setRemoveStoredSecret(false)
                                                }}
                                                placeholder={hasStoredSecret ? 'Leave blank to keep stored API key' : 'Paste API key'}
                                                autoComplete="off"
                                            />
                                            {hasStoredSecret && !editAuthValue && (
                                                <span className="provider-key-status">Stored API key will be kept.</span>
                                            )}
                                        </div>

                                        <button
                                            className="parse-btn"
                                            onClick={handleTestModel}
                                            disabled={!providerCredentialReady || isTesting || isLoading}
                                        >
                                            {isTesting ? 'Testing...' : 'Test provider'}
                                        </button>
                                        <button
                                            className="save-model-btn"
                                            onClick={handleSaveModel}
                                            disabled={!providerCredentialReady || isLoading}
                                        >
                                            {isLoading ? 'Saving...' : (editingModelId ? 'Update Provider' : 'Add Provider')}
                                        </button>
                                    </div>
                                )
                            })()}

                            {addModelMode === 'curl' && <div role="tabpanel">
                                <div className="form-group">
                                    <label>Model name</label>
                                    <input
                                        type="text"
                                        className="styled-input model-name-input"
                                        placeholder="Enter a name for this model"
                                        value={modelName}
                                        onChange={(e) => setModelName(e.target.value)}
                                    />
                                </div>

                            {/* cURL Input - Only show if not parsed yet */}
                            {!parsedCurl && (
                                <>
                                    <div className="form-group">
                                        <label>Start from a request template</label>
                                        <div className="response-path-examples">
                                            {API_PROVIDER_PRESETS.map(preset => (
                                                <button
                                                    type="button"
                                                    className="example-item"
                                                    key={preset.id}
                                                    onClick={() => handleUsePreset(preset.id)}
                                                    title={preset.description}
                                                >
                                                    {preset.name}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="form-group">
                                        <div className="curl-label-row">
                                            <label>cURL Command</label>
                                            <span className="curl-hint">
                                                Use <code>{'{{file}}'}</code> or <code>{'{{base64}}'}</code> for image.
                                            </span>
                                        </div>
                                        <span className="curl-support-note">
                                            Supports URL, method, headers, inline data, Basic auth and redirects. Multipart and @file input are rejected.
                                        </span>
                                        <textarea
                                            className="styled-textarea curl-textarea"
                                            placeholder="Paste your cURL command here..."
                                            value={curlText}
                                            onChange={(e) => setCurlText(e.target.value)}
                                            spellCheck={false}
                                        />
                                    </div>

                                    <div className="parse-row">
                                        <button
                                            className="parse-btn"
                                            onClick={handleParse}
                                            disabled={!curlText.trim()}
                                        >
                                            Parse cURL
                                        </button>
                                        {parseError && (
                                            <span className="error-text">{parseError}</span>
                                        )}
                                    </div>
                                </>
                            )}

                            {/* Parsed Fields - Show after successful parse */}
                            {parsedCurl && (
                                <div className="parsed-fields">
                                    {/* Success Header with Edit button */}
                                    <div className="parsed-header-row">
                                        <div className="parse-success">
                                            <svg className="check-icon" width="14" height="14" viewBox="0 0 16 16" fill="none">
                                                <path d="M13.5 4.5L6 12L2.5 8.5" stroke="#22c55e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                            </svg>
                                            <span className="success-text">Parsed</span>
                                        </div>
                                        <button
                                            className="edit-curl-btn"
                                            onClick={() => setParsedCurl(null)}
                                        >
                                            Edit cURL
                                        </button>
                                    </div>

                                    {/* Endpoint - Editable */}
                                    <div className="parsed-field">
                                        <label>Endpoint</label>
                                        <div className="endpoint-row">
                                            <select
                                                className="method-select"
                                                value={editMethod}
                                                onChange={(e) => setEditMethod(e.target.value)}
                                            >
                                                <option value="GET">GET</option>
                                                <option value="POST">POST</option>
                                                <option value="PUT">PUT</option>
                                                <option value="PATCH">PATCH</option>
                                                <option value="DELETE">DELETE</option>
                                            </select>
                                            <input
                                                type="text"
                                                className="styled-input"
                                                value={editUrl}
                                                onChange={(e) => setEditUrl(e.target.value)}
                                                placeholder="https://api.example.com/v1/ocr"
                                            />
                                        </div>
                                    </div>

                                    {/* Headers & Authorization - Combined */}
                                    <div className="parsed-field">
                                        <label>Headers & Authorization</label>

                                        {/* Authorization Controls */}
                                        <div className="auth-edit-row" style={{ marginBottom: editHeaders.length > 0 ? '10px' : '0' }}>
                                            <select
                                                className="auth-type-select"
                                                value={editAuthType}
                                                onChange={(e) => {
                                                    const type = e.target.value as 'Bearer' | 'Basic' | 'API-Key' | 'None'
                                                    setEditAuthType(type)
                                                    if (type === 'Basic') setEditAuthValueEncoding('raw')
                                                }}
                                            >
                                                <option value="Bearer">Bearer</option>
                                                <option value="Basic">Basic</option>
                                                <option value="API-Key">API-Key</option>
                                                <option value="None">None</option>
                                            </select>
                                            {editAuthType !== 'None' && (
                                                <>
                                                    <input
                                                        type="text"
                                                        className="styled-input auth-header-input"
                                                        value={editAuthHeaderName}
                                                        onChange={(e) => setEditAuthHeaderName(e.target.value)}
                                                        placeholder="Header name"
                                                        aria-label="Authorization header name"
                                                    />
                                                    <input
                                                        type="password"
                                                        className="styled-input auth-value-input"
                                                        value={editAuthValue}
                                                        onChange={(e) => {
                                                            setEditAuthValue(e.target.value)
                                                            if (e.target.value) setRemoveStoredSecret(false)
                                                        }}
                                                        placeholder={hasStoredSecret ? 'Leave blank to keep stored credential' : 'Enter token or API key'}
                                                    />
                                                </>
                                            )}
                                        </div>
                                        {editAuthType === 'Basic' && (
                                            <label className="basic-auth-encoding">
                                                <input
                                                    type="checkbox"
                                                    checked={editAuthValueEncoding === 'base64'}
                                                    onChange={(e) => setEditAuthValueEncoding(e.target.checked ? 'base64' : 'raw')}
                                                />
                                                Value is already Base64 encoded
                                            </label>
                                        )}
                                        {editAuthType !== 'None' && hasStoredSecret && !editAuthValue && (
                                            <button
                                                type="button"
                                                className="edit-curl-btn"
                                                onClick={() => setRemoveStoredSecret(value => !value)}
                                            >
                                                {removeStoredSecret ? 'Keep stored credential' : 'Remove stored credential'}
                                            </button>
                                        )}

                                        {editHeaders.map((header, index) => (
                                            <div className="config-row" key={`header-${index}`}>
                                                <input
                                                    className="styled-input"
                                                    value={header.name}
                                                    onChange={(e) => setEditHeaders(items => items.map((item, itemIndex) =>
                                                        itemIndex === index ? { ...item, name: e.target.value } : item))}
                                                    placeholder="Header name"
                                                />
                                                <input
                                                    className="styled-input"
                                                    value={header.value}
                                                    onChange={(e) => setEditHeaders(items => items.map((item, itemIndex) =>
                                                        itemIndex === index ? { ...item, value: e.target.value } : item))}
                                                    placeholder="Value or {{secret.API_KEY}}"
                                                />
                                                <button type="button" className="edit-curl-btn" onClick={() =>
                                                    setEditHeaders(items => items.filter((_, itemIndex) => itemIndex !== index))}>
                                                    Remove
                                                </button>
                                            </div>
                                        ))}
                                        <button type="button" className="edit-curl-btn" onClick={() =>
                                            setEditHeaders(items => [...items, { name: '', value: '' }])}>
                                            + Add header
                                        </button>
                                    </div>

                                    <div className="parsed-field">
                                        <label>Request body</label>
                                        <select
                                            className="styled-input"
                                            value={requestBodyType}
                                            onChange={(e) => setRequestBodyType(e.target.value as APIRequestBodyType)}
                                        >
                                            <option value="template">Template / JSON</option>
                                            <option value="multipart">Multipart image</option>
                                            <option value="binary">Binary image</option>
                                        </select>
                                        {requestBodyType === 'multipart' && (
                                            <>
                                                <input
                                                    type="text"
                                                    className="styled-input"
                                                    value={multipartImageField}
                                                    onChange={(e) => setMultipartImageField(e.target.value)}
                                                    placeholder="Multipart image field, e.g. file"
                                                />
                                                {multipartTextFields.map((field, index) => (
                                                    <div className="config-row" key={`multipart-${index}`}>
                                                        <input className="styled-input" value={field.name} onChange={(e) =>
                                                            setMultipartTextFields(items => items.map((item, itemIndex) =>
                                                                itemIndex === index ? { ...item, name: e.target.value } : item))}
                                                        placeholder="Text field name" />
                                                        <input className="styled-input" value={field.value} onChange={(e) =>
                                                            setMultipartTextFields(items => items.map((item, itemIndex) =>
                                                                itemIndex === index ? { ...item, value: e.target.value } : item))}
                                                        placeholder="Value or {{secret.API_KEY}}" />
                                                        <button type="button" className="edit-curl-btn" onClick={() =>
                                                            setMultipartTextFields(items => items.filter((_, itemIndex) => itemIndex !== index))}>
                                                            Remove
                                                        </button>
                                                    </div>
                                                ))}
                                                <button type="button" className="edit-curl-btn" onClick={() =>
                                                    setMultipartTextFields(items => [...items, { name: '', value: '' }])}>
                                                    + Add text field
                                                </button>
                                            </>
                                        )}
                                    </div>

                                    {/* Body - Editable */}
                                    {requestBodyType === 'template' && <div className="parsed-field">
                                        <div className="body-label-row">
                                            <label>Body</label>
                                            {editBody.includes('{{file}}') && (
                                                <span className="smart-var-badge file">{'{{file}}'}</span>
                                            )}
                                            {editBody.includes('{{base64}}') && (
                                                <span className="smart-var-badge base64">{'{{base64}}'}</span>
                                            )}
                                            {editBody.includes('{{IMG}}') && (
                                                <span className="smart-var-badge file">{'{{IMG}}'}</span>
                                            )}
                                        </div>
                                        <textarea
                                            className="styled-textarea body-textarea"
                                            value={editBody}
                                            onChange={(e) => setEditBody(e.target.value)}
                                            placeholder='{"image": "{{base64}}"}'
                                            spellCheck={false}
                                        />
                                    </div>}

                                    <div className="parsed-field">
                                        <div className="response-path-label-row">
                                            <label>Additional secrets</label>
                                            <span className="field-hint">Reference as {'{{secret.API_KEY}}'}</span>
                                        </div>
                                        {secretSlots.map((secret, index) => (
                                            <div className="config-row secret-config-row" key={`${secret.id}-${index}`}>
                                                <input
                                                    className="styled-input"
                                                    value={secret.id}
                                                    onChange={(e) => setSecretSlots(items => items.map((item, itemIndex) =>
                                                        itemIndex === index ? { ...item, id: e.target.value.toUpperCase() } : item))}
                                                    placeholder="API_KEY"
                                                />
                                                <input
                                                    className="styled-input"
                                                    value={secret.label}
                                                    onChange={(e) => setSecretSlots(items => items.map((item, itemIndex) =>
                                                        itemIndex === index ? { ...item, label: e.target.value } : item))}
                                                    placeholder="Label"
                                                />
                                                <select
                                                    className="auth-type-select"
                                                    value={secret.encoding}
                                                    onChange={(e) => setSecretSlots(items => items.map((item, itemIndex) =>
                                                        itemIndex === index
                                                            ? { ...item, encoding: e.target.value as APISecretEncoding }
                                                            : item))}
                                                >
                                                    <option value="raw">Raw</option>
                                                    <option value="bearer">Bearer</option>
                                                    <option value="basic">Basic</option>
                                                </select>
                                                <input
                                                    type="password"
                                                    className="styled-input auth-value-input"
                                                    value={secret.value}
                                                    onChange={(e) => setSecretSlots(items => items.map((item, itemIndex) =>
                                                        itemIndex === index
                                                            ? { ...item, value: e.target.value, removeStoredSecret: false }
                                                            : item))}
                                                    placeholder={secret.hasStoredSecret ? 'Leave blank to keep' : 'Secret value'}
                                                />
                                                <button
                                                    type="button"
                                                    className="edit-curl-btn"
                                                    onClick={() => setSecretSlots(items => items.filter((_, itemIndex) => itemIndex !== index))}
                                                >
                                                    Remove
                                                </button>
                                            </div>
                                        ))}
                                        <button
                                            type="button"
                                            className="edit-curl-btn"
                                            onClick={() => setSecretSlots(items => [...items, {
                                                id: `SECRET_${items.length + 1}`,
                                                label: `Secret ${items.length + 1}`,
                                                encoding: 'raw',
                                                value: '',
                                                hasStoredSecret: false,
                                                removeStoredSecret: false,
                                            }])}
                                        >
                                            + Add secret slot
                                        </button>
                                    </div>

                                    {/* Response Path - For parsing response */}
                                    <div className="parsed-field">
                                        <div className="response-path-label-row">
                                            <label>Response Path</label>
                                            <span className="field-hint">Optional: path to extract text</span>
                                        </div>
                                        <select
                                            className="styled-input"
                                            value={responseFormat}
                                            onChange={(e) => setResponseFormat(e.target.value as APIResponseFormat)}
                                        >
                                            <option value="json">JSON response</option>
                                            <option value="text">Plain text response</option>
                                        </select>
                                        {responseFormat === 'json' && <>
                                            <input
                                                type="text"
                                                className="styled-input"
                                                value={editResponsePath}
                                                onChange={(e) => setEditResponsePath(e.target.value)}
                                                placeholder="e.g., pages.0.markdown or choices.0.message.content"
                                            />
                                            <div className="response-path-examples">
                                                <span className="example-item" onClick={() => setEditResponsePath('pages.0.markdown')}>Mistral</span>
                                                <span className="example-item" onClick={() => setEditResponsePath('choices.0.message.content')}>OpenAI</span>
                                                <span className="example-item" onClick={() => setEditResponsePath('content.0.text')}>Claude</span>
                                            </div>
                                        </>}
                                    </div>

                                    <div className="parsed-field">
                                        <label>Execution</label>
                                        <select
                                            className="styled-input"
                                            value={executionType}
                                            onChange={(e) => setExecutionType(e.target.value as 'sync' | 'poll')}
                                        >
                                            <option value="sync">Single request</option>
                                            <option value="poll">Submit and poll</option>
                                        </select>
                                        {executionType === 'poll' && <>
                                            <select
                                                className="styled-input"
                                                value={operationSource}
                                                onChange={(e) => setOperationSource(e.target.value as 'header' | 'body')}
                                            >
                                                <option value="header">Operation URL from response header</option>
                                                <option value="body">Operation URL from response JSON</option>
                                            </select>
                                            <input className="styled-input" value={operationSelector} onChange={(e) => setOperationSelector(e.target.value)} placeholder="Header name or JSON path" />
                                            <input className="styled-input" value={pollStatusPath} onChange={(e) => setPollStatusPath(e.target.value)} placeholder="Status path, e.g. status" />
                                            <input className="styled-input" value={pollSuccessValues} onChange={(e) => setPollSuccessValues(e.target.value)} placeholder="Success values, comma separated" />
                                            <input className="styled-input" value={pollFailureValues} onChange={(e) => setPollFailureValues(e.target.value)} placeholder="Failure values, comma separated" />
                                            <div className="endpoint-row">
                                                <input type="number" className="styled-input" value={pollIntervalMs} min={250} max={30000} onChange={(e) => setPollIntervalMs(Number(e.target.value))} aria-label="Polling interval milliseconds" />
                                                <input type="number" className="styled-input" value={pollMaxAttempts} min={1} max={240} onChange={(e) => setPollMaxAttempts(Number(e.target.value))} aria-label="Maximum polling attempts" />
                                            </div>
                                        </>}
                                    </div>

                                    {/* Save Button */}
                                    <button
                                        className="parse-btn"
                                        onClick={handleTestModel}
                                        disabled={!editUrl.trim() || isTesting || isLoading}
                                    >
                                        {isTesting ? 'Testing...' : 'Test with synthetic image'}
                                    </button>
                                    <button
                                        className="save-model-btn"
                                        onClick={handleSaveModel}
                                        disabled={!modelName.trim() || !editUrl.trim() || isLoading}
                                    >
                                        {isLoading ? 'Saving...' : (editingModelId ? 'Update Model' : 'Save New Model')}
                                    </button>
                                </div>
                            )}
                            </div>}
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
