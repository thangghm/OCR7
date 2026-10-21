import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { resolveTheme, THEME_STORAGE_KEY } from '../src/theme.ts'

test('auto follows the system and an explicit choice ignores it', () => {
    assert.equal(resolveTheme('auto', true), 'dark')
    assert.equal(resolveTheme('auto', false), 'light')
    for (const systemIsDark of [true, false]) {
        assert.equal(resolveTheme('dark', systemIsDark), 'dark')
        assert.equal(resolveTheme('light', systemIsDark), 'light')
    }
})

/** Runs public/theme-boot.js the way a page does and returns the theme it set. */
function boot({ saved, systemIsDark, storageThrows = false }) {
    let theme = null
    const sandbox = {
        localStorage: {
            getItem(key) {
                if (storageThrows) throw new Error('storage is blocked')
                assert.equal(key, THEME_STORAGE_KEY)
                return saved
            },
        },
        window: { matchMedia: query => ({ matches: query.includes('dark') && systemIsDark }) },
        document: { documentElement: { setAttribute: (name, value) => { if (name === 'data-theme') theme = value } } },
    }
    vm.runInNewContext(readFileSync(new URL('../public/theme-boot.js', import.meta.url), 'utf8'), sandbox)
    return theme
}

test('the boot script sets the theme before the app loads', () => {
    assert.equal(boot({ saved: 'dark', systemIsDark: false }), 'dark')
    assert.equal(boot({ saved: 'light', systemIsDark: true }), 'light')
    assert.equal(boot({ saved: 'auto', systemIsDark: true }), 'dark')
    assert.equal(boot({ saved: 'auto', systemIsDark: false }), 'light')
    // Nothing saved yet, or something the app never writes: follow the system.
    assert.equal(boot({ saved: null, systemIsDark: true }), 'dark')
    assert.equal(boot({ saved: 'sepia', systemIsDark: false }), 'light')
})

test('the boot script falls back to light when storage is not available', () => {
    assert.equal(boot({ saved: null, systemIsDark: true, storageThrows: true }), 'light')
})

test('the page loads the boot script before the app and no longer fetches fonts from the network', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    assert.match(html, /<script src="\/theme-boot\.js"><\/script>/)
    assert.ok(html.indexOf('theme-boot.js') < html.indexOf('/src/main.tsx'))
    assert.doesNotMatch(html, /fonts\.(googleapis|gstatic)\.com/)
})
