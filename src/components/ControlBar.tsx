/**
 * ControlBar Component
 * 
 * Displays the control bar with:
 * - Language dropdown (Auto Detect Language by default)
 * - OCR Model dropdown (includes saved API models)
 */

import { useState, useEffect } from 'react'
import './ControlBar.css'

interface APIModelData {
    id: string
    name: string
    url: string
    method: string
}

interface ControlBarProps {
    language: string
    model: string
    modelsVersion?: number  // Increment to reload models
    isApiModel?: boolean
    onLanguageChange?: (language: string) => void
    onModelChange?: (model: string) => void
}

const LANGUAGES = [
    { value: 'auto', label: 'Auto Detect Language' },
    { value: 'eng', label: 'English' },
    { value: 'vie', label: 'Vietnamese' },
    { value: 'chi', label: 'Chinese' },
    { value: 'jpn', label: 'Japanese' },
    { value: 'kor', label: 'Korean' },
    { value: 'rus', label: 'Russian' },
    { value: 'deu', label: 'German' },
    { value: 'fra', label: 'French' },
    { value: 'spa', label: 'Spanish' },
]

export function ControlBar({
    language,
    model,
    modelsVersion = 0,
    isApiModel = false,
    onLanguageChange,
    onModelChange
}: ControlBarProps) {
    const [apiModels, setApiModels] = useState<APIModelData[]>([])

    // Load API models on mount and when modelsVersion changes
    useEffect(() => {
        const loadModels = async () => {
            try {
                const models = await window.electron.models.list()
                setApiModels(models as APIModelData[])
                console.log('[ControlBar] Loaded API models:', models.length)
            } catch (error) {
                console.error('[ControlBar] Failed to load models:', error)
            }
        }
        loadModels()
    }, [modelsVersion])

    console.log('[ControlBar] Rendering with language:', language, 'model:', model)

    const handleLanguageChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const newLanguage = e.target.value
        console.log('[ControlBar] handleLanguageChange:', newLanguage)
        onLanguageChange?.(newLanguage)
    }

    const handleModelChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const newModel = e.target.value
        console.log('[ControlBar] handleModelChange:', newModel)
        onModelChange?.(newModel)
    }

    return (
        <div className="control-bar">
            <div className={`control-item ${isApiModel ? 'disabled' : ''}`}>
                <select
                    className="control-select"
                    value={language}
                    onChange={handleLanguageChange}
                    disabled={isApiModel}
                    title={isApiModel ? 'Language is controlled by the API model' : 'Select OCR language'}
                >
                    {LANGUAGES.map(lang => (
                        <option key={lang.value} value={lang.value}>
                            {isApiModel ? 'Auto (API)' : lang.label}
                        </option>
                    ))}
                </select>
            </div>

            <div className="control-item">
                <select
                    className="control-select"
                    value={model}
                    onChange={handleModelChange}
                >
                    {/* Built-in Tesseract */}
                    <option value="tesseract">Default (Tesseract)</option>

                    {/* API Models */}
                    {apiModels.length > 0 && (
                        <optgroup label="API Models">
                            {apiModels.map(m => (
                                <option key={m.id} value={m.id}>
                                    {m.name}
                                </option>
                            ))}
                        </optgroup>
                    )}
                </select>
            </div>
        </div>
    )
}
