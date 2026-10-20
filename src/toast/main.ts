/**
 * Toast Entry Point
 *
 * Shows the fixed notice described by the page's query parameters (see shared/toast.ts).
 */

import { parseToastParams, toastMessage, toastTone } from '../../shared/toast'

// The logo is a 19x4 grid of pixel-art cells; each cell gets a whole number of device pixels (about 3 CSS px).
const LOGO_COLS = 19
const LOGO_ROWS = 4
const LOGO_CELL_CSS_PX = 3

const payload = parseToastParams(new URLSearchParams(window.location.search))
const toast = document.getElementById('toast')
const message = document.getElementById('message')
const logo = document.getElementById('logo')

if (payload && toast && message) {
    message.textContent = toastMessage(payload)
    toast.classList.add(toastTone(payload.kind))
}

if (logo) {
    const dpr = window.devicePixelRatio || 1
    const cell = Math.max(1, Math.floor(LOGO_CELL_CSS_PX * dpr)) / dpr
    logo.style.width = `${LOGO_COLS * cell}px`
    logo.style.height = `${LOGO_ROWS * cell}px`
}
