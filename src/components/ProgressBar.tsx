/**
 * ProgressBar Component
 * 
 * Displays the OCR processing progress bar between ControlBar and ResultArea.
 * Shows status text with animated progress spanning full width.
 */

import './ProgressBar.css'

interface ProgressBarProps {
    progress: number
    isVisible: boolean
    onStop?: () => void
    statusText?: string
}

export function ProgressBar({ progress, isVisible, onStop, statusText = 'ANALYZING...' }: ProgressBarProps) {
    console.log('[ProgressBar] Rendering with progress:', progress, 'visible:', isVisible)

    if (!isVisible) return null

    const handleStop = () => {
        console.log('[ProgressBar] handleStop: Clicked')
        onStop?.()
    }

    return (
        <div className="progress-container">
            <span className="progress-label">{statusText.toUpperCase() || 'ANALYZING...'}</span>
            <div className="progress-bar-wrapper">
                <div
                    className="progress-fill"
                    style={{ width: `${progress}%` }}
                />
            </div>
            <button className="progress-stop-btn" onClick={handleStop} title="Stop">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                    <rect x="2" y="2" width="20" height="20" rx="2" />
                </svg>
            </button>
        </div>
    )
}

