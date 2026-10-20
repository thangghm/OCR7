/**
 * HotkeyField Component
 *
 * Settings row for the global capture shortcut. Click the button, press the new combination, and
 * the main process only keeps it when the operating system accepts it (no other app owns it).
 */

import { useCallback, useEffect, useState } from 'react'
import type { HotkeyStatus } from '../../shared/contracts'
import { DEFAULT_CAPTURE_HOTKEY, checkHotkey, formatHotkey, hotkeyFromKeyEvent } from '../../shared/hotkey'
import './HotkeyField.css'

const platform = window.electron?.platform ?? 'win32'

export function HotkeyField() {
    const [status, setStatus] = useState<HotkeyStatus | null>(null)
    const [recording, setRecording] = useState(false)
    const [message, setMessage] = useState<string | null>(null)

    useEffect(() => {
        let cancelled = false
        window.electron?.hotkey?.getStatus()
            .then(next => { if (!cancelled) setStatus(next) })
            .catch(() => { if (!cancelled) setMessage('The shortcut status could not be loaded') })
        return () => { cancelled = true }
    }, [])

    const apply = useCallback(async (accelerator: string) => {
        try {
            setStatus(await window.electron.hotkey.set(accelerator))
            setMessage(null)
            return true
        } catch (error) {
            setMessage(error instanceof Error ? error.message : 'The shortcut could not be changed')
            return false
        }
    }, [])

    const stopRecording = useCallback(() => {
        setRecording(false)
        window.electron?.hotkey?.setSuspended(false)
    }, [])

    useEffect(() => {
        if (!recording) return
        const onKeyDown = (event: KeyboardEvent) => {
            event.preventDefault()
            event.stopPropagation()
            if (event.repeat) return
            if (event.key === 'Escape') {
                setMessage(null)
                stopRecording()
                return
            }
            const accelerator = hotkeyFromKeyEvent(event, platform)
            if (!accelerator) return // modifiers only so far, or a key that cannot be used
            const check = checkHotkey(accelerator, platform)
            if (!check.ok) {
                setMessage(check.reason)
                return
            }
            stopRecording()
            void apply(check.accelerator)
        }
        window.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('blur', stopRecording)
        return () => {
            window.removeEventListener('keydown', onKeyDown, true)
            window.removeEventListener('blur', stopRecording)
            // Leaving while recording (closing Settings) must not leave the shortcut paused.
            window.electron?.hotkey?.setSuspended(false)
        }
    }, [recording, apply, stopRecording])

    const startRecording = () => {
        setMessage(null)
        window.electron?.hotkey?.setSuspended(true)
        setRecording(true)
    }

    const accelerator = status?.accelerator ?? ''
    const inactive = status !== null && accelerator !== '' && !status.registered && !recording
    const label = recording ? 'Press the new shortcut…' : status ? formatHotkey(accelerator, platform) : '…'

    return (
        <div className="settings-row hotkey-row">
            <span className="settings-row-text">
                <span className="label">Capture shortcut</span>
                <span className="settings-row-hint">Select a region from anywhere, even when OCR7 is in the tray</span>
                {inactive && (
                    <span className="hotkey-message warning" role="alert">
                        Not active: another application may be using it. Pick a different shortcut.
                    </span>
                )}
                {message && <span className="hotkey-message error" role="alert">{message}</span>}
            </span>
            <span className="hotkey-controls">
                <button
                    type="button"
                    className={`hotkey-button ${recording ? 'recording' : ''}`}
                    onClick={recording ? stopRecording : startRecording}
                    disabled={status === null}
                    aria-label={`Capture shortcut: ${label}. Activate to record a new one`}
                >
                    {label}
                </button>
                <button
                    type="button"
                    className="hotkey-link"
                    onClick={() => void apply(DEFAULT_CAPTURE_HOTKEY)}
                    disabled={status === null || accelerator === DEFAULT_CAPTURE_HOTKEY}
                >
                    Reset
                </button>
                <button
                    type="button"
                    className="hotkey-link"
                    onClick={() => void apply('')}
                    disabled={status === null || accelerator === ''}
                >
                    Off
                </button>
            </span>
        </div>
    )
}
