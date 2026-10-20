export const DEFAULT_MODEL_ID = 'tesseract'

/** The built-in engine: the operating system's OCR when the platform offers one, Tesseract otherwise. */
export function builtInOcrName(): string {
    return window.electron?.ocr ? 'Apple Vision' : 'Tesseract'
}

export function selectedModelAfterDeletion(selectedModelId: string, deletedModelId: string): string {
    return selectedModelId === deletedModelId ? DEFAULT_MODEL_ID : selectedModelId
}
