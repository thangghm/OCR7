import { formatOCRText } from './resultState.ts'
import type { TextCase } from './resultState.ts'

/** Pure state for translating the current OCR text. Results are bound to the text they translated. */

export type TranslationStatus = 'idle' | 'translating' | 'done' | 'error'

export interface TranslationState {
    status: TranslationStatus
    /** The exact text that was sent; a result is only kept while the editor still holds it. */
    sourceText: string
    translatedText: string
    errorMessage: string | null
}

export const IDLE_TRANSLATION: TranslationState = {
    status: 'idle',
    sourceText: '',
    translatedText: '',
    errorMessage: null,
}

export function beginTranslation(sourceText: string): TranslationState {
    return { status: 'translating', sourceText, translatedText: '', errorMessage: null }
}

/** Keeps a finished translation only if it still belongs to `currentText`. */
export function completeTranslation(
    state: TranslationState,
    currentText: string,
    translatedText: string,
): TranslationState {
    if (state.status !== 'translating' || state.sourceText !== currentText) return IDLE_TRANSLATION
    return { ...state, status: 'done', translatedText, errorMessage: null }
}

export function failTranslation(
    state: TranslationState,
    currentText: string,
    message: string,
): TranslationState {
    if (state.status !== 'translating' || state.sourceText !== currentText) return IDLE_TRANSLATION
    return { ...state, status: 'error', translatedText: '', errorMessage: message }
}

/** True when the shown translation no longer matches the text it was made from. */
export function isTranslationStale(state: TranslationState, currentText: string): boolean {
    return state.status !== 'idle' && state.sourceText !== currentText
}

/** Translated text as shown on screen; the same case formatting as the original applies. */
export function displayTranslation(state: TranslationState, textCase: TextCase): string {
    return formatOCRText(state.translatedText, textCase)
}
