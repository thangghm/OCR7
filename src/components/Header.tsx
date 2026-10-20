/**
 * Header Component
 * 
 * Displays the application header with:
 * - Logo (OCR7 pixel art)
 * - Version badge (BETA)
 * - Window control buttons (Settings, Expand, Minimize, Maximize, Close)
 */

import { useEffect, useState } from 'react'
import logo from '../assets/logo-wide.svg'
import './Header.css'

// The logo is a 19x4 grid of pixel-art cells. Each cell is sized to a whole number of device
// pixels (about 3.6 CSS px) so the letters never get uneven cells on any display scale.
const LOGO_COLS = 19
const LOGO_ROWS = 4
const LOGO_CELL_CSS_PX = 3.6

function useLogoCellSize(): number {
    const [dpr, setDpr] = useState(() => window.devicePixelRatio || 1)

    useEffect(() => {
        // Re-evaluate when the window moves to a display with a different scale.
        const query = window.matchMedia(`(resolution: ${dpr}dppx)`)
        const onChange = () => setDpr(window.devicePixelRatio || 1)
        query.addEventListener('change', onChange)
        return () => query.removeEventListener('change', onChange)
    }, [dpr])

    const devicePixelsPerCell = Math.max(1, Math.floor(LOGO_CELL_CSS_PX * dpr))
    return devicePixelsPerCell / dpr
}

interface HeaderProps {
    onSettingsClick?: () => void
    isSettingsOpen?: boolean
    onHistoryClick?: () => void
    isHistoryOpen?: boolean
}

// macOS shows its native traffic-light buttons at the left edge of the header instead.
const usesNativeWindowControls = window.electron?.platform === 'darwin'

export function Header({ onSettingsClick, isSettingsOpen, onHistoryClick, isHistoryOpen }: HeaderProps) {
    const logoCell = useLogoCellSize()
    console.log('[Header] Rendering Header component')

    const handleMinimize = () => {
        console.log('[Header] handleMinimize: Clicked')
        window.electron?.minimize()
    }

    const handleExpand = () => {
        console.log('[Header] handleExpand: Clicked')
        window.electron?.expand()
    }

    const handleClose = () => {
        console.log('[Header] handleClose: Clicked')
        window.electron?.close()
    }

    return (
        <header className={`header ${usesNativeWindowControls ? 'header-native-controls' : ''}`} data-tauri-drag-region>
            <div className="header-left">
                <img
                    src={logo}
                    alt="OCR7"
                    className="header-logo"
                    style={{ width: LOGO_COLS * logoCell, height: LOGO_ROWS * logoCell }}
                />
                <span className="header-version" title={`OCR7 version ${__APP_VERSION__}`}>V{__APP_VERSION__}</span>
            </div>

            <div className="header-right">
                {/* History Button */}
                <button
                    className={`header-btn ${isHistoryOpen ? 'active' : ''}`}
                    onClick={onHistoryClick}
                    title="History"
                    aria-label="History"
                    aria-pressed={isHistoryOpen}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <polyline points="1 4 1 10 7 10" />
                        <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                    </svg>
                </button>

                {/* Expand Button */}
                <button
                    className="header-btn"
                    onClick={handleExpand}
                    title="Expand"
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
                    </svg>
                </button>

                {/* Settings Button */}
                <button
                    className={`header-btn settings-btn ${isSettingsOpen ? 'active' : ''}`}
                    onClick={onSettingsClick}
                    title="Settings"
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="12" cy="12" r="3" />
                        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                    </svg>
                </button>

                {!usesNativeWindowControls && (
                    <>
                        <div className="header-divider" />

                        {/* Window Controls */}
                        <button className="header-btn window-control" onClick={handleMinimize} title="Minimize">
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                                <rect x="2" y="5.5" width="8" height="1" />
                            </svg>
                        </button>
                        <button className="header-btn window-control close-btn" onClick={handleClose} title="Close">
                            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
                                <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" />
                            </svg>
                        </button>
                    </>
                )}
            </div>
        </header>
    )
}
