import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildAuthorizationHeader } from '../shared/authorization.ts'

test('builds Bearer and custom API key headers without changing their values', () => {
    assert.equal(buildAuthorizationHeader({
        type: 'Bearer', value: 'fixture-token', headerName: 'Authorization',
    }), 'Bearer fixture-token')
    assert.equal(buildAuthorizationHeader({
        type: 'API-Key', value: 'fixture-key', headerName: 'x-api-key',
    }), 'fixture-key')
})

test('encodes raw Basic credentials as UTF-8 exactly once', () => {
    const expected = Buffer.from('demo:päss', 'utf8').toString('base64')
    assert.equal(buildAuthorizationHeader({
        type: 'Basic',
        value: 'demo:päss',
        headerName: 'Authorization',
        valueEncoding: 'raw',
    }), `Basic ${expected}`)
})

test('preserves explicitly encoded Basic credentials', () => {
    assert.equal(buildAuthorizationHeader({
        type: 'Basic',
        value: 'ZGVtbzpwYXNzd29yZA==',
        headerName: 'Authorization',
        valueEncoding: 'base64',
    }), 'Basic ZGVtbzpwYXNzd29yZA==')
})

test('keeps backward compatibility for Basic values saved before encoding metadata', () => {
    assert.equal(buildAuthorizationHeader({
        type: 'Basic', value: 'demo:password', headerName: 'Authorization',
    }), 'Basic ZGVtbzpwYXNzd29yZA==')
    assert.equal(buildAuthorizationHeader({
        type: 'Basic', value: 'ZGVtbzpwYXNzd29yZA==', headerName: 'Authorization',
    }), 'Basic ZGVtbzpwYXNzd29yZA==')
})
