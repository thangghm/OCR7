/** Strict parser for the documented OCR7 cURL import subset. */

import type { APIAuthorization } from '../../shared/contracts.ts'
import { detectImagePlaceholder } from '../../shared/imagePayload.ts'

export interface ParsedCURL {
    url: string
    method: string
    headers: Record<string, string>
    authorization: APIAuthorization | null
    body: string | null
    contentType: string | null
    isValid: boolean
    error?: string
}

interface TokenizeResult {
    tokens: string[]
    error?: string
}

function tokenize(command: string): TokenizeResult {
    const tokens: string[] = []
    let token = ''
    let quote: 'single' | 'double' | null = null
    let tokenStarted = false

    for (let index = 0; index < command.length; index++) {
        const character = command[index]
        const next = command[index + 1]

        if (quote === 'single') {
            if (character === "'") quote = null
            else token += character
            tokenStarted = true
            continue
        }

        if (quote === 'double') {
            if (character === '"') {
                quote = null
            } else if (character === '\\' && next !== undefined) {
                if (next === '\n' || next === '\r') {
                    if (next === '\r' && command[index + 2] === '\n') index++
                    index++
                } else if ('"\\$`'.includes(next)) {
                    token += next
                    index++
                } else {
                    token += character
                }
            } else {
                token += character
            }
            tokenStarted = true
            continue
        }

        if (character === "'") {
            quote = 'single'
            tokenStarted = true
        } else if (character === '"') {
            quote = 'double'
            tokenStarted = true
        } else if (character === '\\' && next !== undefined) {
            if (next === '\n' || next === '\r') {
                if (next === '\r' && command[index + 2] === '\n') index++
                index++
            } else {
                token += next
                tokenStarted = true
                index++
            }
        } else if (/\s/.test(character)) {
            if (tokenStarted) {
                tokens.push(token)
                token = ''
                tokenStarted = false
            }
        } else {
            token += character
            tokenStarted = true
        }
    }

    if (quote) return { tokens: [], error: `Unclosed ${quote} quote` }
    if (tokenStarted) tokens.push(token)
    return { tokens }
}

function invalid(error: string): ParsedCURL {
    return {
        url: '',
        method: 'GET',
        headers: {},
        authorization: null,
        body: null,
        contentType: null,
        isValid: false,
        error,
    }
}

function parseAuthorizationHeader(headerName: string, value: string): APIAuthorization {
    if (/^bearer\s+/i.test(value)) {
        return { type: 'Bearer', value: value.replace(/^bearer\s+/i, ''), headerName }
    }
    if (/^basic\s+/i.test(value)) {
        return {
            type: 'Basic',
            value: value.replace(/^basic\s+/i, ''),
            headerName,
            valueEncoding: 'base64',
        }
    }
    return { type: 'API-Key', value, headerName }
}

function splitLongOption(token: string): { option: string; inlineValue?: string } {
    const equals = token.indexOf('=')
    if (equals < 0) return { option: token }
    return { option: token.slice(0, equals), inlineValue: token.slice(equals + 1) }
}

function nextValue(tokens: string[], index: number, option: string, inlineValue?: string): { value?: string; nextIndex: number; error?: string } {
    if (inlineValue !== undefined) return { value: inlineValue, nextIndex: index }
    if (index + 1 >= tokens.length) return { nextIndex: index, error: `${option} requires a value` }
    return { value: tokens[index + 1], nextIndex: index + 1 }
}

/**
 * Supported: URL/--url, -X/--request, -H/--header, -d/--data/--data-raw/
 * --data-binary with inline content, -u/--user, and -L/--location.
 * Multipart, config files, uploads, @file and unknown options are rejected.
 */
export function parseCURL(curlCommand: string): ParsedCURL {
    const tokenized = tokenize(curlCommand.trim())
    if (tokenized.error) return invalid(tokenized.error)
    const tokens = tokenized.tokens
    if (!tokens.length || tokens[0].toLowerCase() !== 'curl') {
        return invalid('Command must start with "curl"')
    }

    const result = invalid('cURL command does not contain an HTTP(S) URL')
    result.error = undefined
    let hasData = false
    let explicitAuthorization = false

    for (let index = 1; index < tokens.length; index++) {
        const token = tokens[index]
        if (/^https?:\/\//i.test(token)) {
            if (result.url) return invalid('Multiple URLs are not supported')
            result.url = token
            continue
        }

        if (!token.startsWith('-')) return invalid(`Unexpected cURL argument: ${token}`)
        const { option, inlineValue } = splitLongOption(token)

        if (['-F', '--form', '--form-string'].includes(option)) {
            return invalid('Multipart/form-data cURL import is not supported; use a JSON body with {{file}} or {{base64}}')
        }
        if (['-T', '--upload-file', '-K', '--config', '--data-urlencode'].includes(option)) {
            return invalid(`${option} is not supported by cURL import`)
        }
        if (option === '-L' || option === '--location') continue

        if (option === '--url') {
            const item = nextValue(tokens, index, option, inlineValue)
            if (item.error) return invalid(item.error)
            if (!/^https?:\/\//i.test(item.value!)) return invalid('URL must use HTTP or HTTPS')
            result.url = item.value!
            index = item.nextIndex
            continue
        }

        if (option === '-X' || option === '--request') {
            const item = nextValue(tokens, index, option, inlineValue)
            if (item.error) return invalid(item.error)
            result.method = item.value!.toUpperCase()
            index = item.nextIndex
            continue
        }

        if (option === '-H' || option === '--header') {
            const item = nextValue(tokens, index, option, inlineValue)
            if (item.error) return invalid(item.error)
            const colon = item.value!.indexOf(':')
            if (colon <= 0) return invalid('Header must use the "Name: value" format')
            const key = item.value!.slice(0, colon).trim()
            const value = item.value!.slice(colon + 1).trim()
            const lowerKey = key.toLowerCase()
            if (lowerKey === 'authorization') {
                result.authorization = parseAuthorizationHeader(key, value)
                explicitAuthorization = true
            } else if (/api[-_]?key/i.test(lowerKey)) {
                result.authorization = { type: 'API-Key', value, headerName: key }
                explicitAuthorization = true
            } else {
                result.headers[key] = value
            }
            if (lowerKey === 'content-type') result.contentType = value
            index = item.nextIndex
            continue
        }

        if (['-d', '--data', '--data-raw', '--data-binary'].includes(option)) {
            const item = nextValue(tokens, index, option, inlineValue)
            if (item.error) return invalid(item.error)
            if (item.value!.startsWith('@')) {
                return invalid('@file input is not supported; use {{file}} or {{base64}} in an inline body')
            }
            result.body = result.body === null ? item.value! : `${result.body}&${item.value}`
            hasData = true
            index = item.nextIndex
            continue
        }

        if (option === '-u' || option === '--user') {
            const item = nextValue(tokens, index, option, inlineValue)
            if (item.error) return invalid(item.error)
            if (!explicitAuthorization) {
                result.authorization = {
                    type: 'Basic',
                    value: item.value!,
                    headerName: 'Authorization',
                    valueEncoding: 'raw',
                }
            }
            index = item.nextIndex
            continue
        }

        return invalid(`Unsupported cURL option: ${option}`)
    }

    if (!result.url) return invalid('cURL command does not contain an HTTP(S) URL')
    if (hasData && result.method === 'GET') result.method = 'POST'
    if (!result.contentType && result.body) {
        const trimmed = result.body.trim()
        if ((trimmed.startsWith('{') && trimmed.endsWith('}'))
            || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
            result.contentType = 'application/json'
            result.headers['Content-Type'] = 'application/json'
        }
    }
    result.isValid = true
    return result
}

export function findImagePlaceholder(body: string | null): {
    hasPlaceholder: boolean
    type: 'file' | 'base64' | null
    path: null
} {
    const type = detectImagePlaceholder(body)
    return { hasPlaceholder: type !== null, type, path: null }
}

export function maskSensitiveValue(value: string, showChars: number = 4): string {
    if (value.length <= showChars * 2) return '•'.repeat(value.length)
    const start = value.substring(0, showChars)
    const end = value.substring(value.length - showChars)
    const masked = '•'.repeat(Math.min(value.length - showChars * 2, 20))
    return `${start}${masked}${end}`
}
