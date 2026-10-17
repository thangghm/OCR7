/** Image files accepted by the upload dialog and by drag-and-drop onto the main window. */

export const SUPPORTED_IMAGE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/jpg', 'image/bmp', 'image/webp']
export const SUPPORTED_IMAGE_ACCEPT = SUPPORTED_IMAGE_TYPES.join(',')
export const UNSUPPORTED_IMAGE_MESSAGE = 'Unsupported file type. Please use PNG, JPG, BMP, or WEBP.'

export function isSupportedImageType(type: string): boolean {
    return SUPPORTED_IMAGE_TYPES.includes(type)
}

/** True for drags that carry files, so text dragged inside the editor keeps its default behavior. */
export function hasDraggedFiles(types: Iterable<string> | null | undefined): boolean {
    return Boolean(types) && Array.from(types as Iterable<string>).includes('Files')
}

/** First supported image among dropped files; null when none of them can be recognized. */
export function pickDroppedImage<T extends { type: string }>(files: ArrayLike<T>): T | null {
    return Array.from(files).find(file => isSupportedImageType(file.type)) ?? null
}
