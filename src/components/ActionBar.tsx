/**
 * ActionBar Component
 * 
 * Displays the bottom action bar with:
 * - Text format buttons (Aa, AA, aa)
 * - Upload Image button (icon: arrow up)
 * - Capture Region button (icon: crop, primary blue)
 * 
 * Note: Stop button and progress state are now handled by ProgressBar component
 */

import './ActionBar.css'

type TextCase = 'none' | 'sentence' | 'upper' | 'lower'

interface ActionBarProps {
    isProcessing?: boolean
    activeCase?: TextCase
    onCaseChange?: (textCase: TextCase) => void
    onUploadClick?: () => void
    onCaptureClick?: () => void
    translationStatus?: 'idle' | 'translating' | 'done' | 'error'
    canTranslate?: boolean
    onTranslateClick?: () => void
}

export function ActionBar({
    isProcessing = false,
    activeCase = 'sentence',
    onCaseChange,
    onUploadClick,
    onCaptureClick,
    translationStatus = 'idle',
    canTranslate = false,
    onTranslateClick,
}: ActionBarProps) {
    const isTranslating = translationStatus === 'translating'
    console.log('[ActionBar] Rendering with isProcessing:', isProcessing, 'activeCase:', activeCase)

    const handleCaseClick = (textCase: TextCase) => {
        console.log('[ActionBar] handleCaseClick:', textCase)
        onCaseChange?.(textCase)
    }

    const handleUpload = () => {
        console.log('[ActionBar] handleUpload: Clicked')
        onUploadClick?.()
    }

    const handleCapture = () => {
        console.log('[ActionBar] handleCapture: Clicked')
        onCaptureClick?.()
    }

    return (
        <div className="action-bar">
            <div className="format-buttons">
                <button
                    className={`format-btn ${activeCase === 'none' ? 'active' : ''}`}
                    onClick={() => handleCaseClick('none')}
                    title="No formatting (original)"
                    disabled={isProcessing}
                >
                    —
                </button>
                <button
                    className={`format-btn ${activeCase === 'sentence' ? 'active' : ''}`}
                    onClick={() => handleCaseClick('sentence')}
                    title="Sentence case"
                    disabled={isProcessing}
                >
                    Aa
                </button>
                <button
                    className={`format-btn ${activeCase === 'upper' ? 'active' : ''}`}
                    onClick={() => handleCaseClick('upper')}
                    title="UPPERCASE"
                    disabled={isProcessing}
                >
                    AA
                </button>
                <button
                    className={`format-btn ${activeCase === 'lower' ? 'active' : ''}`}
                    onClick={() => handleCaseClick('lower')}
                    title="lowercase"
                    disabled={isProcessing}
                >
                    aa
                </button>
            </div>

            <div className="action-buttons">
                <button
                    type="button"
                    className={`translate-btn ${isTranslating ? 'busy' : ''} ${translationStatus === 'error' ? 'error' : ''}`}
                    onClick={() => onTranslateClick?.()}
                    disabled={isProcessing || (!canTranslate && !isTranslating)}
                    title={isTranslating ? 'Stop translating' : 'Translate result'}
                    aria-label={isTranslating ? 'Stop translating' : 'Translate result'}
                >
                    {isTranslating ? 'Stop' : 'Translate'}
                </button>
                <button
                    className="action-btn upload-btn"
                    onClick={handleUpload}
                    title="Upload Image"
                    disabled={isProcessing}
                >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="17,8 12,3 7,8" />
                        <line x1="12" y1="3" x2="12" y2="15" />
                    </svg>
                </button>
                <button
                    className="action-btn capture-btn"
                    onClick={handleCapture}
                    title="Capture Region"
                    disabled={isProcessing}
                >
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M6.13 1L6 16a2 2 0 0 0 2 2h15" />
                        <path d="M1 6.13L16 6a2 2 0 0 1 2 2v15" />
                    </svg>
                </button>
            </div>
        </div>
    )
}
