import type { HistoryEntry } from './contracts.ts'

/** The history keeps only the most recent results, as text; images are never stored. */
export const DEFAULT_HISTORY_LIMIT = 10
/** The largest number of results the history setting allows. */
export const MAX_HISTORY_LIMIT = 50
/** Longer results are not stored (they stay available in the result box). */
export const MAX_HISTORY_TEXT_LENGTH = 200_000

const HISTORY_ID = /^hist_[A-Za-z0-9_-]{1,100}$/

export function isHistoryLimit(value: unknown): value is number {
    return Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_HISTORY_LIMIT
}

export function isHistoryId(value: unknown): value is string {
    return typeof value === 'string' && HISTORY_ID.test(value)
}

function isEntry(value: unknown): value is HistoryEntry {
    if (typeof value !== 'object' || value === null) return false
    const entry = value as Record<string, unknown>
    return isHistoryId(entry.id)
        && typeof entry.text === 'string'
        && entry.text.trim() !== ''
        && entry.text.length <= MAX_HISTORY_TEXT_LENGTH
        && typeof entry.createdAt === 'number'
        && Number.isFinite(entry.createdAt)
}

/** Keeps the valid entries of whatever was stored, newest first, at most `limit`. */
export function normalizeHistory(raw: unknown, limit = MAX_HISTORY_LIMIT): HistoryEntry[] {
    if (!Array.isArray(raw)) return []
    const seen = new Set<string>()
    const entries: HistoryEntry[] = []
    for (const item of raw) {
        if (!isEntry(item) || seen.has(item.id)) continue
        seen.add(item.id)
        entries.push({ id: item.id, text: item.text, createdAt: item.createdAt })
    }
    return entries.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit)
}

/**
 * Returns the history with `text` added at the top, or the same list when the text is blank, too
 * long, or identical to the newest entry (capturing the same thing twice is not a new result).
 */
export function addHistoryEntry(entries: HistoryEntry[], text: string, id: string, now: number, limit = MAX_HISTORY_LIMIT): HistoryEntry[] {
    if (!text.trim() || text.length > MAX_HISTORY_TEXT_LENGTH) return entries
    if (entries[0]?.text === text) return entries
    return [{ id, text, createdAt: now }, ...entries].slice(0, limit)
}
