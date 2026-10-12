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
import type { APIModelInput, APIModelSummary } from '../../shared/contracts'
import './SettingsModal.css'

interface SettingsModalProps {
    isOpen: boolean
    onClose: () => void
    selectedModelId: string
    onModelsChange?: (change: { type: 'saved' | 'deleted'; modelId?: string }) => void
}

export function SettingsModal({
    isOpen,
    onClose,
    selectedModelId,
    onModelsChange
}: SettingsModalProps) {
    const [isAdding, setIsAdding] = useState(false)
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
        }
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
            } else {
                setParsedCurl(null)
                setParseError(result.error || 'Invalid cURL command')
            }
        }
    }

    function handleReset() {
        setIsAdding(false)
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
        setFeedback(null)
    }

    const handleSaveModel = async () => {
        if (!parsedCurl || !modelName.trim()) return

        setIsLoading(true)
        try {
            setFeedback(null)
            const placeholder = findImagePlaceholder(editBody)
            const modelData: APIModelInput = {
                name: modelName.trim(),
                url: editUrl,
                method: editMethod,
                headers: parsedCurl.headers,
                body: editBody || null,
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
                                : { action: 'remove' }
                } : null,
                contentType: parsedCurl.contentType,
                imagePlaceholder: placeholder.type,
                responsePath: editResponsePath.trim() || null
            }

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
            setEditResponsePath(model.responsePath || '')
            setEditAuthValue('')
            setRemoveStoredSecret(false)
            setHasStoredSecret(model.authorization?.hasSecret ?? false)
            setEditAuthType(model.authorization?.type ?? 'None')
            setEditAuthHeaderName(model.authorization?.headerName ?? 'Authorization')
            setEditAuthValueEncoding(model.authorization?.valueEncoding ?? 'raw')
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

    // Filter out Authorization header from display (shown separately)
    const displayHeaders = parsedCurl ?
        Object.entries(parsedCurl.headers).filter(([key]) =>
            !key.toLowerCase().includes('authorization')
        ) : []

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
                            {/* Model Name Input - Always visible */}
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
                                        <div className="auth-edit-row" style={{ marginBottom: displayHeaders.length > 0 ? '10px' : '0' }}>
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

                                        {/* Other Headers (read-only) */}
                                        {displayHeaders.length > 0 && (
                                            <div className="headers-list">
                                                {displayHeaders.map(([key, value]) => (
                                                    <div key={key} className="header-item">
                                                        <span className="header-key">{key}</span>
                                                        <span className="header-value">
                                                            {String(value).length > 40 ? String(value).substring(0, 40) + '...' : value}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>

                                    {/* Body - Editable */}
                                    <div className="parsed-field">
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
                                    </div>

                                    {/* Response Path - For parsing response */}
                                    <div className="parsed-field">
                                        <div className="response-path-label-row">
                                            <label>Response Path</label>
                                            <span className="field-hint">Optional: path to extract text</span>
                                        </div>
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
                                    </div>

                                    {/* Save Button */}
                                    <button
                                        className="save-model-btn"
                                        onClick={handleSaveModel}
                                        disabled={!modelName.trim() || !editUrl.trim() || isLoading}
                                    >
                                        {isLoading ? 'Saving...' : (editingModelId ? 'Update Model' : 'Save New Model')}
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
