import type { CaptureSelection } from './contracts.ts'

export interface Size {
    width: number
    height: number
}

export interface PixelRect extends Size {
    x: number
    y: number
}

function positiveFinite(value: number): boolean {
    return Number.isFinite(value) && value > 0
}

export function mapDipSelectionToThumbnail(
    selection: Pick<CaptureSelection, 'x' | 'y' | 'width' | 'height'>,
    displaySize: Size,
    thumbnailSize: Size,
): PixelRect {
    if (!positiveFinite(displaySize.width) || !positiveFinite(displaySize.height)) {
        throw new Error('Display bounds are invalid')
    }
    if (!positiveFinite(thumbnailSize.width) || !positiveFinite(thumbnailSize.height)) {
        throw new Error('Captured screen image is empty')
    }
    if (!Number.isFinite(selection.x) || !Number.isFinite(selection.y)
        || !positiveFinite(selection.width) || !positiveFinite(selection.height)
        || selection.x < 0 || selection.y < 0
        || selection.x + selection.width > displaySize.width
        || selection.y + selection.height > displaySize.height) {
        throw new Error('Capture region is outside the selected display')
    }

    const scaleX = thumbnailSize.width / displaySize.width
    const scaleY = thumbnailSize.height / displaySize.height
    const x = Math.floor(selection.x * scaleX)
    const y = Math.floor(selection.y * scaleY)
    const right = Math.min(thumbnailSize.width, Math.ceil((selection.x + selection.width) * scaleX))
    const bottom = Math.min(thumbnailSize.height, Math.ceil((selection.y + selection.height) * scaleY))
    const width = right - x
    const height = bottom - y
    if (width <= 0 || height <= 0) throw new Error('Capture region is empty')
    return { x, y, width, height }
}

export function findCaptureSourceByDisplayId<T extends { display_id: string }>(
    sources: readonly T[],
    displayId: string,
): T | null {
    return sources.find(source => source.display_id === displayId) ?? null
}
