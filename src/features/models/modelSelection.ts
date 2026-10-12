export const DEFAULT_MODEL_ID = 'tesseract'

export function selectedModelAfterDeletion(selectedModelId: string, deletedModelId: string): string {
    return selectedModelId === deletedModelId ? DEFAULT_MODEL_ID : selectedModelId
}
