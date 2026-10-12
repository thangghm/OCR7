/** Tracks cancellable API requests by renderer owner and OCR job ID. */
export class APIRequestRegistry {
    private readonly controllers = new Map<string, AbortController>()

    start(ownerId: number, jobId: string): AbortController {
        const key = this.key(ownerId, jobId)
        this.controllers.get(key)?.abort()
        const controller = new AbortController()
        this.controllers.set(key, controller)
        return controller
    }

    cancel(ownerId: number, jobId: string): boolean {
        const key = this.key(ownerId, jobId)
        const controller = this.controllers.get(key)
        if (!controller) return false
        controller.abort()
        this.controllers.delete(key)
        return true
    }

    finish(ownerId: number, jobId: string, controller: AbortController): void {
        const key = this.key(ownerId, jobId)
        if (this.controllers.get(key) === controller) this.controllers.delete(key)
    }

    cancelOwner(ownerId: number): void {
        const prefix = `${ownerId}:`
        for (const [key, controller] of this.controllers) {
            if (!key.startsWith(prefix)) continue
            controller.abort()
            this.controllers.delete(key)
        }
    }

    get size(): number {
        return this.controllers.size
    }

    private key(ownerId: number, jobId: string): string {
        return `${ownerId}:${jobId}`
    }
}
