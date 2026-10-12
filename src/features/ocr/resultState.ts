export type TextCase = 'none' | 'sentence' | 'upper' | 'lower'

export interface OCRTextState {
    rawText: string
    editedText: string
    errorMessage: string | null
}

export const EMPTY_OCR_TEXT_STATE: OCRTextState = {
    rawText: '',
    editedText: '',
    errorMessage: null,
}

export function beginOCRResult(): OCRTextState {
    return { ...EMPTY_OCR_TEXT_STATE }
}

export function completeOCRResult(text: string): OCRTextState {
    return { rawText: text, editedText: text, errorMessage: null }
}

export function failOCRResult(message: string): OCRTextState {
    return { rawText: '', editedText: '', errorMessage: message }
}

export function editOCRResult(state: OCRTextState, text: string): OCRTextState {
    return { ...state, editedText: text, errorMessage: null }
}

export function formatOCRText(text: string, textCase: TextCase): string {
    switch (textCase) {
        case 'upper':
            return text.toUpperCase()
        case 'lower':
            return text.toLowerCase()
        case 'sentence':
            return text ? text.charAt(0).toUpperCase() + text.slice(1).toLowerCase() : ''
        case 'none':
            return text
    }
}

export function displayOCRResult(state: OCRTextState, textCase: TextCase): string {
    if (state.errorMessage) return `Error: ${state.errorMessage}`
    return formatOCRText(state.editedText, textCase)
}
