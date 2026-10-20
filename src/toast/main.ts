/**
 * Toast Entry Point
 *
 * Shows the fixed notice described by the page's query parameters (see shared/toast.ts).
 */

import { parseToastParams, toastMessage, toastTone } from '../../shared/toast'

const payload = parseToastParams(new URLSearchParams(window.location.search))
const element = document.getElementById('toast')

if (payload && element) {
    element.textContent = toastMessage(payload)
    element.classList.add(toastTone(payload.kind))
}
