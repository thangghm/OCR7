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

import { useState, useEffect, useRef } from 'react'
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
    getOCRProviderEndpointHost,
    getOCRProviderTemplate,
    OCR_PROVIDER_TEMPLATES,
    type OCRProviderId,
} from '../../shared/providerTemplates'
import {
    canModelTranslate,
    DEFAULT_TRANSLATION_LANGUAGE,
    TRANSLATION_LANGUAGES,
} from '../../shared/translation'
import { DEFAULT_HISTORY_LIMIT, MAX_HISTORY_LIMIT } from '../../shared/history'
import type { AppSettings, ThemePreference, TranslateEngine } from '../../shared/contracts'
import { applyTheme } from '../theme'
import { HotkeyField } from './HotkeyField'
import { builtInOcrName } from '../features/models/modelSelection'
import './SettingsModal.css'

type GeneralToggleKey = 'closeAfterCopy' | 'startWithSystem' | 'autoCleanup' | 'historyEnabled'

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

/** True when the name is empty or one of the built-in provider names, i.e. not typed by the user. */
function isGeneratedModelName(name: string): boolean {
    const trimmed = name.trim()
    return !trimmed || OCR_PROVIDER_TEMPLATES.some(template => template.defaultName === trimmed)
}

const MODEL_NAME_MAX_LENGTH = 100

/** Lets saved models show their provider mark; the summary only carries the endpoint host. */
const PROVIDER_BY_HOST = new Map(
    OCR_PROVIDER_TEMPLATES.map(template => [getOCRProviderEndpointHost(template), template]),
)

/** Rows of the path help. A step is a key name, a list position (from 0) or * for every item. */
const RESPONSE_PATH_SYNTAX: ReadonlyArray<{ path: string; meaning: string }> = [
    { path: 'text', meaning: 'the key text at the top of the reply' },
    { path: 'content.text', meaning: 'the key text inside content' },
    { path: 'content.0.text', meaning: 'the first item of the list content' },
    { path: 'content.*.text', meaning: 'every item of the list, joined' },
]

const RESPONSE_PATH_EXAMPLES = [
    { label: 'OpenAI / Groq', path: 'choices.0.message.content' },
    { label: 'Claude', path: 'content.*.text' },
    { label: 'Gemini', path: 'candidates.0.content.parts.*.text' },
    { label: 'Mistral OCR', path: 'pages.*.markdown' },
    { label: 'OCR.space', path: 'ParsedResults.*.ParsedText' },
]

interface HeaderDraft {
    name: string
    value: string
}

interface MultipartTextDraft {
    name: string
    value: string
}

/** Result of the last connection test. `signature` ties it to the configuration that was tested. */
interface TestStatus {
    kind: 'success' | 'error'
    message: string
    durationMs: number
    signature: string
}

/** Cheap non-cryptographic fingerprint so a stale test result is hidden once the draft changes. */
function fingerprint(value: unknown): string {
    const text = JSON.stringify(value)
    let hash = 5381
    for (let index = 0; index < text.length; index += 1) {
        hash = ((hash << 5) + hash + text.charCodeAt(index)) | 0
    }
    return String(hash)
}

interface ModelActionsProps {
    isTesting: boolean
    isSaving: boolean
    canTest: boolean
    canSave: boolean
    saveLabel: string
    status: TestStatus | null
    onTest: () => void
    onSave: () => void
}

/** Test + save buttons. The test outcome is shown on the button itself, with details underneath. */
function ModelActions({
    isTesting, isSaving, canTest, canSave, saveLabel, status, onTest, onSave,
}: ModelActionsProps) {
    const testLabel = isTesting
        ? 'Testing...'
        : status?.kind === 'success'
            ? `Passed · ${status.durationMs} ms`
            : status?.kind === 'error'
                ? 'Failed · Retry'
                : 'Test'
    const testClass = isTesting ? 'testing' : status?.kind ?? ''

    return (
        <div className="model-form-actions">
            <div className="provider-actions">
                <button
                    type="button"
                    className={`provider-btn secondary test-btn ${testClass}`}
                    onClick={onTest}
                    disabled={!canTest || isTesting || isSaving}
                    aria-busy={isTesting}
                    title="Sends a small generated image (OCR7 TEST 123) to the provider; it may count against your usage"
                >
                    {testLabel}
                </button>
                <button
                    type="button"
                    className="provider-btn primary"
                    onClick={onSave}
                    disabled={!canSave || isSaving || isTesting}
                >
                    {isSaving ? 'Saving...' : saveLabel}
                </button>
            </div>
            {status && !isTesting && (
                <p
                    className={`test-status ${status.kind}`}
                    role={status.kind === 'error' ? 'alert' : 'status'}
                >
                    {status.message}
                </p>
            )}
        </div>
    )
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

interface ToggleRowProps {
    label: string
    hint: string
    checked: boolean
    disabled?: boolean
    onChange: (checked: boolean) => void
}

function ToggleRow({ label, hint, checked, disabled = false, onChange }: ToggleRowProps) {
    return (
        <div className="settings-row">
            <span className="settings-row-text">
                <span className="label">{label}</span>
                <span className="settings-row-hint">{hint}</span>
            </span>
            <label className="toggle-switch">
                <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={(event) => onChange(event.target.checked)}
                    aria-label={label}
                />
                <span className="slider"></span>
            </label>
        </div>
    )
}

const THEME_OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'auto', label: 'Auto' },
]

interface ThemeRowProps {
    value: ThemePreference
    disabled?: boolean
    onChange: (value: ThemePreference) => void
}

/** Light, dark or follow the system, as one segmented control. */
function ThemeRow({ value, disabled = false, onChange }: ThemeRowProps) {
    return (
        <div className="settings-row">
            <span className="settings-row-text">
                <span className="label">Theme</span>
                <span className="settings-row-hint">Auto follows your system</span>
            </span>
            <div className="segmented" role="radiogroup" aria-label="Theme">
                {THEME_OPTIONS.map(option => (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={value === option.value}
                        className={`segmented-option ${value === option.value ? 'active' : ''}`}
                        disabled={disabled}
                        onClick={() => onChange(option.value)}
                    >
                        {option.label}
                    </button>
                ))}
            </div>
        </div>
    )
}

type SettingsTab = 'general' | 'models'

const SETTINGS_TABS: ReadonlyArray<{ id: SettingsTab; label: string }> = [
    { id: 'general', label: 'General' },
    { id: 'models', label: 'Model' },
]

export function SettingsModal({
    isOpen,
    onClose,
    selectedModelId,
    onModelsChange
}: SettingsModalProps) {
    const [tab, setTab] = useState<SettingsTab>('general')
    const overlayRef = useRef<HTMLDivElement>(null)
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
    const [testResult, setTestResult] = useState<TestStatus | null>(null)
    // Request and Response (level 1) start open; Options (level 2) starts closed.
    const [openCards, setOpenCards] = useState<Record<'request' | 'response' | 'options', boolean>>({ request: true, response: true, options: false })
    const resetCards = () => setOpenCards({ request: true, response: true, options: false })
    const setCardOpen = (card: keyof typeof openCards, open: boolean) =>
        setOpenCards(current => (current[card] === open ? current : { ...current, [card]: open }))
    const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null)
    const [translateLanguage, setTranslateLanguage] = useState(DEFAULT_TRANSLATION_LANGUAGE)
    const [translateEngine, setTranslateEngine] = useState<TranslateEngine>('mymemory')
    const [translateModelId, setTranslateModelId] = useState('')

    // General settings
    const [toggles, setToggles] = useState<Record<GeneralToggleKey, boolean>>({
        closeAfterCopy: false,
        startWithSystem: false,
        autoCleanup: false,
        historyEnabled: false,
    })
    const [theme, setTheme] = useState<ThemePreference>('auto')
    const [historyLimit, setHistoryLimit] = useState(DEFAULT_HISTORY_LIMIT)
    // What the number box shows while typing; saved on blur or Enter.
    const [historyLimitDraft, setHistoryLimitDraft] = useState(String(DEFAULT_HISTORY_LIMIT))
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
            setTab('general')
            loadSettings()
            loadModels()
        }
    }, [isOpen])

    const loadSettings = async () => {
        try {
            setIsLoadingSettings(true)
            const settings = await window.electron?.settings?.get()
            if (settings) {
                setToggles({
                    closeAfterCopy: settings.closeAfterCopy,
                    startWithSystem: settings.startWithSystem,
                    autoCleanup: settings.autoCleanup,
                    historyEnabled: settings.historyEnabled,
                })
                setTheme(settings.theme)
                setHistoryLimit(settings.historyLimit)
                setHistoryLimitDraft(String(settings.historyLimit))
                setTranslateLanguage(settings.translateTargetLanguage)
                setTranslateEngine(settings.translateEngine)
                setTranslateModelId(settings.translateModelId)
                console.log('[SettingsModal] Loaded settings:', settings)
            }
        } catch (error) {
            console.warn('[SettingsModal] Failed to load settings')
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to load settings' })
        } finally {
            setIsLoadingSettings(false)
        }
    }

    const handleToggleSetting = async (key: GeneralToggleKey, value: boolean) => {
        const previous = toggles[key]
        try {
            setFeedback(null)
            setToggles(current => ({ ...current, [key]: value }))
            await window.electron?.settings?.set(key, value)
            console.log('[SettingsModal] Setting updated:', key, '=', value)
        } catch (error) {
            setToggles(current => ({ ...current, [key]: previous }))
            console.warn('[SettingsModal] Failed to update setting')
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to update setting' })
        }
    }

    // The theme changes on the spot; if it cannot be saved, the previous one comes back.
    const handleThemeChange = async (next: ThemePreference) => {
        const previous = theme
        if (next === previous) return
        try {
            setFeedback(null)
            setTheme(next)
            applyTheme(next)
            await window.electron?.settings?.set('theme', next)
        } catch (error) {
            setTheme(previous)
            applyTheme(previous)
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to update setting' })
        }
    }

    const handleHistoryLimitCommit = async () => {
        const parsed = Math.round(Number(historyLimitDraft))
        if (!historyLimitDraft.trim() || !Number.isFinite(parsed)) {
            setHistoryLimitDraft(String(historyLimit))
            return
        }
        const next = Math.min(MAX_HISTORY_LIMIT, Math.max(1, parsed))
        setHistoryLimitDraft(String(next))
        if (next === historyLimit) return
        const previous = historyLimit
        try {
            setFeedback(null)
            setHistoryLimit(next)
            await window.electron?.settings?.set('historyLimit', next)
            console.log('[SettingsModal] Setting updated: historyLimit =', next)
        } catch (error) {
            setHistoryLimit(previous)
            setHistoryLimitDraft(String(previous))
            console.warn('[SettingsModal] Failed to update setting')
            setFeedback({ kind: 'error', message: error instanceof Error ? error.message : 'Failed to update setting' })
        }
    }

    const handleTranslateSetting = async <K extends 'translateTargetLanguage' | 'translateEngine' | 'translateModelId'>(
        key: K,
        value: AppSettings[K],
    ) => {
        const previous = { translateTargetLanguage: translateLanguage, translateEngine, translateModelId }[key]
        const apply = (next: unknown) => {
            if (key === 'translateTargetLanguage') setTranslateLanguage(next as string)
            if (key === 'translateEngine') setTranslateEngine(next as TranslateEngine)
            if (key === 'translateModelId') setTranslateModelId(next as string)
        }
        try {
            setFeedback(null)
            apply(value)
            await window.electron?.settings?.set(key, value)
        } catch (error) {
            apply(previous)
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

    // The Options section starts collapsed. Its summary counts what is set inside, so closed does not mean empty.
    const optionsInUse = editHeaders.length + secretSlots.length + (executionType === 'poll' ? 1 : 0) + (requestBodyType !== 'template' ? 1 : 0)
    // What a closed card shows in place of its fields.
    const requestHost = (() => {
        try { return new URL(editUrl).host } catch { return editUrl.trim() }
    })()
    const requestSummary = [editMethod, requestHost].filter(Boolean).join(' ')
    const responseSummary = editResponsePath.trim() ? `Path: ${editResponsePath.trim()}` : 'Text is detected automatically'

    if (!isOpen) return null

    // Each tab starts at its top, so a scroll position from the other tab never carries over.
    const selectTab = (next: SettingsTab) => {
        setTab(next)
        overlayRef.current?.scrollTo({ top: 0 })
    }

    const handleTabKeyDown = (event: React.KeyboardEvent) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        const next: SettingsTab = tab === 'general' ? 'models' : 'general'
        selectTab(next)
        document.getElementById(`settings-tab-${next}`)?.focus()
    }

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
        // Follow the provider's default name only while the user has not typed their own.
        if (isGeneratedModelName(modelName)) setModelName(provider.defaultName)
        setSelectedProviderId(providerId)
        setProviderPreset(providerId)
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
        if (isGeneratedModelName(modelName)) setModelName(defaultProvider.defaultName)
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
                resetCards()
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
        resetCards()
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
        setTestResult(null)
        resetCards()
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
        setTestResult(null)
        const jobId = `ocr_test_${Date.now()}`
        let signature = ''
        try {
            const input = buildActiveModelInput()
            signature = fingerprint(input)
            const result = await window.electron.api.test(
                jobId,
                editingModelId,
                input,
                createAPITestImage(),
            )
            setTestResult(result.success
                ? {
                    kind: 'success',
                    durationMs: result.durationMs,
                    signature,
                    message: result.textPreview ? `Read: ${result.textPreview}` : 'Response accepted',
                }
                : {
                    kind: 'error',
                    durationMs: result.durationMs,
                    signature,
                    message: result.error?.message || 'API test failed',
                })
        } catch (error) {
            setTestResult({
                kind: 'error',
                durationMs: 0,
                signature,
                message: error instanceof Error ? error.message : 'API test failed',
            })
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
            resetCards()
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

    let draftFingerprint = ''
    if (isAdding) {
        try {
            draftFingerprint = fingerprint(buildActiveModelInput())
        } catch {
            // Incomplete drafts have no stable fingerprint; handleTestModel reports the validation error.
        }
    }
    const visibleTestResult = testResult && testResult.signature === draftFingerprint ? testResult : null

    return (
        <div className="settings-overlay" ref={overlayRef} onClick={handleOverlayClick}>
            <div className="settings-content">
                <div className="settings-tabs" role="tablist" aria-label="Settings sections" onKeyDown={handleTabKeyDown}>
                    {SETTINGS_TABS.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            role="tab"
                            id={`settings-tab-${item.id}`}
                            aria-selected={tab === item.id}
                            aria-controls={`settings-panel-${item.id}`}
                            tabIndex={tab === item.id ? 0 : -1}
                            className={`settings-tab ${tab === item.id ? 'active' : ''}`}
                            onClick={() => selectTab(item.id)}
                        >
                            {item.label}
                        </button>
                    ))}
                </div>
                {feedback && (
                    <div
                        className={`settings-feedback ${feedback.kind}`}
                        role={feedback.kind === 'error' ? 'alert' : 'status'}
                    >
                        {feedback.message}
                    </div>
                )}
                {tab === 'general' && (
                <div className="settings-panel" role="tabpanel" id="settings-panel-general" aria-labelledby="settings-tab-general">
                    <div className="section-header">
                        <span className="label">Appearance</span>
                    </div>
                    <ThemeRow value={theme} disabled={isLoadingSettings} onChange={handleThemeChange} />

                    <div className="section-header">
                        <span className="label">Capture</span>
                    </div>
                    <HotkeyField />

                    <div className="section-header">
                        <span className="label">After recognition</span>
                    </div>
                    <ToggleRow
                        label="Clean up text automatically"
                        hint="Join broken lines and fix spacing"
                        checked={toggles.autoCleanup}
                        disabled={isLoadingSettings}
                        onChange={(checked) => handleToggleSetting('autoCleanup', checked)}
                    />
                    <ToggleRow
                        label="Close window after copy"
                        hint="Hide the window once text is copied"
                        checked={toggles.closeAfterCopy}
                        disabled={isLoadingSettings}
                        onChange={(checked) => handleToggleSetting('closeAfterCopy', checked)}
                    />

                    <div className="section-header">
                        <span className="label">History</span>
                    </div>
                    <ToggleRow
                        label="Save recent results"
                        hint="Keeps recent results as text. Open them with the clock button"
                        checked={toggles.historyEnabled}
                        disabled={isLoadingSettings}
                        onChange={(checked) => handleToggleSetting('historyEnabled', checked)}
                    />
                    <div className="settings-row">
                        <span className="settings-row-text">
                            <span className="label">Results to keep</span>
                            <span className="settings-row-hint">{`1 to ${MAX_HISTORY_LIMIT}; older results are removed`}</span>
                        </span>
                        <input
                            type="number"
                            className="settings-select settings-number"
                            value={historyLimitDraft}
                            min={1}
                            max={MAX_HISTORY_LIMIT}
                            step={1}
                            disabled={isLoadingSettings || !toggles.historyEnabled}
                            onChange={(e) => setHistoryLimitDraft(e.target.value)}
                            onBlur={handleHistoryLimitCommit}
                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
                            aria-label="Number of results to keep"
                        />
                    </div>

                {/* Translation Section */}
                <div className="translation-section">
                    <div className="section-header">
                        <span className="label">Translation</span>
                    </div>
                    <div className="settings-row">
                        <span className="settings-row-text">
                            <span className="label">Translate to</span>
                            <span className="settings-row-hint">Target language for the Translate button</span>
                        </span>
                        <select
                            className="settings-select"
                            value={translateLanguage}
                            onChange={(e) => handleTranslateSetting('translateTargetLanguage', e.target.value)}
                            disabled={isLoadingSettings}
                            aria-label="Target language"
                        >
                            {TRANSLATION_LANGUAGES.map(language => (
                                <option key={language.code} value={language.code}>{language.name}</option>
                            ))}
                        </select>
                    </div>
                    <div className="settings-row">
                        <span className="settings-row-text">
                            <span className="label">Engine</span>
                            <span className="settings-row-hint">
                                {translateEngine === 'mymemory'
                                    ? 'Free, no key. About 5,000 characters per day.'
                                    : 'Uses one of your API models and its free tier.'}
                            </span>
                        </span>
                        <select
                            className="settings-select"
                            value={translateEngine}
                            onChange={(e) => handleTranslateSetting('translateEngine', e.target.value as TranslateEngine)}
                            disabled={isLoadingSettings}
                            aria-label="Translation engine"
                        >
                            <option value="mymemory">MyMemory (free)</option>
                            <option value="model">API model</option>
                        </select>
                    </div>
                    {translateEngine === 'model' && (() => {
                        const translatable = apiModels.filter(model => {
                            const provider = PROVIDER_BY_HOST.get(model.endpointHost)
                            return provider ? canModelTranslate(provider.id) : false
                        })
                        return (
                            <div className="settings-row">
                                <span className="settings-row-text">
                                    <span className="label">Model</span>
                                    <span className="settings-row-hint">
                                        {translatable.length
                                            ? 'OpenAI, Gemini, Claude, OpenRouter, Groq or DeepSeek models'
                                            : 'Add an OpenAI, Gemini, Claude, OpenRouter, Groq or DeepSeek model first'}
                                    </span>
                                </span>
                                <select
                                    className="settings-select"
                                    value={translateModelId}
                                    onChange={(e) => handleTranslateSetting('translateModelId', e.target.value)}
                                    disabled={isLoadingSettings || translatable.length === 0}
                                    aria-label="Translation model"
                                >
                                    <option value="">Select a model</option>
                                    {translatable.map(model => (
                                        <option key={model.id} value={model.id}>{model.name}</option>
                                    ))}
                                </select>
                            </div>
                        )
                    })()}
                    <p className="translation-privacy">
                        Translating sends the OCR text to {translateEngine === 'mymemory' ? 'MyMemory (api.mymemory.translated.net)' : 'the selected provider'}.
                    </p>
                </div>

                    <div className="section-header">
                        <span className="label">App</span>
                    </div>
                    <ToggleRow
                        label="Start with system"
                        hint="Launch OCR7 when you sign in"
                        checked={toggles.startWithSystem}
                        disabled={isLoadingSettings}
                        onChange={(checked) => handleToggleSetting('startWithSystem', checked)}
                    />
                </div>
                )}

                {tab === 'models' && (
                <div className="api-model-section" role="tabpanel" id="settings-panel-models" aria-labelledby="settings-tab-models">
                    <div className="section-header">
                        <span className="label">API Models{apiModels.length > 0 ? ` (${apiModels.length})` : ''}</span>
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
                            {/* Built-in OCR */}
                            <div className={`model-item ${selectedModelId === 'tesseract' ? 'active' : ''}`}>
                                <span className="model-mark builtin" aria-hidden="true">{builtInOcrName().charAt(0)}</span>
                                <div className="model-info">
                                    <div className="model-name">{`Default (${builtInOcrName()})`}</div>
                                    <div className="model-sub">Built-in OCR</div>
                                </div>
                                {selectedModelId === 'tesseract' && <span className="model-badge active">In use</span>}
                            </div>

                            {apiModels.length === 0 && (
                                <div className="model-empty">
                                    No API models yet. Choose <strong>Add New</strong> to connect OpenAI, Gemini,
                                    Mistral and more.
                                </div>
                            )}

                            {/* Saved API Models */}
                            {apiModels.map((model) => {
                                const provider = PROVIDER_BY_HOST.get(model.endpointHost)
                                const isActive = selectedModelId === model.id
                                const isConfirming = pendingDeleteId === model.id
                                return (
                                    <div key={model.id} className={`model-item api-model ${isActive ? 'active' : ''}`}>
                                        <span className="model-mark" aria-hidden="true">{provider?.mark ?? 'API'}</span>
                                        <div className="model-info">
                                            <div className="model-name" title={model.name}>{model.name}</div>
                                            <div className="model-sub">
                                                {provider?.name ?? model.method} · {model.endpointHost}
                                            </div>
                                        </div>
                                        {isActive && <span className="model-badge active">In use</span>}
                                        {!model.hasSecret && <span className="model-badge warn" title="No API key stored">No key</span>}
                                        {isConfirming ? (
                                            <div className="model-actions confirm" role="group" aria-label={`Delete ${model.name}?`}>
                                                <button
                                                    type="button"
                                                    className="confirm-delete-btn"
                                                    onClick={() => {
                                                        setPendingDeleteId(null)
                                                        handleDeleteModel(model.id)
                                                    }}
                                                >
                                                    Delete
                                                </button>
                                                <button
                                                    type="button"
                                                    className="cancel-delete-btn"
                                                    onClick={() => setPendingDeleteId(null)}
                                                >
                                                    Keep
                                                </button>
                                            </div>
                                        ) : (
                                            <div className="model-actions">
                                                <button
                                                    type="button"
                                                    className="edit-model-btn"
                                                    onClick={() => handleEditModel(model)}
                                                    title="Edit model"
                                                    aria-label={`Edit ${model.name}`}
                                                >
                                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                        <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" />
                                                        <path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" />
                                                    </svg>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="delete-model-btn"
                                                    onClick={() => setPendingDeleteId(model.id)}
                                                    title="Delete model"
                                                    aria-label={`Delete ${model.name}`}
                                                >
                                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                        <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                                                    </svg>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                )
                            })}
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
                                        <div className="form-group">
                                            <label htmlFor="provider-select">Provider</label>
                                            <select
                                                id="provider-select"
                                                className="styled-input"
                                                value={selectedProviderId}
                                                onChange={(e) => handleSelectProvider(e.target.value as OCRProviderId)}
                                            >
                                                <optgroup label="Vision AI">
                                                    {OCR_PROVIDER_TEMPLATES.filter(provider => provider.kind !== 'ocr').map(provider => (
                                                        <option key={provider.id} value={provider.id}>{provider.name}</option>
                                                    ))}
                                                </optgroup>
                                                <optgroup label="OCR engines">
                                                    {OCR_PROVIDER_TEMPLATES.filter(provider => provider.kind === 'ocr').map(provider => (
                                                        <option key={provider.id} value={provider.id}>{provider.name}</option>
                                                    ))}
                                                </optgroup>
                                            </select>
                                        </div>

                                        <div className="provider-detail">
                                            <div className="provider-detail-head">
                                                <span className="provider-name">{selectedProvider.name}</span>
                                                <span className={`provider-kind ${selectedProvider.kind}`}>
                                                    {selectedProvider.kind === 'ocr' ? 'OCR engine' : 'Vision AI'}
                                                </span>
                                            </div>
                                            <p className="provider-description">{selectedProvider.description}</p>
                                            <dl className="provider-meta">
                                                <dt>Model</dt>
                                                <dd title={selectedProvider.defaultModel}>{selectedProvider.defaultModel}</dd>
                                                <dt>Endpoint</dt>
                                                <dd>{getOCRProviderEndpointHost(selectedProvider)}</dd>
                                            </dl>
                                        </div>

                                        <div className="form-group provider-key-field">
                                            <label htmlFor="provider-model-name">Name</label>
                                            <input
                                                id="provider-model-name"
                                                type="text"
                                                className="styled-input model-name-input"
                                                value={modelName}
                                                maxLength={MODEL_NAME_MAX_LENGTH}
                                                onChange={(e) => setModelName(e.target.value)}
                                                placeholder={selectedProvider.defaultName}
                                            />
                                        </div>

                                        <div className="form-group provider-key-field">
                                            <label htmlFor="provider-api-key">{selectedProvider.credentialLabel}</label>
                                            <input
                                                id="provider-api-key"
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

                                        <ModelActions
                                            isTesting={isTesting}
                                            isSaving={isLoading}
                                            canTest={providerCredentialReady}
                                            canSave={providerCredentialReady}
                                            saveLabel={editingModelId ? 'Update Provider' : 'Add Provider'}
                                            status={visibleTestResult}
                                            onTest={handleTestModel}
                                            onSave={handleSaveModel}
                                        />
                                    </div>
                                )
                            })()}

                            {addModelMode === 'curl' && <div role="tabpanel">
                                <div className="form-group">
                                    <label>Model name</label>
                                    <input
                                        type="text"
                                        className="styled-input model-name-input"
                                        maxLength={MODEL_NAME_MAX_LENGTH}
                                        placeholder="Enter a name for this model"
                                        value={modelName}
                                        onChange={(e) => setModelName(e.target.value)}
                                    />
                                </div>

                            {/* Step 1: get a request into the editor */}
                            {!parsedCurl && (
                                <div className="curl-start">
                                    <p className="curl-intro">
                                        Connect any OCR API: paste a working <strong>cURL</strong> example from the
                                        provider's docs and OCR7 fills in the URL, headers and key for you.
                                    </p>
                                    <div className="form-group">
                                        <div className="curl-label-row">
                                            <label>cURL command</label>
                                            <span className="curl-hint">
                                                Put <code>{'{{base64}}'}</code> or <code>{'{{file}}'}</code> where the image goes
                                            </span>
                                        </div>
                                        <textarea
                                            className="styled-textarea curl-textarea"
                                            placeholder={'curl https://api.example.com/ocr \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -d \'{"image": "{{base64}}"}\''}
                                            value={curlText}
                                            onChange={(e) => setCurlText(e.target.value)}
                                            spellCheck={false}
                                        />
                                        <span className="curl-support-note">
                                            Supported: URL, method, headers, inline data, Basic auth. Not supported: multipart (-F)
                                            and @file input — use a template below for file upload.
                                        </span>
                                    </div>

                                    <div className="parse-row">
                                        <button
                                            type="button"
                                            className="parse-btn"
                                            onClick={handleParse}
                                            disabled={!curlText.trim()}
                                        >
                                            Parse cURL
                                        </button>
                                        {parseError && (
                                            <span className="error-text" role="alert">{parseError}</span>
                                        )}
                                    </div>

                                    <div className="curl-divider"><span>or start from a template</span></div>
                                    <div className="template-list">
                                        {API_PROVIDER_PRESETS.map(preset => (
                                            <button
                                                type="button"
                                                className="template-item"
                                                key={preset.id}
                                                onClick={() => handleUsePreset(preset.id)}
                                            >
                                                <span className="template-name">{preset.name}</span>
                                                <span className="template-desc">{preset.description}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Step 2: review the request, response and options */}
                            {parsedCurl && (
                                <div className="parsed-fields">
                                    <div className="parsed-header-row">
                                        <div className="parse-success">
                                            <svg className="check-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                                <path d="M13.5 4.5L6 12L2.5 8.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                            </svg>
                                            <span className="success-text">Request ready — review the details</span>
                                        </div>
                                        <button
                                            type="button"
                                            className="edit-curl-btn"
                                            onClick={() => setParsedCurl(null)}
                                            title="Go back to the cURL command and change it"
                                        >
                                            Edit cURL
                                        </button>
                                    </div>

                                    {/* Section 1: the request OCR7 will send */}
                                    <details
                                        className="curl-card level-1"
                                        open={openCards.request}
                                        onToggle={(e) => setCardOpen('request', e.currentTarget.open)}
                                    >
                                        <summary>
                                            <span className="curl-card-text">
                                                <span className="curl-card-title"><span className="step-no">1</span>Request</span>
                                                {!openCards.request && <span className="curl-card-hint">{requestSummary}</span>}
                                            </span>
                                            <span className="curl-card-chevron" aria-hidden="true" />
                                        </summary>
                                        <div className="curl-card-body">

                                            <div className="parsed-field">
                                                <label>Where to send it</label>
                                                <div className="endpoint-row">
                                                    <select
                                                        className="method-select"
                                                        value={editMethod}
                                                        onChange={(e) => setEditMethod(e.target.value)}
                                                        aria-label="HTTP method"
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
                                                        aria-label="Endpoint URL"
                                                    />
                                                </div>
                                            </div>

                                            <div className="parsed-field">
                                                <label>API key</label>
                                                <div className="auth-edit-row">
                                                    <select
                                                        className="auth-type-select"
                                                        value={editAuthType}
                                                        onChange={(e) => {
                                                            const type = e.target.value as 'Bearer' | 'Basic' | 'API-Key' | 'None'
                                                            setEditAuthType(type)
                                                            if (type === 'Basic') setEditAuthValueEncoding('raw')
                                                            if (type === 'API-Key' && editAuthHeaderName.trim().toLowerCase() === 'authorization') {
                                                                setEditAuthHeaderName('x-api-key')
                                                            }
                                                            if (type === 'Bearer' || type === 'Basic') setEditAuthHeaderName('Authorization')
                                                        }}
                                                        aria-label="Authorization type"
                                                    >
                                                        <option value="Bearer">Bearer token</option>
                                                        <option value="API-Key">Custom header</option>
                                                        <option value="Basic">Basic auth</option>
                                                        <option value="None">No key</option>
                                                    </select>
                                                    {editAuthType !== 'None' && (
                                                        <>
                                                            {(editAuthType === 'API-Key'
                                                                || editAuthHeaderName.trim().toLowerCase() !== 'authorization') && (
                                                                <input
                                                                    type="text"
                                                                    className="styled-input auth-header-input"
                                                                    value={editAuthHeaderName}
                                                                    onChange={(e) => setEditAuthHeaderName(e.target.value)}
                                                                    placeholder="Header, e.g. x-api-key"
                                                                    aria-label="Authorization header name"
                                                                />
                                                            )}
                                                            <input
                                                                type="password"
                                                                className="styled-input auth-value-input"
                                                                value={editAuthValue}
                                                                onChange={(e) => {
                                                                    setEditAuthValue(e.target.value)
                                                                    if (e.target.value) setRemoveStoredSecret(false)
                                                                }}
                                                                placeholder={hasStoredSecret ? 'Leave blank to keep stored key' : 'Paste key or token'}
                                                                autoComplete="off"
                                                                aria-label="API key value"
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
                                                    <div className="stored-key-row">
                                                        <span className="provider-key-status">
                                                            {removeStoredSecret ? 'Stored key will be removed on save.' : 'A key is stored securely.'}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="edit-curl-btn"
                                                            onClick={() => setRemoveStoredSecret(value => !value)}
                                                        >
                                                            {removeStoredSecret ? 'Keep key' : 'Remove key'}
                                                        </button>
                                                    </div>
                                                )}
                                            </div>

                                            <div className="parsed-field">
                                                {requestBodyType === 'multipart' && (
                                                    <div className="sub-fields labelled">
                                                        <div className="sub-field">
                                                            <label htmlFor="multipart-image-field">File field name</label>
                                                            <input
                                                                id="multipart-image-field"
                                                                type="text"
                                                                className="styled-input"
                                                                value={multipartImageField}
                                                                onChange={(e) => setMultipartImageField(e.target.value)}
                                                                placeholder="e.g. file"
                                                            />
                                                        </div>
                                                        <div className="sub-field">
                                                            {multipartTextFields.length > 0 && <label>Extra form fields</label>}
                                                            {multipartTextFields.map((field, index) => (
                                                                <div className="config-row" key={`multipart-${index}`}>
                                                                    <input className="styled-input" value={field.name} onChange={(e) =>
                                                                        setMultipartTextFields(items => items.map((item, itemIndex) =>
                                                                            itemIndex === index ? { ...item, name: e.target.value } : item))}
                                                                    placeholder="Field name" aria-label="Text field name" />
                                                                    <input className="styled-input" value={field.value} onChange={(e) =>
                                                                        setMultipartTextFields(items => items.map((item, itemIndex) =>
                                                                            itemIndex === index ? { ...item, value: e.target.value } : item))}
                                                                    placeholder="Value" aria-label="Text field value" />
                                                                    <button type="button" className="edit-curl-btn" onClick={() =>
                                                                        setMultipartTextFields(items => items.filter((_, itemIndex) => itemIndex !== index))}>
                                                                        Remove
                                                                    </button>
                                                                </div>
                                                            ))}
                                                            <button type="button" className="edit-curl-btn" onClick={() =>
                                                                setMultipartTextFields(items => [...items, { name: '', value: '' }])}>
                                                                + Add extra form field
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}

                                                {requestBodyType === 'template' && (
                                                    <div className="sub-fields">
                                                        <div className="body-label-row">
                                                            <label>JSON body</label>
                                                            {/\{\{(?:file|img)\}\}/i.test(editBody) && (
                                                                <span className="smart-var-badge file" title="Full image as a data URL">{'{{file}}'}</span>
                                                            )}
                                                            {/\{\{base64\}\}/i.test(editBody) && (
                                                                <span className="smart-var-badge base64" title="Image bytes as base64, no prefix">{'{{base64}}'}</span>
                                                            )}
                                                            {/\{\{mime\}\}/i.test(editBody) && (
                                                                <span className="smart-var-badge file" title="Image type, e.g. image/png">{'{{mime}}'}</span>
                                                            )}
                                                        </div>
                                                        <textarea
                                                            className="styled-textarea body-textarea"
                                                            value={editBody}
                                                            onChange={(e) => setEditBody(e.target.value)}
                                                            placeholder='{"image": "{{base64}}"}'
                                                            spellCheck={false}
                                                        />
                                                        <span className="field-hint">
                                                            <code>{'{{file}}'}</code> data URL · <code>{'{{base64}}'}</code> bytes only · <code>{'{{mime}}'}</code> image type
                                                        </span>
                                                    </div>
                                                )}
                                                {requestBodyType === 'binary' && (
                                                    <>
                                                        <label>Request body</label>
                                                        <span className="field-hint">The captured image is sent as the entire request body.</span>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    </details>

                                    {/* Section 2: how to read the reply */}
                                    <details
                                        className="curl-card level-1"
                                        open={openCards.response}
                                        onToggle={(e) => setCardOpen('response', e.currentTarget.open)}
                                    >
                                        <summary>
                                            <span className="curl-card-text">
                                                <span className="curl-card-title"><span className="step-no">2</span>Response</span>
                                                {!openCards.response && <span className="curl-card-hint">{responseSummary}</span>}
                                            </span>
                                            <span className="curl-card-chevron" aria-hidden="true" />
                                        </summary>
                                        <div className="curl-card-body">
                                            {responseFormat === 'json' && (
                                                <div className="parsed-field">
                                                    <div className="response-path-label-row">
                                                        <label htmlFor="response-path">Path to the text <span className="optional">(optional)</span></label>
                                                        <span className="field-hint">Leave empty to detect it automatically</span>
                                                    </div>
                                                    <input
                                                        id="response-path"
                                                        type="text"
                                                        className="styled-input"
                                                        value={editResponsePath}
                                                        onChange={(e) => setEditResponsePath(e.target.value)}
                                                        placeholder="e.g. choices.0.message.content"
                                                    />
                                                    <div className="response-path-examples">
                                                        {RESPONSE_PATH_EXAMPLES.map(example => (
                                                            <button
                                                                type="button"
                                                                key={example.label}
                                                                className="example-item"
                                                                title={example.path}
                                                                onClick={() => setEditResponsePath(example.path)}
                                                            >
                                                                {example.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                    <dl className="path-examples" aria-label="Path examples">
                                                        {RESPONSE_PATH_SYNTAX.map(row => (
                                                            <div key={row.path}>
                                                                <dt><code>{row.path}</code></dt>
                                                                <dd>{row.meaning}</dd>
                                                            </div>
                                                        ))}
                                                    </dl>
                                                </div>
                                            )}
                                        </div>
                                    </details>

                                    {/* Level 2: rarely needed options */}
                                    <details
                                        className="curl-card level-2"
                                        open={openCards.options}
                                        onToggle={(e) => setCardOpen('options', e.currentTarget.open)}
                                    >
                                        <summary>
                                            <span className="curl-card-text">
                                                <span className="curl-card-title">Options</span>
                                                <span className="curl-card-hint">how the image is sent · extra headers · secrets · async polling</span>
                                            </span>
                                            {optionsInUse > 0 && <span className="curl-card-badge">{optionsInUse} set</span>}
                                            <span className="curl-card-chevron" aria-hidden="true" />
                                        </summary>
                                        <div className="curl-card-body">
                                            <div className="parsed-field">
                                                <label htmlFor="request-body-type">How the image is sent</label>
                                                <select
                                                    id="request-body-type"
                                                    className="styled-input"
                                                    value={requestBodyType}
                                                    onChange={(e) => setRequestBodyType(e.target.value as APIRequestBodyType)}
                                                >
                                                    <option value="template">Inside a JSON body (base64 / data URL)</option>
                                                    <option value="multipart">As an uploaded file (multipart form)</option>
                                                    <option value="binary">As raw image bytes</option>
                                                </select>
                                            </div>

                                            {/* A model saved as plain text keeps that choice here; new models detect it from the reply. */}
                                            {responseFormat === 'text' && (
                                                <div className="parsed-field">
                                                    <label htmlFor="response-format">Reply format</label>
                                                    <select
                                                        id="response-format"
                                                        className="styled-input"
                                                        value={responseFormat}
                                                        onChange={(e) => setResponseFormat(e.target.value as APIResponseFormat)}
                                                    >
                                                        <option value="json">JSON — find the text field</option>
                                                        <option value="text">Plain text</option>
                                                    </select>
                                                </div>
                                            )}

                                            <div className="parsed-field">
                                                <label>Extra headers</label>
                                                {editHeaders.map((header, index) => (
                                                    <div className="config-row" key={`header-${index}`}>
                                                        <input
                                                            className="styled-input"
                                                            value={header.name}
                                                            onChange={(e) => setEditHeaders(items => items.map((item, itemIndex) =>
                                                                itemIndex === index ? { ...item, name: e.target.value } : item))}
                                                            placeholder="Header name"
                                                            aria-label="Header name"
                                                        />
                                                        <input
                                                            className="styled-input"
                                                            value={header.value}
                                                            onChange={(e) => setEditHeaders(items => items.map((item, itemIndex) =>
                                                                itemIndex === index ? { ...item, value: e.target.value } : item))}
                                                            placeholder="Value or {{secret.API_KEY}}"
                                                            aria-label="Header value"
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
                                                <div className="response-path-label-row">
                                                    <label>Extra secrets</label>
                                                    <span className="field-hint">Use as {'{{secret.NAME}}'} in the URL, headers or body</span>
                                                </div>
                                                {secretSlots.map((secret, index) => (
                                                    <div className="config-row secret-config-row" key={`${secret.id}-${index}`}>
                                                        <input
                                                            className="styled-input"
                                                            value={secret.id}
                                                            onChange={(e) => setSecretSlots(items => items.map((item, itemIndex) =>
                                                                itemIndex === index ? { ...item, id: e.target.value.toUpperCase() } : item))}
                                                            placeholder="API_KEY"
                                                            aria-label="Secret name"
                                                        />
                                                        <input
                                                            className="styled-input"
                                                            value={secret.label}
                                                            onChange={(e) => setSecretSlots(items => items.map((item, itemIndex) =>
                                                                itemIndex === index ? { ...item, label: e.target.value } : item))}
                                                            placeholder="Label"
                                                            aria-label="Secret label"
                                                        />
                                                        <select
                                                            className="auth-type-select"
                                                            value={secret.encoding}
                                                            onChange={(e) => setSecretSlots(items => items.map((item, itemIndex) =>
                                                                itemIndex === index
                                                                    ? { ...item, encoding: e.target.value as APISecretEncoding }
                                                                    : item))}
                                                            aria-label="Secret encoding"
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
                                                            autoComplete="off"
                                                            aria-label="Secret value"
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
                                                    + Add secret
                                                </button>
                                            </div>

                                            <div className="parsed-field">
                                                <label>Result delivery</label>
                                                <select
                                                    className="styled-input"
                                                    value={executionType}
                                                    onChange={(e) => setExecutionType(e.target.value as 'sync' | 'poll')}
                                                >
                                                    <option value="sync">Instant — the reply contains the text</option>
                                                    <option value="poll">Async — submit, then poll until done</option>
                                                </select>
                                                {executionType === 'poll' && (
                                                    <div className="sub-fields labelled">
                                                        <div className="sub-field">
                                                            <label htmlFor="poll-source">Where the job URL is</label>
                                                            <select
                                                                id="poll-source"
                                                                className="styled-input"
                                                                value={operationSource}
                                                                onChange={(e) => setOperationSource(e.target.value as 'header' | 'body')}
                                                            >
                                                                <option value="header">Job URL comes from a response header</option>
                                                                <option value="body">Job URL comes from the response JSON</option>
                                                            </select>
                                                        </div>
                                                        <div className="sub-field">
                                                            <label htmlFor="poll-selector">{operationSource === 'header' ? 'Header name' : 'JSON path'}</label>
                                                            <input id="poll-selector" className="styled-input" value={operationSelector} onChange={(e) => setOperationSelector(e.target.value)} placeholder="Header name or JSON path of the job URL" />
                                                        </div>
                                                        <div className="sub-field">
                                                            <label htmlFor="poll-status-path">Status field</label>
                                                            <input id="poll-status-path" className="styled-input" value={pollStatusPath} onChange={(e) => setPollStatusPath(e.target.value)} placeholder="Status field, e.g. status" />
                                                        </div>
                                                        <div className="sub-field">
                                                            <div className="response-path-label-row">
                                                                <label htmlFor="poll-success-values">Done when status is</label>
                                                                <span className="field-hint">comma separated</span>
                                                            </div>
                                                            <input id="poll-success-values" className="styled-input" value={pollSuccessValues} onChange={(e) => setPollSuccessValues(e.target.value)} placeholder="e.g. succeeded,completed" />
                                                        </div>
                                                        <div className="sub-field">
                                                            <div className="response-path-label-row">
                                                                <label htmlFor="poll-failure-values">Failed when status is</label>
                                                                <span className="field-hint">comma separated</span>
                                                            </div>
                                                            <input id="poll-failure-values" className="styled-input" value={pollFailureValues} onChange={(e) => setPollFailureValues(e.target.value)} placeholder="e.g. failed,cancelled" />
                                                        </div>
                                                        <div className="endpoint-row">
                                                            <div className="sub-field">
                                                                <label htmlFor="poll-interval">Check every (ms)</label>
                                                                <input id="poll-interval" type="number" className="styled-input" value={pollIntervalMs} min={250} max={30000} onChange={(e) => setPollIntervalMs(Number(e.target.value))} />
                                                            </div>
                                                            <div className="sub-field">
                                                                <label htmlFor="poll-attempts">Give up after (tries)</label>
                                                                <input id="poll-attempts" type="number" className="styled-input" value={pollMaxAttempts} min={1} max={240} onChange={(e) => setPollMaxAttempts(Number(e.target.value))} />
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    </details>

                                    <ModelActions
                                        isTesting={isTesting}
                                        isSaving={isLoading}
                                        canTest={Boolean(editUrl.trim())}
                                        canSave={Boolean(modelName.trim() && editUrl.trim())}
                                        saveLabel={editingModelId ? 'Update Model' : 'Save Model'}
                                        status={visibleTestResult}
                                        onTest={handleTestModel}
                                        onSave={handleSaveModel}
                                    />
                                </div>
                            )}
                            </div>}
                        </div>
                    )}
                </div>
                )}

            </div>
        </div>
    )
}
