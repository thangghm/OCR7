// Checks the color contrast of the design tokens in both themes (WCAG 2.x).
//   node scripts/contrast.mjs        prints every pair and exits 1 when one falls short
// Text needs 4.5:1; icons, outlines and other parts of the interface need 3:1.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const TOKENS_FILE = new URL('../src/index.css', import.meta.url)

/** Reads the custom properties of :root (every block of it) and of :root[data-theme='dark']. */
export function readThemes(css = readFileSync(TOKENS_FILE, 'utf8')) {
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '')
    const light = {}
    const dark = {}
    for (const [, selector, body] of stripped.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const target = /data-theme=['"]dark['"]/.test(selector) ? dark : /^\s*:root\s*$/.test(selector) ? light : null
        if (!target) continue
        for (const [, name, value] of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) target[name] = value.trim()
    }
    return { light, dark: { ...light, ...dark }, darkOverrides: dark }
}

function resolve(value, tokens, seen = new Set()) {
    const match = value.match(/^var\((--[a-z0-9-]+)\)$/)
    if (!match) return value
    if (seen.has(match[1])) throw new Error(`Token cycle at ${match[1]}`)
    seen.add(match[1])
    if (!(match[1] in tokens)) throw new Error(`Unknown token ${match[1]}`)
    return resolve(tokens[match[1]], tokens, seen)
}

/** [r, g, b, a] with r, g, b in 0-255. */
export function parseColor(text) {
    const hex = text.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
    if (hex) {
        const h = hex[1].length === 3 ? [...hex[1]].map(c => c + c).join('') : hex[1]
        return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(1)
    }
    const rgb = text.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/)
    if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])]
    throw new Error(`Not a color: ${text}`)
}

function over(top, bottom) {
    const alpha = top[3]
    return [0, 1, 2].map(i => top[i] * alpha + bottom[i] * (1 - alpha)).concat(1)
}

function luminance([r, g, b]) {
    const channel = value => {
        const v = value / 255
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

export function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (hi + 0.05) / (lo + 0.05)
}

/** [foreground, background, minimum ratio, what it is]. A background may be a list: the first is painted over the second. */
export const PAIRS = [
    // Text on the surfaces it appears on
    ['--color-text', '--color-bg', 4.5, 'body text on the window'],
    ['--color-text', '--color-surface', 4.5, 'text on a surface'],
    ['--color-text', '--color-surface-sunken', 4.5, 'text in a field'],
    ['--color-text', '--color-surface-hover', 4.5, 'text on a hovered row'],
    ['--color-text', ['--color-surface-selected', '--color-surface'], 4.5, 'text on a selected row'],
    ['--color-text-muted', '--color-bg', 4.5, 'secondary text on the window'],
    ['--color-text-muted', '--color-surface', 4.5, 'secondary text on a surface'],
    ['--color-text-muted', '--color-surface-sunken', 4.5, 'secondary text in a field'],
    ['--color-header-fg', '--color-header-bg', 4.5, 'title bar text'],
    ['--color-header-muted', '--color-header-bg', 4.5, 'title bar secondary text'],
    // Text on fills
    ['--color-on-primary', '--color-primary-strong', 4.5, 'button label on blue'],
    ['--color-on-primary', '--color-primary-hover', 4.5, 'button label on hovered blue'],
    ['--color-on-solid', '--color-solid', 4.5, 'label on a dark fill'],
    ['--color-code-text', '--color-code-bg', 4.5, 'code'],
    // Accents on a surface
    ['--color-primary-text', '--color-surface', 4.5, 'blue text on a surface'],
    ['--color-primary-text', '--color-bg', 4.5, 'blue text on the window'],
    ['--color-primary-soft-text', ['--color-primary-soft', '--color-surface'], 4.5, 'blue label'],
    ['--color-danger-text', '--color-surface', 4.5, 'error text on a surface'],
    ['--color-danger-text', '--color-bg', 4.5, 'error text on the window'],
    ['--color-danger-text', ['--color-danger-soft', '--color-surface'], 4.5, 'error label'],
    ['--color-success-text', '--color-surface', 4.5, 'success text on a surface'],
    ['--color-success-text', ['--color-success-soft', '--color-surface'], 4.5, 'success label'],
    ['--color-warning-text', '--color-surface', 4.5, 'warning text on a surface'],
    ['--color-warning-text', ['--color-warning-soft', '--color-surface'], 4.5, 'warning label'],
    ['--color-violet-text', ['--color-violet-soft', '--color-surface'], 4.5, 'category label'],
    // Parts of the interface (icons, rings, switch)
    ['--color-primary', '--color-surface', 3, 'blue icon on a surface'],
    ['--color-on-primary', '--color-primary', 3, 'icon on the capture button'],
    ['--color-danger', '--color-surface', 3, 'stop icon on a surface'],
    ['--color-focus-ring', '--color-surface', 3, 'focus ring on a surface'],
    ['--color-focus-ring', '--color-bg', 3, 'focus ring on the window'],
    ['--color-primary', '--color-surface', 3, 'progress bar on its track'],
    ['--color-toggle-knob', '--color-toggle-off', 3, 'switch knob on its off track'],
    ['--color-on-solid', '--color-solid', 3, 'switch knob on its on track'],
]

function paint(spec, tokens, backdrop) {
    if (Array.isArray(spec)) {
        const [top, bottom] = spec
        return over(parseColor(resolve(tokens[top], tokens)), paint(bottom, tokens, backdrop))
    }
    const color = parseColor(resolve(tokens[spec], tokens))
    return color[3] < 1 ? over(color, backdrop) : color
}

/** Every pair in both themes, with its ratio and whether it passes. */
export function evaluate(themes = readThemes()) {
    const results = []
    for (const [theme, tokens] of [['light', themes.light], ['dark', themes.dark]]) {
        const window = parseColor(resolve(tokens['--color-bg'], tokens))
        for (const [foreground, background, minimum, label] of PAIRS) {
            const back = paint(background, tokens, window)
            const front = paint(foreground, tokens, back)
            const ratio = contrast(front, back)
            results.push({ theme, label, foreground: [foreground].flat()[0], background: [background].flat()[0], minimum, ratio, ok: ratio >= minimum })
        }
    }
    return results
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const results = evaluate()
    for (const r of results) {
        console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.theme.padEnd(5)} ${r.ratio.toFixed(2).padStart(5)} (min ${r.minimum})  ${r.label}`)
    }
    const failed = results.filter(r => !r.ok)
    console.log(`\n${results.length - failed.length}/${results.length} pairs pass`)
    process.exit(failed.length ? 1 : 0)
}
