import type { APIAuthorization } from './contracts.ts'

function encodeUtf8Base64(value: string): string {
    const bytes = new TextEncoder().encode(value)
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary)
}

function isCanonicalBase64(value: string): boolean {
    if (!value || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return false
    try {
        return btoa(atob(value)) === value
    } catch {
        return false
    }
}

export function buildAuthorizationHeader(auth: APIAuthorization): string {
    if (auth.type === 'Bearer') return `Bearer ${auth.value}`
    if (auth.type === 'Basic') {
        const encoded = auth.valueEncoding === 'raw'
            || (!auth.valueEncoding && !isCanonicalBase64(auth.value))
            ? encodeUtf8Base64(auth.value)
            : auth.value
        return `Basic ${encoded}`
    }
    return auth.value
}
