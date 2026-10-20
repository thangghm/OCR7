import type { AppErrorCode, HotkeyStatus } from '../../shared/contracts.ts'
import { checkHotkey } from '../../shared/hotkey.ts'
import { ContractValidationError } from '../../shared/validation.ts'

/** The slice of Electron's `globalShortcut` the manager needs; tests pass a fake. */
export interface ShortcutRegistry {
    register(accelerator: string, callback: () => void): boolean
    unregister(accelerator: string): void
    unregisterAll(): void
}

export class HotkeyError extends Error {
    readonly code: AppErrorCode

    constructor(code: AppErrorCode, message: string) {
        super(message)
        this.name = 'HotkeyError'
        this.code = code
    }
}

interface HotkeyManagerOptions {
    shortcuts: ShortcutRegistry
    platform: NodeJS.Platform
    onTrigger: () => void
    /** A suspended hotkey that is never resumed (for example a closed Settings dialog) comes back after this. */
    suspendTimeoutMs?: number
}

const DEFAULT_SUSPEND_TIMEOUT_MS = 30_000

/**
 * Owns the single global capture hotkey. `desired` is the accelerator the user chose ('' = off);
 * `active` says whether the operating system currently delivers it to this app.
 */
export class HotkeyManager {
    private desired = ''
    private active = false
    private suspended = false
    private suspendTimer: ReturnType<typeof setTimeout> | null = null

    private readonly options: HotkeyManagerOptions

    constructor(options: HotkeyManagerOptions) {
        this.options = options
    }

    getStatus(): HotkeyStatus {
        return { accelerator: this.desired, registered: this.active }
    }

    /** Registers the saved hotkey at startup. It stays the desired value even when another app owns it. */
    init(accelerator: string): HotkeyStatus {
        this.desired = accelerator
        const checked = accelerator ? checkHotkey(accelerator, this.options.platform) : null
        this.active = checked?.ok ? this.tryRegister(checked.accelerator) : false
        return this.getStatus()
    }

    /**
     * Replaces the hotkey. The previous one is restored when the new one cannot be registered, so a
     * rejected change never leaves the app without its working shortcut.
     */
    set(accelerator: string): HotkeyStatus {
        const next = accelerator === '' ? { ok: true as const, accelerator: '' } : checkHotkey(accelerator, this.options.platform)
        if (!next.ok) throw new ContractValidationError(next.reason)

        this.clearSuspension()
        const previous = this.desired
        if (this.active && previous) this.options.shortcuts.unregister(previous)
        this.active = false

        if (!next.accelerator) {
            this.desired = ''
            return this.getStatus()
        }
        if (this.tryRegister(next.accelerator)) {
            this.desired = next.accelerator
            this.active = true
            return this.getStatus()
        }
        if (previous) this.active = this.tryRegister(previous)
        throw new HotkeyError('HOTKEY_IN_USE', 'Another application is already using this shortcut')
    }

    /** Pauses delivery while the user records a new combination, so pressing the old one does not trigger it. */
    setSuspended(suspended: boolean): void {
        if (suspended) {
            if (this.suspended) {
                this.armSuspendTimer()
                return
            }
            this.suspended = true
            if (this.active && this.desired) this.options.shortcuts.unregister(this.desired)
            this.active = false
            this.armSuspendTimer()
            return
        }
        if (!this.suspended) return
        this.clearSuspension()
        if (this.desired) this.active = this.tryRegister(this.desired)
    }

    dispose(): void {
        this.clearSuspension()
        this.options.shortcuts.unregisterAll()
        this.active = false
    }

    private armSuspendTimer(): void {
        if (this.suspendTimer) clearTimeout(this.suspendTimer)
        this.suspendTimer = setTimeout(
            () => this.setSuspended(false),
            this.options.suspendTimeoutMs ?? DEFAULT_SUSPEND_TIMEOUT_MS,
        )
    }

    private clearSuspension(): void {
        this.suspended = false
        if (this.suspendTimer) clearTimeout(this.suspendTimer)
        this.suspendTimer = null
    }

    private tryRegister(accelerator: string): boolean {
        try {
            return this.options.shortcuts.register(accelerator, this.options.onTrigger)
        } catch {
            return false
        }
    }
}
