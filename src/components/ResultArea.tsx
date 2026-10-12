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

interface ResultAreaProps {
    text: string
    onTextChange?: (text: string) => void
    onCopy?: () => void
}

export function ResultArea({
    text,
    onTextChange,
    onCopy
}: ResultAreaProps) {
    console.log('[ResultArea] Rendering with text length:', text.length)

    const [copied, setCopied] = useState(false)

    const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
        console.log('[ResultArea] handleTextChange: New text length:', e.target.value.length)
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
        } catch (err) {
            console.error('[ResultArea] handleCopy: Failed to copy:', err)
        }
    }

    return (
        <div className="result-area">
            <textarea
                className="result-text"
                value={text}
                onChange={handleTextChange}
                placeholder="OCR result will appear here..."
                spellCheck={false}
            />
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
