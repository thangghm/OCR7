/**
 * ResultArea Component
 * 
 * Displays the OCR result text with:
 * - Editable text area
 * - Copy button with "Copied!" feedback
 * - Scrollable when content is long
 */

import { useState } from 'react'
import './ResultArea.css'

interface ResultNotice {
    kind: 'error' | 'info'
    message: string
}

interface ResultAreaProps {
    text: string
    readOnly?: boolean
    view?: 'original' | 'translated'
    hasTranslation?: boolean
    notice?: ResultNotice | null
    onViewChange?: (view: 'original' | 'translated') => void
    onTextChange?: (text: string) => void
    onCopy?: () => void
}

export function ResultArea({
    text,
    readOnly = false,
    view = 'original',
    hasTranslation = false,
    notice = null,
    onViewChange,
    onTextChange,
    onCopy
}: ResultAreaProps) {
    const [copied, setCopied] = useState(false)

    const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        onTextChange?.(e.target.value)
    }

    const handleCopy = async () => {
        console.log('[ResultArea] handleCopy: Copying text to clipboard')
        try {
            await navigator.clipboard.writeText(text)
            console.log('[ResultArea] handleCopy: Text copied successfully')
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
            onCopy?.()
        } catch {
            console.warn('[ResultArea] handleCopy: Failed to copy')
        }
    }

    return (
        <div className="result-area">
            {hasTranslation && (
                <div className="result-view-toggle" role="tablist" aria-label="Result view">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={view === 'original'}
                        className={`result-view-tab ${view === 'original' ? 'active' : ''}`}
                        onClick={() => onViewChange?.('original')}
                    >
                        Original
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={view === 'translated'}
                        className={`result-view-tab ${view === 'translated' ? 'active' : ''}`}
                        onClick={() => onViewChange?.('translated')}
                    >
                        Translated
                    </button>
                </div>
            )}
            <textarea
                className="result-text"
                value={text}
                readOnly={readOnly}
                onChange={handleTextChange}
                placeholder="OCR result will appear here..."
                spellCheck={false}
            />
            {notice && (
                <div
                    className={`result-notice ${notice.kind}`}
                    role={notice.kind === 'error' ? 'alert' : 'status'}
                >
                    {notice.message}
                </div>
            )}
            {text && (
                <>
                    <button
                        className={`copy-btn ${copied ? 'copied' : ''}`}
                        onClick={handleCopy}
                        title="Copy to clipboard"
                    >
                        {copied ? (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <polyline points="20 6 9 17 4 12" />
                            </svg>
                        ) : (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                            </svg>
                        )}
                    </button>
                    {copied && <span className="copy-btn-tooltip">Copied!</span>}
                </>
            )}
        </div>
    )
}
