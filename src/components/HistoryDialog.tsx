/**
 * HistoryDialog Component
 *
 * The recent results kept as plain text, opened from the clock button in the header:
 * click one to show it in the result box, copy it again, delete it, or clear them all.
 */

import { useCallback, useEffect, useState } from 'react'
import type { HistoryEntry } from '../../shared/contracts'
import './HistoryDialog.css'

interface HistoryDialogProps {
    isOpen: boolean
    onClose: () => void
    /** Shows a saved result in the result box. */
    onUse: (text: string) => void
    onOpenSettings: () => void
}

function previewOf(text: string): string {
    return text.replace(/\s+/g, ' ').trim()
}

function formatTime(createdAt: number): string {
    const date = new Date(createdAt)
    const sameDay = date.toDateString() === new Date().toDateString()
    return sameDay
        ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : date.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function HistoryDialog({ isOpen, onClose, onUse, onOpenSettings }: HistoryDialogProps) {
    const [entries, setEntries] = useState<HistoryEntry[]>([])
    const [enabled, setEnabled] = useState(false)
    const [loaded, setLoaded] = useState(false)
    const [copiedId, setCopiedId] = useState<string | null>(null)
    const [confirmingClear, setConfirmingClear] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const load = useCallback(async () => {
        try {
            const [list, settings] = await Promise.all([
                window.electron.history.list(),
                window.electron.settings.get(),
            ])
            setEntries(list)
            setEnabled(settings.historyEnabled)
            setError(null)
        } catch {
            setError('The history could not be loaded')
        } finally {
            setLoaded(true)
        }
    }, [])

    // Reload every time the dialog opens, so results saved in the meantime appear.
    useEffect(() => {
        if (!isOpen) return
        setLoaded(false)
        setConfirmingClear(false)
        void load()
    }, [isOpen, load])

    useEffect(() => {
        if (!isOpen) return
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose()
        }
        window.addEventListener('keydown', onKeyDown)
        return () => window.removeEventListener('keydown', onKeyDown)
    }, [isOpen, onClose])

    useEffect(() => {
        if (!confirmingClear) return
        const timer = setTimeout(() => setConfirmingClear(false), 4000)
        return () => clearTimeout(timer)
    }, [confirmingClear])

    useEffect(() => {
        if (!copiedId) return
        const timer = setTimeout(() => setCopiedId(null), 1200)
        return () => clearTimeout(timer)
    }, [copiedId])

    if (!isOpen) return null

    const copy = async (entry: HistoryEntry) => {
        try {
            await navigator.clipboard.writeText(entry.text)
            setCopiedId(entry.id)
            setError(null)
        } catch {
            setError('The text could not be copied')
        }
    }

    const remove = async (entry: HistoryEntry) => {
        try {
            setEntries(await window.electron.history.delete(entry.id))
            setError(null)
        } catch {
            setError('The entry could not be deleted')
        }
    }

    const clear = async () => {
        if (!confirmingClear) {
            setConfirmingClear(true)
            return
        }
        setConfirmingClear(false)
        try {
            await window.electron.history.clear()
            setEntries([])
            setError(null)
        } catch {
            setError('The history could not be cleared')
        }
    }

    return (
        <div className="history-overlay" role="dialog" aria-label="History">
            <div className="history-titlebar">
                <span className="label">
                    History{entries.length > 0 ? ` (${entries.length})` : ''}
                </span>
                <span className="history-titlebar-actions">
                    {entries.length > 0 && (
                        <button
                            type="button"
                            className={`history-clear ${confirmingClear ? 'confirming' : ''}`}
                            onClick={() => void clear()}
                        >
                            {confirmingClear ? 'Click again to clear all' : 'Clear all'}
                        </button>
                    )}
                    <button type="button" className="history-close" onClick={onClose} aria-label="Close history">
                        <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                            <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" />
                        </svg>
                    </button>
                </span>
            </div>

            {error && <p className="history-error" role="alert">{error}</p>}

            {loaded && entries.length === 0 && (
                <div className="history-empty">
                    {enabled ? (
                        <p>No saved results yet. Each new result is kept here.</p>
                    ) : (
                        <>
                            <p>History is off, so results are not saved.</p>
                            <button type="button" className="history-link" onClick={onOpenSettings}>
                                Turn it on in Settings
                            </button>
                        </>
                    )}
                </div>
            )}

            {entries.length > 0 && (
                <ul className="history-list">
                    {entries.map(entry => (
                        <li key={entry.id} className="history-item">
                            <button
                                type="button"
                                className="history-text"
                                onClick={() => onUse(entry.text)}
                                title="Show in the result box"
                            >
                                <span className="history-preview">{previewOf(entry.text)}</span>
                                <span className="history-time">{formatTime(entry.createdAt)}</span>
                            </button>
                            <button
                                type="button"
                                className={`history-action ${copiedId === entry.id ? 'copied' : ''}`}
                                onClick={() => void copy(entry)}
                                title={copiedId === entry.id ? 'Copied' : 'Copy'}
                                aria-label={`Copy result from ${formatTime(entry.createdAt)}`}
                            >
                                {copiedId === entry.id ? (
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                        <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                ) : (
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                                    </svg>
                                )}
                            </button>
                            <button
                                type="button"
                                className="history-action danger"
                                onClick={() => void remove(entry)}
                                title="Delete"
                                aria-label={`Delete result from ${formatTime(entry.createdAt)}`}
                            >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                    <polyline points="3 6 5 6 21 6" />
                                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                                    <path d="M10 11v6M14 11v6" />
                                    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
                                </svg>
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    )
}
