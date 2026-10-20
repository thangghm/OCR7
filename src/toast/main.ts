/**
 * Toast Entry Point
 *
 * Shows the fixed notice described by the page's query parameters (see shared/toast.ts). The main process
 * reuses this page for later updates by calling window.__setToast with a sanitized payload.
 */

import { isToastPending, sanitizeToast, parseToastParams, toastMessage, toastTone } from '../../shared/toast'
import type { ToastPayload } from '../../shared/toast'

// The logo is a 19x4 grid of pixel-art cells; each cell gets a whole number of device pixels (about 2 CSS px).
const LOGO_COLS = 19
const LOGO_ROWS = 4
const LOGO_CELL_CSS_PX = 2

const TONES = ['info', 'success', 'warning', 'error']

const toast = document.getElementById('toast')
const message = document.getElementById('message')
const logo = document.getElementById('logo')
const fill = document.getElementById('fill')

function render(payload: ToastPayload): void {
    if (!toast || !message) return
    message.textContent = toastMessage(payload)
    toast.classList.remove(...TONES)
    toast.classList.add(toastTone(payload.kind))
    toast.classList.toggle('selecting', payload.kind === 'selecting')
    if (fill && payload.kind === 'working') fill.style.width = `${payload.percent ?? 0}%`
    // Restart the fade-out timeline whenever a finished notice replaces a pending one.
    toast.classList.remove('final')
    if (!isToastPending(payload.kind)) {
        void toast.offsetWidth
        toast.classList.add('final')
    }
}

const initial = parseToastParams(new URLSearchParams(window.location.search))
if (initial) render(initial)

;(window as unknown as { __setToast: (value: unknown) => void }).__setToast = value => {
    const payload = sanitizeToast(value)
    if (payload) render(payload)
}

if (logo) {
    const dpr = window.devicePixelRatio || 1
    const cell = Math.max(1, Math.floor(LOGO_CELL_CSS_PX * dpr)) / dpr
    logo.style.width = `${LOGO_COLS * cell}px`
    logo.style.height = `${LOGO_ROWS * cell}px`
}
