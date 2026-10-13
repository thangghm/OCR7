import type { AppError } from './contracts.ts'

export type OCRTextExtraction =
    | { ok: true; text: string }
    | { ok: false; error: AppError }

interface PathResult {
    found: boolean
    value?: unknown
}

function readPath(data: unknown, parts: string[]): PathResult {
    if (!parts.length) return { found: true, value: data }
    if (data === null || data === undefined) return { found: false }
    const [part, ...remaining] = parts

    if (part === '*') {
        if (!Array.isArray(data)) return { found: false }
        const values = data
            .map(item => readPath(item, remaining))
            .filter(item => item.found)
            .map(item => item.value)
        return values.length ? { found: true, value: values } : { found: false }
    }

    if (/^\d+$/.test(part)) {
        if (!Array.isArray(data) || Number(part) >= data.length) return { found: false }
        return readPath(data[Number(part)], remaining)
    }

    if (typeof data !== 'object' || Array.isArray(data) || !(part in data)) return { found: false }
    return readPath((data as Record<string, unknown>)[part], remaining)
}

export function readResponsePath(data: unknown, path: string): PathResult {
    return readPath(data, path.split('.'))
}

function stringifyExtracted(value: unknown): string {
    if (Array.isArray(value)) {
        return value.map(stringifyExtracted).filter(Boolean).join('\n\n')
    }
    if (typeof value === 'string') return value
    if (value === null || value === undefined) return ''
    if (typeof value === 'number' || typeof value === 'boolean') return String(value)
    return JSON.stringify(value, null, 2)
}

function automaticText(data: unknown): string {
    if (typeof data === 'string') return data
    if (Array.isArray(data)) {
        return data.map(item => {
            if (typeof item === 'string') return item
            if (!item || typeof item !== 'object' || Array.isArray(item)) return ''
            const object = item as Record<string, unknown>
            const value = [object.text, object.content, object.markdown]
                .find(candidate => typeof candidate === 'string')
            return typeof value === 'string' ? value : ''
        }).filter(Boolean).join('\n')
    }
    if (!data || typeof data !== 'object') return ''

    const object = data as Record<string, unknown>
    if (Array.isArray(object.pages)) {
        const text = object.pages.map(page => {
            if (!page || typeof page !== 'object' || Array.isArray(page)) return ''
            const item = page as Record<string, unknown>
            const value = [item.markdown, item.text, item.content]
                .find(candidate => typeof candidate === 'string')
            return typeof value === 'string' ? value : ''
        }).filter(Boolean).join('\n\n---\n\n')
        if (text) return text
    }
    if (Array.isArray(object.choices)) {
        const first = object.choices[0]
        if (first && typeof first === 'object' && !Array.isArray(first)) {
            const choice = first as Record<string, unknown>
            if (typeof choice.text === 'string') return choice.text
            if (choice.message && typeof choice.message === 'object' && !Array.isArray(choice.message)) {
                const content = (choice.message as Record<string, unknown>).content
                if (typeof content === 'string') return content
            }
        }
    }
    if (Array.isArray(object.candidates)) {
        const candidate = object.candidates[0]
        if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
            const content = (candidate as Record<string, unknown>).content
            if (content && typeof content === 'object' && !Array.isArray(content)) {
                const parts = (content as Record<string, unknown>).parts
                if (Array.isArray(parts)) {
                    const text = parts.map(part => {
                        if (!part || typeof part !== 'object' || Array.isArray(part)) return ''
                        const value = (part as Record<string, unknown>).text
                        return typeof value === 'string' ? value : ''
                    }).filter(Boolean).join('\n')
                    if (text) return text
                }
            }
        }
    }
    if (Array.isArray(object.content)) {
        const text = object.content.map(item => {
            if (!item || typeof item !== 'object' || Array.isArray(item)) return ''
            const value = (item as Record<string, unknown>).text
            return typeof value === 'string' ? value : ''
        }).filter(Boolean).join('\n')
        if (text) return text
    }
    for (const field of ['text', 'content', 'result', 'output', 'extracted_text', 'ocr_text', 'markdown']) {
        if (typeof object[field] === 'string' && object[field].trim()) return object[field] as string
    }
    for (const field of ['data', 'response']) {
        if (field in object) {
            const nested = automaticText(object[field])
            if (nested) return nested
        }
    }
    return ''
}

export function extractOCRText(data: unknown, responsePath: string | null): OCRTextExtraction {
    if (responsePath) {
        const path = readResponsePath(data, responsePath)
        const text = path.found ? stringifyExtracted(path.value).trim() : ''
        if (!path.found || !text) {
            return {
                ok: false,
                error: { code: 'RESPONSE_INVALID', message: 'Configured response path was not found or was empty' },
            }
        }
        return { ok: true, text }
    }

    const text = automaticText(data).trim()
    if (!text) {
        return {
            ok: false,
            error: { code: 'RESPONSE_INVALID', message: 'API response did not contain recognizable OCR text' },
        }
    }
    return { ok: true, text }
}
