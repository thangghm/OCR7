/**
 * HistoryPanel Component
 *
 * The recent results kept as plain text: copy one again, delete it, or clear them all.
 */

import { useCallback, useEffect, useState } from 'react'
import type { HistoryEntry } from '../../shared/contracts'
import './HistoryPanel.css'

interface HistoryPanelProps {
    /** Whether new results are being saved; saved ones stay listed so they can still be copied or removed. */
    enabled: boolean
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

export function HistoryPanel({ enabled }: HistoryPanelProps) {
    const [entries, setEntries] = useState<HistoryEntry[]>([])
    const [copiedId, setCopiedId] = useState<string | null>(null)
    const [confirmingClear, setConfirmingClear] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const load = useCallback(async () => {
        try {
            setEntries(await window.electron.history.list())
            setError(null)
        } catch {
            setError('The history could not be loaded')
        }
    }, [])

    // Reload when the dialog opens and whenever the setting changes.
    useEffect(() => {
        void load()
    }, [load, enabled])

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
        <div className="history-panel">
            <p className="history-note">
                Keeps the last 10 results as plain text on this computer. Images are never saved.
                {!enabled && entries.length > 0 && ' History is off, so new results are not added.'}
            </p>
            {error && <p className="history-error" role="alert">{error}</p>}
            {entries.length === 0 ? (
                <p className="history-empty">{enabled ? 'Nothing saved yet' : 'History is off'}</p>
            ) : (
                <>
                    <ul className="history-list">
                        {entries.map(entry => (
                            <li key={entry.id} className="history-item">
                                <span className="history-text">
                                    <span className="history-preview">{previewOf(entry.text)}</span>
                                    <span className="history-time">{formatTime(entry.createdAt)}</span>
                                </span>
                                <button
                                    type="button"
                                    className="history-action"
                                    onClick={() => void copy(entry)}
                                    aria-label={`Copy result from ${formatTime(entry.createdAt)}`}
                                >
                                    {copiedId === entry.id ? 'Copied' : 'Copy'}
                                </button>
                                <button
                                    type="button"
                                    className="history-action danger"
                                    onClick={() => void remove(entry)}
                                    aria-label={`Delete result from ${formatTime(entry.createdAt)}`}
                                >
                                    Delete
                                </button>
                            </li>
                        ))}
                    </ul>
                    <button
                        type="button"
                        className={`history-clear ${confirmingClear ? 'confirming' : ''}`}
                        onClick={() => void clear()}
                    >
                        {confirmingClear ? 'Click again to clear all' : 'Clear all'}
                    </button>
                </>
            )}
        </div>
    )
}
