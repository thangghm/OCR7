import assert from 'node:assert/strict'
import test from 'node:test'
import { findSecretReferences, formatSecret, resolveSecretTemplate } from '../shared/apiTemplate.ts'

const slots = [
    { id: 'RAW', label: 'Raw', encoding: 'raw', value: 'raw-value' },
    { id: 'TOKEN', label: 'Token', encoding: 'bearer', value: 'token-value' },
    { id: 'LOGIN', label: 'Login', encoding: 'basic', value: 'demo:päss' },
]

test('secret templates resolve raw, bearer, and UTF-8 basic values', () => {
    const output = resolveSecretTemplate(
        'raw={{secret.RAW}} token={{secret.TOKEN}} login={{secret.LOGIN}}',
        slots,
    )

    assert.equal(output, 'raw=raw-value token=Bearer token-value login=Basic ZGVtbzpww6Rzcw==')
    assert.equal(formatSecret(slots[0]), 'raw-value')
})

test('secret references are discoverable and missing values fail without returning the template', () => {
    assert.deepEqual(findSecretReferences('{{secret.RAW}}/{{secret.TOKEN}}'), ['RAW', 'TOKEN'])
    assert.throws(
        () => resolveSecretTemplate('{{secret.MISSING}}', slots),
        /Secret slot MISSING has no value/,
    )
})
