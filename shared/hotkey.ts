/**
 * Global capture hotkey: parsing, rules and display.
 *
 * Accelerators use the syntax of Tauri's global shortcut plugin. `CommandOrControl` is Command on macOS and Control elsewhere, so
 * the default works on both. A physical Control key on macOS is stored as `Control`.
 */

export type HotkeyPlatform = NodeJS.Platform

export const DEFAULT_CAPTURE_HOTKEY = 'CommandOrControl+Alt+Shift+C'

interface Modifiers {
    /** Command on macOS, Control elsewhere (`CommandOrControl`). */
    primary: boolean
    /** Physical Control on macOS (`Control`). Always false elsewhere; there it is the primary key. */
    control: boolean
    alt: boolean
    shift: boolean
}

export interface ParsedHotkey extends Modifiers {
    key: string
}

export type HotkeyCheck =
    | { ok: true; accelerator: string }
    | { ok: false; reason: string }

const MODIFIER_ALIASES: Record<string, 'primary' | 'control' | 'alt' | 'shift'> = {
    commandorcontrol: 'primary',
    cmdorctrl: 'primary',
    command: 'primary',
    cmd: 'primary',
    control: 'control',
    ctrl: 'control',
    alt: 'alt',
    option: 'alt',
    shift: 'shift',
}

const KEY_PATTERN = /^(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/

/**
 * Combinations the operating system owns that the other rules would still allow. Windows has none left:
 * its system shortcuts use a single modifier or keys the hotkey cannot use (Delete, Tab, Esc, Space).
 */
const RESERVED: Record<string, readonly string[]> = {
    darwin: [
        'CommandOrControl+Shift+3',
        'CommandOrControl+Shift+4',
        'CommandOrControl+Shift+5',
        'CommandOrControl+Shift+6',
        'CommandOrControl+Shift+Q',
        'CommandOrControl+Control+Q',
        'CommandOrControl+Alt+D',
    ],
}

function resolve(parsed: ParsedHotkey, platform: HotkeyPlatform): ParsedHotkey {
    // Off macOS there is no separate Command key, so a physical Control is the same key as the primary one.
    if (platform !== 'darwin' && parsed.control) return { ...parsed, primary: true, control: false }
    return parsed
}

function stringify(parsed: ParsedHotkey): string {
    const parts: string[] = []
    if (parsed.primary) parts.push('CommandOrControl')
    if (parsed.control) parts.push('Control')
    if (parsed.alt) parts.push('Alt')
    if (parsed.shift) parts.push('Shift')
    parts.push(parsed.key)
    return parts.join('+')
}

/** Parses an accelerator string; null when the syntax is not supported. Does not apply platform rules. */
export function parseHotkey(value: unknown): ParsedHotkey | null {
    if (typeof value !== 'string' || value.length > 64) return null
    const tokens = value.split('+').map(token => token.trim())
    if (tokens.length < 2 || tokens.some(token => !token)) return null
    const key = tokens[tokens.length - 1].toUpperCase()
    if (!KEY_PATTERN.test(key)) return null
    const parsed: ParsedHotkey = { primary: false, control: false, alt: false, shift: false, key }
    for (const token of tokens.slice(0, -1)) {
        const modifier = MODIFIER_ALIASES[token.toLowerCase()]
        if (!modifier || parsed[modifier]) return null
        parsed[modifier] = true
    }
    return parsed
}

/** Structural check for stored values: well formed, or empty (hotkey disabled). */
export function isStoredHotkeyValue(value: unknown): value is string {
    return value === '' || parseHotkey(value) !== null
}

/** Applies the product rules for a hotkey on `platform` and returns its canonical form. */
export function checkHotkey(value: unknown, platform: HotkeyPlatform): HotkeyCheck {
    const parsed = parseHotkey(value)
    if (!parsed) return { ok: false, reason: 'Use modifier keys plus a letter, a digit or F1-F12' }
    const resolved = resolve(parsed, platform)
    const modifierCount = [resolved.primary, resolved.control, resolved.alt, resolved.shift].filter(Boolean).length
    if (modifierCount < 2) return { ok: false, reason: 'Use at least two modifier keys' }
    if (platform === 'darwin' && !resolved.primary && !resolved.control) {
        return { ok: false, reason: 'macOS needs Command or Control in a global shortcut' }
    }
    if (platform !== 'darwin' && !resolved.primary && !resolved.alt) {
        return { ok: false, reason: 'Use Ctrl or Alt together with the other modifiers' }
    }
    const accelerator = stringify(resolved)
    if ((RESERVED[platform] ?? []).includes(accelerator)) {
        return { ok: false, reason: 'This shortcut is reserved by the operating system' }
    }
    return { ok: true, accelerator }
}

export interface HotkeyKeyEvent {
    code: string
    ctrlKey: boolean
    metaKey: boolean
    altKey: boolean
    shiftKey: boolean
}

/**
 * Converts a key press into an accelerator. Returns null while only modifiers are held or when the
 * pressed key cannot be used. The result still has to pass {@link checkHotkey}.
 */
export function hotkeyFromKeyEvent(event: HotkeyKeyEvent, platform: HotkeyPlatform): string | null {
    const letter = /^Key([A-Z])$/.exec(event.code)
    const digit = /^Digit([0-9])$/.exec(event.code)
    const fn = /^(F(?:[1-9]|1[0-2]))$/.exec(event.code)
    const key = letter?.[1] ?? digit?.[1] ?? fn?.[1]
    if (!key) return null
    // The Windows key cannot be registered as a modifier here.
    if (platform !== 'darwin' && event.metaKey) return null
    const parsed: ParsedHotkey = platform === 'darwin'
        ? { primary: event.metaKey, control: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, key }
        : { primary: event.ctrlKey, control: false, alt: event.altKey, shift: event.shiftKey, key }
    return stringify(parsed)
}

/** Human readable form: "⌘⌥⇧C" on macOS, "Ctrl+Alt+Shift+C" elsewhere. */
export function formatHotkey(value: string, platform: HotkeyPlatform): string {
    if (!value) return 'Off'
    const parsed = parseHotkey(value)
    if (!parsed) return value
    const resolved = resolve(parsed, platform)
    if (platform === 'darwin') {
        return `${resolved.control ? '⌃' : ''}${resolved.alt ? '⌥' : ''}${resolved.shift ? '⇧' : ''}${resolved.primary ? '⌘' : ''}${resolved.key}`
    }
    const parts: string[] = []
    if (resolved.primary) parts.push('Ctrl')
    if (resolved.alt) parts.push('Alt')
    if (resolved.shift) parts.push('Shift')
    parts.push(resolved.key)
    return parts.join('+')
}
