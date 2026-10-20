import type { HistoryEntry } from '../../shared/contracts.ts'
import { addHistoryEntry, DEFAULT_HISTORY_LIMIT, normalizeHistory } from '../../shared/history.ts'

/** Where the entries live; the app passes an `electron-store` adapter, tests pass memory. */
export interface HistoryStorage {
    read(): unknown
    write(entries: HistoryEntry[]): void
}

/** The recent results kept as plain text, newest first. */
export class HistoryRepository {
    private readonly storage: HistoryStorage
    private readonly now: () => number
    private readonly limit: () => number
    private sequence = 0

    /** `limit` is read on every call, so a changed history setting applies right away. */
    constructor(storage: HistoryStorage, now: () => number = Date.now, limit: () => number = () => DEFAULT_HISTORY_LIMIT) {
        this.storage = storage
        this.now = now
        this.limit = limit
    }

    list(): HistoryEntry[] {
        return normalizeHistory(this.storage.read(), this.limit())
    }

    /** Returns whether the text was stored (blank, oversized and repeated results are not). */
    add(text: string): boolean {
        const current = this.list()
        const timestamp = this.now()
        const next = addHistoryEntry(current, text, `hist_${timestamp}_${++this.sequence}`, timestamp, this.limit())
        if (next === current) return false
        this.storage.write(next)
        return true
    }

    delete(id: string): HistoryEntry[] {
        const next = this.list().filter(entry => entry.id !== id)
        this.storage.write(next)
        return next
    }

    /** Drops the stored entries beyond the limit, so lowering it and raising it again does not bring them back. */
    trim(): void {
        const raw = this.storage.read()
        const kept = this.list()
        if (!Array.isArray(raw) || raw.length > kept.length) this.storage.write(kept)
    }

    clear(): void {
        this.storage.write([])
    }
}
