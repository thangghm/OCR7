/** OCR languages offered in the picker. `code` is the key understood by the OCR service. */
export interface OcrLanguage {
    code: string
    label: string
    /** Two-letter tag shown in the closed picker, e.g. "Vi-En-Kr". */
    abbr: string
}

export const OCR_LANGUAGES: readonly OcrLanguage[] = [
    { code: 'eng', label: 'English', abbr: 'En' },
    { code: 'vie', label: 'Vietnamese', abbr: 'Vi' },
    { code: 'chi', label: 'Chinese', abbr: 'Cn' },
    { code: 'jpn', label: 'Japanese', abbr: 'Jp' },
    { code: 'kor', label: 'Korean', abbr: 'Kr' },
    { code: 'rus', label: 'Russian', abbr: 'Ru' },
    { code: 'deu', label: 'German', abbr: 'De' },
    { code: 'fra', label: 'French', abbr: 'Fr' },
    { code: 'spa', label: 'Spanish', abbr: 'Es' },
]

export const MAX_OCR_LANGUAGES = 3
export const DEFAULT_OCR_LANGUAGES: readonly string[] = ['eng']

export function findOcrLanguage(code: string): OcrLanguage | null {
    return OCR_LANGUAGES.find(language => language.code === code) ?? null
}

/** Returns a copy of `value` when it is 1..3 unique, known language codes; otherwise null. */
export function parseOcrLanguages(value: unknown): string[] | null {
    if (!Array.isArray(value) || value.length < 1 || value.length > MAX_OCR_LANGUAGES) return null
    const codes: string[] = []
    for (const code of value) {
        if (typeof code !== 'string' || !findOcrLanguage(code) || codes.includes(code)) return null
        codes.push(code)
    }
    return codes
}

/** "Vi-En-Kr" for the selected codes, in selection order. */
export function formatOcrLanguageTag(codes: readonly string[]): string {
    return codes.map(code => findOcrLanguage(code)?.abbr ?? code).join('-')
}
