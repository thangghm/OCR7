/**
 * The small corner notice shown while OCR7 runs hidden in the tray. It only carries a fixed kind and a
 * number, never recognized text, so nothing the user captured can appear on screen or in logs.
 */
export type ToastKind =
    | 'selecting'
    | 'working'
    | 'copied'
    | 'empty'
    | 'ocr-failed'
    | 'capture-failed'
    | 'permission'
export type ToastTone = 'info' | 'success' | 'warning' | 'error'

export interface ToastPayload {
    kind: ToastKind
    /** Number of copied characters; only used by `copied`. */
    count?: number
    /** Recognition progress, 0-100; only used by `working`. */
    percent?: number
}

const TOAST_KINDS: readonly ToastKind[] = [
    'selecting', 'working', 'copied', 'empty', 'ocr-failed', 'capture-failed', 'permission',
]
const MAX_COUNT = 100_000_000

/** Kinds that stay on screen until the next update instead of fading out by themselves. */
export function isToastPending(kind: ToastKind): boolean {
    return kind === 'selecting' || kind === 'working'
}

export function clampPercent(value: unknown): number {
    const number = typeof value === 'number' && Number.isFinite(value) ? value : 0
    return Math.max(0, Math.min(100, Math.round(number)))
}

export function toastTone(kind: ToastKind): ToastTone {
    if (isToastPending(kind)) return 'info'
    if (kind === 'copied') return 'success'
    if (kind === 'empty') return 'warning'
    return 'error'
}

export function toastMessage(payload: ToastPayload): string {
    switch (payload.kind) {
        case 'selecting':
            return 'Select an area · Esc to cancel'
        case 'working':
            return `Reading text · ${clampPercent(payload.percent)}%`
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

/** Reduces anything to a payload the toast page may render; null for anything outside the fixed set. */
export function sanitizeToast(value: unknown): ToastPayload | null {
    if (!value || typeof value !== 'object') return null
    const { kind, count, percent } = value as Record<string, unknown>
    if (typeof kind !== 'string' || !TOAST_KINDS.includes(kind as ToastKind)) return null
    if (kind === 'copied') {
        const safe = typeof count === 'number' && Number.isInteger(count) && count >= 0 ? Math.min(count, MAX_COUNT) : 0
        return { kind: 'copied', count: safe }
    }
    if (kind === 'working') return { kind: 'working', percent: clampPercent(percent) }
    return { kind: kind as ToastKind }
}

export function toastQuery(payload: ToastPayload): Record<string, string> {
    const query: Record<string, string> = { kind: payload.kind }
    if (payload.kind === 'copied' && payload.count !== undefined) query.count = String(payload.count)
    if (payload.kind === 'working' && payload.percent !== undefined) query.percent = String(clampPercent(payload.percent))
    return query
}

/** Reads a toast from page query parameters; null for anything outside the fixed set. */
export function parseToastParams(params: { get(name: string): string | null }): ToastPayload | null {
    const kind = params.get('kind')
    if (!kind || !TOAST_KINDS.includes(kind as ToastKind)) return null
    if (kind === 'copied') {
        const raw = params.get('count') ?? '0'
        const count = /^\d{1,9}$/.test(raw) ? Math.min(Number(raw), MAX_COUNT) : 0
        return { kind: 'copied', count }
    }
    if (kind === 'working') {
        const raw = params.get('percent') ?? '0'
        return { kind: 'working', percent: /^\d{1,3}$/.test(raw) ? clampPercent(Number(raw)) : 0 }
    }
    return { kind: kind as ToastKind }
}
