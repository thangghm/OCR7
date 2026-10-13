import type { APISecretSlot } from './contracts.ts'

const SECRET_PATTERN = /\{\{secret\.([A-Z][A-Z0-9_]*)\}\}/g

function encodeBasic(value: string): string {
    const bytes = new TextEncoder().encode(value)
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary)
}

export function formatSecret(secret: APISecretSlot): string {
    if (secret.encoding === 'bearer') return `Bearer ${secret.value}`
    if (secret.encoding === 'basic') return `Basic ${encodeBasic(secret.value)}`
    return secret.value
}

export function resolveSecretTemplate(template: string, secrets: APISecretSlot[]): string {
    const byId = new Map(secrets.map(secret => [secret.id, secret]))
    return template.replace(SECRET_PATTERN, (_match, id: string) => {
        const secret = byId.get(id)
        if (!secret?.value) throw new Error(`Secret slot ${id} has no value`)
        return formatSecret(secret)
    })
}

export function findSecretReferences(template: string): string[] {
    return [...template.matchAll(SECRET_PATTERN)].map(match => match[1])
}
