/**
 * Cleans text that OCR copied from hard-wrapped sources (PDFs, scans, books, screenshots):
 * lines of one paragraph are joined, words split by a hyphen at a line end are repaired, and stray
 * spaces are removed. It is conservative on purpose: lists, headings and sentence-per-line text keep
 * their line breaks, and applying it twice gives the same result as applying it once.
 */

const BULLET = /^(?:[-•●▪·*]|\d{1,3}[.)])\s/
const SENTENCE_END = /[.!?…:;。！？：；]["')\]”’]*$/
// Chinese and Japanese are written without spaces between words, so joined lines must not get one.
const UNSPACED_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u

function joinLines(first: string, second: string): string {
    // "inter-" + "national": the hyphen only marks the line break.
    if (/\p{Ll}-$/u.test(first) && /^\p{Ll}/u.test(second)) return first.slice(0, -1) + second
    const last = [...first].pop() ?? ''
    const next = [...second][0] ?? ''
    if (UNSPACED_SCRIPT.test(last) && UNSPACED_SCRIPT.test(next)) return first + second
    return `${first} ${second}`
}

function cleanParagraph(lines: string[]): string {
    const result: string[] = []
    for (const line of lines) {
        const previous = result[result.length - 1]
        if (previous !== undefined && !SENTENCE_END.test(previous) && !BULLET.test(line)) {
            result[result.length - 1] = joinLines(previous, line)
        } else {
            result.push(line)
        }
    }
    return result.join('\n')
}

export function cleanupText(text: string): string {
    const lines = text
        .replace(/\r\n?/g, '\n')
        .split('\n')
        // \s covers tabs, no-break spaces and the wide spaces some scripts use.
        .map(line => line.replace(/\s+/g, ' ').trim())

    // Blank lines separate paragraphs; everything else belongs to the paragraph above it.
    const paragraphs: string[][] = [[]]
    for (const line of lines) {
        if (line === '') {
            if (paragraphs[paragraphs.length - 1].length > 0) paragraphs.push([])
        } else {
            paragraphs[paragraphs.length - 1].push(line)
        }
    }

    return paragraphs
        .filter(lines => lines.length > 0)
        .map(cleanParagraph)
        .join('\n\n')
        // No space before a comma, a period or a closing bracket, and none after an opening one.
        .replace(/ +([,.)\]])/g, '$1')
        .replace(/([([]) +/g, '$1')
}
