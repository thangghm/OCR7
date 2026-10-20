import type { HistoryEntry } from '../../shared/contracts.ts'
import { addHistoryEntry, normalizeHistory } from '../../shared/history.ts'

/** Where the entries live; the app passes an `electron-store` adapter, tests pass memory. */
export interface HistoryStorage {
    read(): unknown
    write(entries: HistoryEntry[]): void
}

/** The recent results kept as plain text, newest first. */
export class HistoryRepository {
    private readonly storage: HistoryStorage
    private readonly now: () => number
    private sequence = 0

    constructor(storage: HistoryStorage, now: () => number = Date.now) {
        this.storage = storage
        this.now = now
    }

    list(): HistoryEntry[] {
        return normalizeHistory(this.storage.read())
    }

    /** Returns whether the text was stored (blank, oversized and repeated results are not). */
    add(text: string): boolean {
        const current = this.list()
        const timestamp = this.now()
        const next = addHistoryEntry(current, text, `hist_${timestamp}_${++this.sequence}`, timestamp)
        if (next === current) return false
        this.storage.write(next)
        return true
    }

    delete(id: string): HistoryEntry[] {
        const next = this.list().filter(entry => entry.id !== id)
        this.storage.write(next)
        return next
    }

    clear(): void {
        this.storage.write([])
    }
}
