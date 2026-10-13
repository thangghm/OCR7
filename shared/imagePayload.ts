import type { ImagePlaceholder } from './contracts.ts'

export interface ParsedImageData {
    dataUrl: string
    mimeType: string
    base64: string
}

export function parseImageDataUrl(imageData: string): ParsedImageData {
    const match = imageData.match(/^data:(image\/[A-Za-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i)
    if (!match) throw new Error('Image data must be a base64 image data URL')
    const mimeType = match[1].toLowerCase()
    const base64 = match[2].replace(/[\r\n]/g, '')
    return {
        dataUrl: `data:${mimeType};base64,${base64}`,
        mimeType,
        base64,
    }
}

export function detectImagePlaceholder(body: string | null): ImagePlaceholder {
    if (!body) return null
    if (/\{\{base64\}\}/i.test(body)) return 'base64'
    if (/\{\{(?:file|img)\}\}/i.test(body)) return 'file'
    return null
}

export function replaceImagePlaceholders(body: string, image: ParsedImageData): string {
    return body
        .replace(/\{\{base64\}\}/gi, image.base64)
        .replace(/\{\{mime\}\}/gi, image.mimeType)
        .replace(/\{\{(?:file|img)\}\}/gi, image.dataUrl)
}
