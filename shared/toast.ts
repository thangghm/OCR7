/**
 * The small corner notice shown while OCR7 runs hidden in the tray. It only carries a fixed kind and a
 * number, never recognized text, so nothing the user captured can appear on screen or in logs.
 */
export type ToastKind = 'copied' | 'empty' | 'ocr-failed' | 'capture-failed' | 'permission'
export type ToastTone = 'success' | 'warning' | 'error'

export interface ToastPayload {
    kind: ToastKind
    /** Number of copied characters; only used by `copied`. */
    count?: number
}

const TOAST_KINDS: readonly ToastKind[] = ['copied', 'empty', 'ocr-failed', 'capture-failed', 'permission']
const MAX_COUNT = 100_000_000

export function toastTone(kind: ToastKind): ToastTone {
    if (kind === 'copied') return 'success'
    if (kind === 'empty') return 'warning'
    return 'error'
}

export function toastMessage(payload: ToastPayload): string {
    switch (payload.kind) {
        case 'copied': {
            const count = payload.count ?? 0
            return `Copied · ${count.toLocaleString('en-US')} ${count === 1 ? 'character' : 'characters'}`
        }
        case 'empty':
            return 'No text found'
        case 'ocr-failed':
            return 'Text recognition failed'
        case 'capture-failed':
            return 'Screen capture failed'
        case 'permission':
            return 'Allow Screen Recording for OCR7'
    }
}

export function toastQuery(payload: ToastPayload): Record<string, string> {
    const query: Record<string, string> = { kind: payload.kind }
    if (payload.kind === 'copied' && payload.count !== undefined) query.count = String(payload.count)
    return query
}

/** Reads a toast from page query parameters; null for anything outside the fixed set. */
export function parseToastParams(params: { get(name: string): string | null }): ToastPayload | null {
    const kind = params.get('kind')
    if (!kind || !TOAST_KINDS.includes(kind as ToastKind)) return null
    if (kind !== 'copied') return { kind: kind as ToastKind }
    const raw = params.get('count') ?? '0'
    const count = /^\d{1,9}$/.test(raw) ? Math.min(Number(raw), MAX_COUNT) : 0
    return { kind: 'copied', count }
}
