/**
 * Overlay Entry Point
 * 
 * React entry point for the capture overlay window.
 */

import React from 'react'
import ReactDOM from 'react-dom/client'
import { CaptureOverlay } from './CaptureOverlay'
import './CaptureOverlay.css'

console.log('[Overlay] Initializing capture overlay')

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <CaptureOverlay />
    </React.StrictMode>
)
