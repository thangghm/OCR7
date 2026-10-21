/**
 * Applies the color theme. The page carries data-theme="light" or "dark" on <html>; the tokens in
 * index.css do the rest. "Auto" follows the operating system, also while the app is running.
 *
 * The preference is also kept in localStorage so public/theme-boot.js can set the theme before the
 * first paint, which avoids a flash of the wrong colors while the saved settings are being read.
 */
import type { ThemePreference } from '../shared/contracts'

export type ResolvedTheme = 'light' | 'dark'

/** The key public/theme-boot.js reads. */
export const THEME_STORAGE_KEY = 'ocr7.theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

export function resolveTheme(preference: ThemePreference, systemIsDark: boolean): ResolvedTheme {
    if (preference === 'auto') return systemIsDark ? 'dark' : 'light'
    return preference
}

let preference: ThemePreference = 'auto'
let watching = false

function paint(): void {
    const systemIsDark = window.matchMedia(DARK_QUERY).matches
    document.documentElement.setAttribute('data-theme', resolveTheme(preference, systemIsDark))
}

/** Switches the theme now. A later change of the system theme is followed while the preference is "auto". */
export function applyTheme(next: ThemePreference): void {
    preference = next
    paint()
    try {
        localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
        // Storage can be unavailable; the saved setting still applies at the next start.
    }
    if (!watching) {
        watching = true
        window.matchMedia(DARK_QUERY).addEventListener('change', paint)
    }
}
