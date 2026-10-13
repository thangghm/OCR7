import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const { windowsVersion } = require('../scripts/afterPack.cjs')
const packageMetadata = require('../package.json')

test('Windows executable version is derived from package.json', () => {
    assert.equal(windowsVersion(packageMetadata.version), `${packageMetadata.version}.0`)
    assert.equal(windowsVersion('2.4.6.8'), '2.4.6.8')
})

test('Windows executable version rejects non-numeric package versions', () => {
    assert.throws(() => windowsVersion('1.2.3-beta.1'), /Invalid package version/)
    assert.throws(() => windowsVersion('1.2'), /Invalid package version/)
})
