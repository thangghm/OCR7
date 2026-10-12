import type { OCRJobEngine, OCRJobId, OCRJobState } from '../../shared/contracts.ts'

export type { OCRJobEngine, OCRJobState } from '../../shared/contracts.ts'

export interface OCRJob {
    id: OCRJobId
    engine: OCRJobEngine
}

export interface StartedOCRJob {
    job: OCRJob
    replaced: OCRJob | null
}

/** Owns OCR job identity so late progress/results cannot update a newer job. */
export class OCRJobController {
    private sequence = 0
    private activeJob: OCRJob | null = null
    private state: OCRJobState = 'idle'

    begin(engine: OCRJobEngine): StartedOCRJob {
        const replaced = this.isWorking() ? this.activeJob : null
        const job = { id: `ocr_${Date.now()}_${++this.sequence}`, engine }
        this.activeJob = job
        this.state = 'initializing'
        return { job, replaced }
    }

    markRunning(jobId: string): boolean {
        if (!this.isCurrent(jobId)) return false
        this.state = 'running'
        return true
    }

    complete(jobId: string): boolean {
        if (!this.isCurrent(jobId)) return false
        this.state = 'success'
        return true
    }

    fail(jobId: string): boolean {
        if (!this.isCurrent(jobId)) return false
        this.state = 'error'
        return true
    }

    cancelActive(): OCRJob | null {
        if (!this.isWorking() || !this.activeJob) return null
        const cancelled = this.activeJob
        this.activeJob = null
        this.state = 'cancelling'
        return cancelled
    }

    settleCancellation(): void {
        if (!this.activeJob && this.state === 'cancelling') this.state = 'idle'
    }

    isCurrent(jobId: string): boolean {
        return this.activeJob?.id === jobId
    }

    getState(): OCRJobState {
        return this.state
    }

    private isWorking(): boolean {
        return this.state === 'initializing' || this.state === 'running'
    }
}
