import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { evaluate, readThemes } from '../scripts/contrast.mjs'

const root = new URL('../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

// Component stylesheets follow the tokens. The capture overlay sits on screen content and keeps
// its own fixed colors; index.css is where the raw values live.
const COMPONENT_FILES = [
    'src/App.css',
    ...readdirSync(new URL('src/components/', root)).filter(name => name.endsWith('.css')).map(name => `src/components/${name}`),
]

/** The CSS without comments and without the contents of url(...), which holds image data. */
function code(path) {
    return read(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\([^)]*\)/g, 'url()')
}

/** Every `property: value` inside a { } block of a stylesheet, however the rule is laid out. */
export function declarations(path, source = code(path)) {
    const result = []
    for (const block of source.matchAll(/\{([^{}]*)\}/g)) {
        const line = source.slice(0, block.index).split('\n').length
        for (const part of block[1].split(';')) {
            const match = part.match(/^\s*([a-z-]+)\s*:\s*([\s\S]+?)\s*$/)
            if (!match || match[1].startsWith('--')) continue
            result.push({ property: match[1], value: match[2].replace(/\s+/g, ' '), where: `${path}:${line}`, text: `${match[1]}: ${match[2].replace(/\s+/g, ' ')}` })
        }
    }
    return result
}

const themes = readThemes()

test('text and interface colors keep their contrast in both themes', () => {
    const results = evaluate(themes)
    const failures = results.filter(result => !result.ok).map(r => `${r.theme}: ${r.label} is ${r.ratio.toFixed(2)}:1, needs ${r.minimum}:1`)
    assert.deepEqual(failures, [])
    assert.ok(results.length >= 60, 'the check covers the pairs that matter')
})

test('both themes define the same semantic tokens', () => {
    const semantic = name => /^--(color|icon|shadow)-/.test(name)
    const light = Object.keys(themes.light).filter(semantic)
    // The dark theme must restate every color that is not a pure alias of a shared value.
    const missing = light.filter(name => /^--color-/.test(name) && !(name in themes.darkOverrides))
    assert.deepEqual(missing, [], 'a color without a dark value would stay light in the dark theme')
})

test('every token a component uses is defined', () => {
    const defined = new Set(Object.keys(themes.light))
    const unknown = []
    for (const file of COMPONENT_FILES) {
        for (const [, name] of code(file).matchAll(/var\((--[a-z0-9-]+)/g)) {
            if (!defined.has(name)) unknown.push(`${file}: ${name}`)
        }
    }
    assert.deepEqual([...new Set(unknown)], [])
})

test('components use no raw colors', () => {
    const offenders = []
    for (const file of COMPONENT_FILES) {
        for (const d of declarations(file)) {
            if (/#[0-9a-fA-F]{3,8}\b|\b(rgb|rgba|hsl|hsla)\(/.test(d.value) || /(^|[\s,(])(white|black|gray|grey|red|blue|green|orange|yellow|purple)(?=[\s,;)]|$)/.test(d.value)) {
                offenders.push(`${d.where}  ${d.text}`)
            }
        }
    }
    assert.deepEqual(offenders, [])
})

test('type, radius, space, shadow, motion and layering come from the scales', () => {
    const offenders = []
    const spacing = /^(padding|margin|gap|row-gap|column-gap)(-[a-z]+)?$/
    for (const file of COMPONENT_FILES) {
        for (const d of declarations(file)) {
            const bad = reason => offenders.push(`${d.where}  ${reason}: ${d.text}`)
            if (d.property === 'font-size' && !/^var\(--fs-\d+\)$/.test(d.value)) bad('font size off the scale')
            if (d.property === 'font-weight' && !/^var\(--fw-/.test(d.value)) bad('font weight off the scale')
            if (d.property === 'border-radius' && /\d+px/.test(d.value)) bad('radius off the scale')
            if (/^border-.*-radius$/.test(d.property) && /\d+px/.test(d.value)) bad('radius off the scale')
            if (spacing.test(d.property) && /\d+px/.test(d.value.replace(/var\([^)]*\)/g, '')) && !d.text.includes('/* nudge */')) {
                // A one-pixel optical nudge (a negative margin) is the only raw length allowed.
                if (!/^margin(-[a-z]+)?$/.test(d.property) || !/^-1px$/.test(d.value.trim())) bad('space off the grid')
            }
            if (d.property === 'z-index' && !/^var\(--z-/.test(d.value)) bad('layer off the scale')
            if (d.property === 'box-shadow' && !/^(none|var\(--shadow-[a-z-]+\)|0 0 0 1px var\(--color-[a-z-]+\))$/.test(d.value)) bad('shadow off the scale')
            if (d.property === 'font-family' && !/^(inherit|var\(--font-(sans|mono)\))$/.test(d.value)) bad('font family')
            if (d.property === 'transition' && /\b\d*\.?\d+m?s\b/.test(d.value)) bad('timing off the scale')
            if (d.property === 'letter-spacing' && !/^(0|var\(--tracking-[a-z]+\))( !important)?$/.test(d.value)) bad('tracking off the scale')
        }
    }
    assert.deepEqual(offenders, [])
})

test('the scales themselves are on the grid', () => {
    const light = themes.light
    const px = name => Number.parseFloat(light[name])
    for (const name of Object.keys(light).filter(key => key.startsWith('--sp-'))) {
        const value = px(name)
        assert.ok([2, 4, 8, 12, 16, 24].includes(value), `${name} is ${value}px`)
    }
    for (const name of Object.keys(light).filter(key => key.startsWith('--fs-'))) {
        assert.ok([10, 11, 12, 14, 16].includes(px(name)), `${name} is ${px(name)}px`)
    }
    for (const name of ['--h-control-sm', '--h-control-md', '--h-control-lg']) {
        assert.ok(px(name) % 4 === 0, `${name} sits on the 4px grid`)
    }
    assert.deepEqual(
        ['--radius-xs', '--radius-sm', '--radius-md', '--radius-lg'].map(px),
        [2, 4, 6, 8],
    )
})

test('the header height token matches the height the macOS window code centers its buttons in', () => {
    const rust = read('src-tauri/src/main.rs')
    const rustHeight = Number(rust.match(/const HEADER_HEIGHT: f64 = (\d+(?:\.\d+)?);/)[1])
    assert.equal(Number.parseFloat(themes.light['--h-header']), rustHeight)
})
