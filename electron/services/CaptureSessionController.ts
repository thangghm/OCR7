import { randomUUID } from 'node:crypto'

export type CapturePhase = 'preparing' | 'selecting' | 'capturing'

interface PendingDelay {
    handle: ReturnType<typeof setTimeout>
    resolve: (active: boolean) => void
}

interface CaptureSession {
    id: string
    phase: CapturePhase
    preparationTimer: ReturnType<typeof setTimeout> | null
    delays: Set<PendingDelay>
}

type Schedule = (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>
type CancelSchedule = (handle: ReturnType<typeof setTimeout>) => void

export class CaptureSessionController {
    private active: CaptureSession | null = null
    private readonly makeId: () => string
    private readonly schedule: Schedule
    private readonly cancelSchedule: CancelSchedule

    constructor(
        makeId: () => string = () => `capture_${randomUUID()}`,
        schedule: Schedule = setTimeout,
        cancelSchedule: CancelSchedule = clearTimeout,
    ) {
        this.makeId = makeId
        this.schedule = schedule
        this.cancelSchedule = cancelSchedule
    }

    begin(onReady: (sessionId: string) => void, delayMs = 100): string {
        this.cancel()
        const session: CaptureSession = {
            id: this.makeId(),
            phase: 'preparing',
            preparationTimer: null,
            delays: new Set(),
        }
        session.preparationTimer = this.schedule(() => {
            if (this.active !== session) return
            session.preparationTimer = null
            session.phase = 'selecting'
            onReady(session.id)
        }, delayMs)
        this.active = session
        return session.id
    }

    claimSelection(sessionId: string): boolean {
        if (!this.active || this.active.id !== sessionId || this.active.phase !== 'selecting') return false
        this.active.phase = 'capturing'
        return true
    }

    delay(sessionId: string, delayMs: number): Promise<boolean> {
        const session = this.active
        if (!session || session.id !== sessionId || session.phase !== 'capturing') return Promise.resolve(false)
        return new Promise(resolve => {
            const pending: PendingDelay = {
                handle: this.schedule(() => {
                    session.delays.delete(pending)
                    resolve(this.active === session && session.phase === 'capturing')
                }, delayMs),
                resolve,
            }
            session.delays.add(pending)
        })
    }

    cancel(sessionId?: string): boolean {
        if (!this.active || (sessionId && this.active.id !== sessionId)) return false
        this.clear(this.active)
        this.active = null
        return true
    }

    complete(sessionId: string): boolean {
        if (!this.active || this.active.id !== sessionId || this.active.phase !== 'capturing') return false
        this.clear(this.active)
        this.active = null
        return true
    }

    isSelecting(sessionId: string): boolean {
        return this.active?.id === sessionId && this.active.phase === 'selecting'
    }

    get snapshot(): { id: string; phase: CapturePhase } | null {
        return this.active ? { id: this.active.id, phase: this.active.phase } : null
    }

    private clear(session: CaptureSession): void {
        if (session.preparationTimer) this.cancelSchedule(session.preparationTimer)
        for (const pending of session.delays) {
            this.cancelSchedule(pending.handle)
            pending.resolve(false)
        }
        session.delays.clear()
    }
}
