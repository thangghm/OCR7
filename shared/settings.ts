import type { AppSettings } from './contracts.ts'
import { DEFAULT_HISTORY_LIMIT, isHistoryLimit } from './history.ts'
import { DEFAULT_CAPTURE_HOTKEY, isStoredHotkeyValue } from './hotkey.ts'
import { DEFAULT_OCR_LANGUAGES, parseOcrLanguages } from './ocrLanguages.ts'
import { getTranslationLanguage } from './translation.ts'

export const DEFAULT_SETTINGS: AppSettings = {
    ocrQuality: 'fast',
    closeAfterCopy: false,
    startWithSystem: false,
    translateTargetLanguage: 'vi',
    translateEngine: 'mymemory',
    translateModelId: '',
    autoCleanup: false,
    theme: 'auto',
    historyEnabled: false,
    historyLimit: DEFAULT_HISTORY_LIMIT,
    ocrLanguages: [...DEFAULT_OCR_LANGUAGES],
    captureHotkey: DEFAULT_CAPTURE_HOTKEY,
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function bool(value: unknown, fallback: boolean): boolean {
    return typeof value === 'boolean' ? value : fallback
}

/**
 * Builds a complete, valid settings object from whatever is stored on disk. Missing keys (a store
 * written by an older version) and malformed values fall back to the defaults, valid values are kept.
 */
export function normalizeSettings(raw: unknown): AppSettings {
    const stored = isRecord(raw) ? raw : {}
    const defaults = DEFAULT_SETTINGS
    return {
        ocrQuality: stored.ocrQuality === 'fast' || stored.ocrQuality === 'best' ? stored.ocrQuality : defaults.ocrQuality,
        closeAfterCopy: bool(stored.closeAfterCopy, defaults.closeAfterCopy),
        startWithSystem: bool(stored.startWithSystem, defaults.startWithSystem),
        translateTargetLanguage:
            typeof stored.translateTargetLanguage === 'string' && getTranslationLanguage(stored.translateTargetLanguage)
                ? stored.translateTargetLanguage
                : defaults.translateTargetLanguage,
        translateEngine:
            stored.translateEngine === 'mymemory' || stored.translateEngine === 'model'
                ? stored.translateEngine
                : defaults.translateEngine,
        translateModelId:
            typeof stored.translateModelId === 'string' && /^(model_[A-Za-z0-9_-]{1,100})?$/.test(stored.translateModelId)
                ? stored.translateModelId
                : defaults.translateModelId,
        autoCleanup: bool(stored.autoCleanup, defaults.autoCleanup),
        theme: stored.theme === 'light' || stored.theme === 'dark' || stored.theme === 'auto' ? stored.theme : defaults.theme,
        historyEnabled: bool(stored.historyEnabled, defaults.historyEnabled),
        historyLimit: isHistoryLimit(stored.historyLimit) ? stored.historyLimit : defaults.historyLimit,
        ocrLanguages: parseOcrLanguages(stored.ocrLanguages) ?? [...defaults.ocrLanguages],
        captureHotkey: isStoredHotkeyValue(stored.captureHotkey) ? stored.captureHotkey : defaults.captureHotkey,
    }
}
