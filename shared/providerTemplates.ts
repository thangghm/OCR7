import type { APIModelInput } from './contracts.ts'

export interface APIProviderPreset {
    id: string
    name: string
    description: string
    defaults: Pick<APIModelInput,
        'method' | 'headers' | 'body' | 'contentType' | 'imagePlaceholder'
        | 'requestBodyType' | 'multipartFields' | 'responseFormat' | 'execution' | 'providerPreset'>
}

export const API_PROVIDER_PRESETS: APIProviderPreset[] = [
    {
        id: 'json-base64',
        name: 'JSON + Base64',
        description: 'Send image bytes in a JSON field.',
        defaults: {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: '{"image":"{{base64}}"}',
            contentType: 'application/json',
            imagePlaceholder: 'base64',
            requestBodyType: 'template',
            multipartFields: [],
            responseFormat: 'json',
            execution: { type: 'sync' },
            providerPreset: 'json-base64',
        },
    },
    {
        id: 'multipart-image',
        name: 'Multipart image',
        description: 'Upload the captured image as a multipart file field.',
        defaults: {
            method: 'POST',
            headers: {},
            body: null,
            contentType: null,
            imagePlaceholder: null,
            requestBodyType: 'multipart',
            multipartFields: [{ name: 'file', kind: 'image', value: 'capture' }],
            responseFormat: 'json',
            execution: { type: 'sync' },
            providerPreset: 'multipart-image',
        },
    },
    {
        id: 'binary-image',
        name: 'Binary image body',
        description: 'Send image bytes as the complete HTTP request body.',
        defaults: {
            method: 'POST',
            headers: {},
            body: null,
            contentType: null,
            imagePlaceholder: null,
            requestBodyType: 'binary',
            multipartFields: [],
            responseFormat: 'json',
            execution: { type: 'sync' },
            providerPreset: 'binary-image',
        },
    },
]

export function getAPIProviderPreset(id: string): APIProviderPreset | null {
    return API_PROVIDER_PRESETS.find(preset => preset.id === id) ?? null
}
