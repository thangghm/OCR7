/**
 * ControlBar Component
 * 
 * Displays the control bar with:
 * - Language picker (up to three OCR languages, English by default)
 * - OCR Model dropdown (includes saved API models)
 */

import { useState, useEffect } from 'react'
import type { APIModelSummary } from '../../shared/contracts'
import { builtInOcrName } from '../features/models/modelSelection'
import { LanguagePicker } from './LanguagePicker'
import './ControlBar.css'

interface ControlBarProps {
    languages: string[]
    model: string
    modelsVersion?: number  // Increment to reload models
    isApiModel?: boolean
    onLanguageChange?: (languages: string[]) => void
    onModelChange?: (model: string) => void
}

export function ControlBar({
    languages,
    model,
    modelsVersion = 0,
    isApiModel = false,
    onLanguageChange,
    onModelChange
}: ControlBarProps) {
    const [apiModels, setApiModels] = useState<APIModelSummary[]>([])

    // Load API models on mount and when modelsVersion changes
    useEffect(() => {
        const loadModels = async () => {
            try {
                const models = await window.electron.models.list()
                setApiModels(models)
                console.log('[ControlBar] Loaded API models:', models.length)
            } catch {
                console.warn('[ControlBar] Failed to load models')
            }
        }
        loadModels()
    }, [modelsVersion])

    const handleModelChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const newModel = e.target.value
        console.log('[ControlBar] handleModelChange:', newModel)
        onModelChange?.(newModel)
    }

    return (
        <div className="control-bar">
            <div className={`control-item ${isApiModel ? 'disabled' : ''}`}>
                <LanguagePicker
                    languages={languages}
                    onChange={onLanguageChange}
                    disabled={isApiModel}
                    disabledLabel="Auto (API)"
                    disabledTitle="Language is controlled by the API model"
                />
            </div>

            <div className="control-item">
                <select
                    className="control-select"
                    value={model}
                    onChange={handleModelChange}
                >
                    {/* Built-in OCR */}
                    <option value="tesseract">{`Default (${builtInOcrName()})`}</option>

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
