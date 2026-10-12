/**
 * cURL Parser Utility
 *
 * Parses a cURL command string and extracts:
 * - URL
 * - HTTP Method
 * - Headers
 * - Authorization
 * - Body/Data
 */

export interface ParsedCURL {
    url: string
    method: string
    headers: Record<string, string>
    authorization: {
        type: 'Bearer' | 'Basic' | 'API-Key' | 'None'
        value: string
        headerName: string
    } | null
    body: string | null
    contentType: string | null
    isValid: boolean
    error?: string
}

/**
 * Extract a quoted or unquoted token starting at `startIndex`.
 * Supports single quotes, double quotes, and shell-escaped quotes.
 */
function extractToken(cmd: string, startIndex: number): { value: string; nextIndex: number } | null {
    const length = cmd.length
    let i = startIndex

    // Skip leading whitespace
    while (i < length && /\s/.test(cmd[i])) i++
    if (i >= length) return null

    const quote = cmd[i]

    if (quote === '"' || quote === "'") {
        i++ // skip opening quote
        let value = ''
        while (i < length) {
            const ch = cmd[i]
            if (ch === '\\' && i + 1 < length) {
                // Escaped character
                value += cmd[i + 1]
                i += 2
                continue
            }
            if (ch === quote) {
                i++ // skip closing quote
                return { value, nextIndex: i }
            }
            value += ch
            i++
        }
        // Unclosed quote — return what we have
        return { value, nextIndex: i }
    }

    // Unquoted token — read until next whitespace
    let value = ''
    while (i < length && !/\s/.test(cmd[i])) {
        value += cmd[i]
        i++
    }
    return { value, nextIndex: i }
}

/**
 * Parse a cURL command string into structured data
 */
export function parseCURL(curlCommand: string): ParsedCURL {
    const result: ParsedCURL = {
        url: '',
        method: 'GET',
        headers: {},
        authorization: null,
        body: null,
        contentType: null,
        isValid: false
    }

    try {
        // Clean up the command - remove line continuations and normalize whitespace
        let cmd = curlCommand
            .replace(/\\\r?\n/g, ' ')   // Remove line continuations
            .replace(/\s+/g, ' ')        // Normalize whitespace
            .trim()

        // Check if it starts with 'curl'
        if (!cmd.toLowerCase().startsWith('curl')) {
            result.error = 'Command must start with "curl"'
            return result
        }

        // Remove 'curl' prefix
        cmd = cmd.substring(4).trim()

        // Extract URL (can be quoted or unquoted)
        const urlPatterns = [
            // Quoted URL at beginning
            /^['"]([^'"]+)['"]/,
            // URL after all flags (common pattern)
            /(?:^|\s)['"]?(https?:\/\/[^\s'"]+)['"]?/,
            // Unquoted URL
            /(?:^|\s)(https?:\/\/[^\s]+)/
        ]

        for (const pattern of urlPatterns) {
            const match = cmd.match(pattern)
            if (match) {
                result.url = match[1]
                break
            }
        }

        // Extract HTTP Method: -X or --request
        const methodMatch = cmd.match(/(?:-X|--request)\s+['"']?(\w+)['"']?/i)
        if (methodMatch) {
            result.method = methodMatch[1].toUpperCase()
        } else if (cmd.includes('-d') || cmd.includes('--data') || cmd.includes('--data-raw') || cmd.includes('--data-binary') || cmd.includes('-F') || cmd.includes('--form')) {
            result.method = 'POST'  // Default to POST if data/form is present
        }

        // Extract Headers: -H or --header
        const headerRegex = /(?:-H|--header)\s/gi
        while (headerRegex.exec(cmd) !== null) {
            const token = extractToken(cmd, headerRegex.lastIndex)
            if (token) {
                headerRegex.lastIndex = token.nextIndex
                const headerStr = token.value
                const colonIndex = headerStr.indexOf(':')
                if (colonIndex > 0) {
                    const key = headerStr.substring(0, colonIndex).trim()
                    const value = headerStr.substring(colonIndex + 1).trim()
                    result.headers[key] = value

                    // Check for Authorization header
                    if (key.toLowerCase() === 'authorization') {
                        result.authorization = parseAuthorizationHeader(key, value)
                    }

                    // Check for Content-Type
                    if (key.toLowerCase() === 'content-type') {
                        result.contentType = value
                    }

                    // Check for API Key headers (common patterns)
                    if (key.toLowerCase().includes('api-key') ||
                        key.toLowerCase().includes('x-api-key') ||
                        key.toLowerCase().includes('apikey')) {
                        result.authorization = {
                            type: 'API-Key',
                            value: value,
                            headerName: key
                        }
                    }
                }
            }
        }

        // Extract Body/Data: -d, --data, --data-raw, --data-binary
        const dataFlagRegex = /(?:-d|--data|--data-raw|--data-binary)\s/gi
        while (dataFlagRegex.exec(cmd) !== null) {
            const token = extractToken(cmd, dataFlagRegex.lastIndex)
            if (token) {
                dataFlagRegex.lastIndex = token.nextIndex
                if (result.body) {
                    result.body += '&' + token.value
                } else {
                    result.body = token.value
                }
            }
        }

        // Extract Form data: -F, --form
        const formFlagRegex = /(?:-F|--form)\s/gi
        while (formFlagRegex.exec(cmd) !== null) {
            const token = extractToken(cmd, formFlagRegex.lastIndex)
            if (token) {
                formFlagRegex.lastIndex = token.nextIndex
                // Convert curl form syntax to a simple body representation
                // e.g. file=@image.png -> {{file}} hint
                if (result.body) {
                    result.body += '\n' + token.value
                } else {
                    result.body = token.value
                }
            }
        }

        // Extract user credentials: -u or --user (for Basic auth)
        const userMatch = cmd.match(/(?:-u|--user)\s+['"']?([^'"\s]+)['"']?/i)
        if (userMatch && !result.authorization) {
            const credentials = userMatch[1]
            result.authorization = {
                type: 'Basic',
                value: credentials,
                headerName: 'Authorization'
            }
        }

        // Validate result
        result.isValid = result.url.length > 0

        // Auto-detect Content-Type if not present and body looks like JSON
        if (!result.contentType && result.body) {
            const trimmedBody = result.body.trim()
            if ((trimmedBody.startsWith('{') && trimmedBody.endsWith('}')) ||
                (trimmedBody.startsWith('[') && trimmedBody.endsWith(']'))) {
                result.contentType = 'application/json'
                result.headers['Content-Type'] = 'application/json'
            }
        }

    } catch (error) {
        result.error = `Parse error: ${(error as Error).message}`
    }

    return result
}

/**
 * Parse Authorization header value
 */
function parseAuthorizationHeader(headerName: string, value: string): ParsedCURL['authorization'] {
    const lowerValue = value.toLowerCase()

    if (lowerValue.startsWith('bearer ')) {
        return {
            type: 'Bearer',
            value: value.substring(7).trim(),
            headerName
        }
    }

    if (lowerValue.startsWith('basic ')) {
        return {
            type: 'Basic',
            value: value.substring(6).trim(),
            headerName
        }
    }

    // Unknown auth type, treat as API key
    return {
        type: 'API-Key',
        value: value,
        headerName
    }
}

/**
 * Extract image placeholder info from body
 * Looks for {{file}}, {{base64}}, or {{IMG}} placeholders
 */
export function findImagePlaceholder(body: string | null): {
    hasPlaceholder: boolean
    type: 'file' | 'base64' | null
    path: string | null
} {
    if (!body) {
        return { hasPlaceholder: false, type: null, path: null }
    }

    // Check for {{file}} placeholder
    const fileMatch = body.match(/\{\{file\}\}/i)
    if (fileMatch) {
        return { hasPlaceholder: true, type: 'file', path: null }
    }

    // Check for {{base64}} placeholder
    const base64Match = body.match(/\{\{base64\}\}/i)
    if (base64Match) {
        return { hasPlaceholder: true, type: 'base64', path: null }
    }

    // Check for {{IMG}} placeholder (alias for file/data URI)
    const imgMatch = body.match(/\{\{IMG\}\}/i)
    if (imgMatch) {
        return { hasPlaceholder: true, type: 'file', path: null }
    }

    // Check for @file syntax (curl file upload)
    const atFileMatch = body.match(/@([^\s,}'"]+)/)
    if (atFileMatch) {
        return { hasPlaceholder: true, type: 'file', path: atFileMatch[1] }
    }

    return { hasPlaceholder: false, type: null, path: null }
}

/**
 * Mask sensitive values for display
 */
export function maskSensitiveValue(value: string, showChars: number = 4): string {
    if (value.length <= showChars * 2) {
        return '•'.repeat(value.length)
    }
    const start = value.substring(0, showChars)
    const end = value.substring(value.length - showChars)
    const masked = '•'.repeat(Math.min(value.length - showChars * 2, 20))
    return `${start}${masked}${end}`
}
