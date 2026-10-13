import type { APIModelInput, SecretChange } from './contracts.ts'

const OCR_PROMPT = 'Extract all visible text from this image. Preserve reading order and line breaks. Return only the extracted text.'

export type OCRProviderId = 'openai' | 'gemini' | 'anthropic' | 'mistral'

export interface OCRProviderTemplate {
    id: OCRProviderId
    name: string
    description: string
    credentialLabel: string
    defaultModel: string
    defaultName: string
    createInput: (name: string, secret: SecretChange) => APIModelInput
}

function baseInput(
    name: string,
    providerPreset: OCRProviderId,
    url: string,
    body: unknown,
    responsePath: string,
): Pick<APIModelInput,
    'name' | 'url' | 'method' | 'headers' | 'body' | 'contentType' | 'imagePlaceholder'
    | 'responsePath' | 'requestBodyType' | 'multipartFields' | 'responseFormat' | 'execution'
    | 'secrets' | 'providerPreset'> {
    const serializedBody = JSON.stringify(body)
    return {
        name,
        url,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: serializedBody,
        contentType: 'application/json',
        imagePlaceholder: serializedBody.includes('{{base64}}') ? 'base64' : 'file',
        responsePath,
        requestBodyType: 'template',
        multipartFields: [],
        responseFormat: 'json',
        execution: { type: 'sync' },
        secrets: [],
        providerPreset,
    }
}

export const OCR_PROVIDER_TEMPLATES: OCRProviderTemplate[] = [
    {
        id: 'openai',
        name: 'OpenAI',
        description: 'Vision OCR through GPT-4.1 mini.',
        credentialLabel: 'OpenAI API key',
        defaultModel: 'gpt-4.1-mini',
        defaultName: 'OpenAI OCR',
        createInput: (name, secret) => ({
            ...baseInput(name, 'openai', 'https://api.openai.com/v1/chat/completions', {
                model: 'gpt-4.1-mini',
                messages: [{
                    role: 'user',
                    content: [
                        { type: 'text', text: OCR_PROMPT },
                        { type: 'image_url', image_url: { url: '{{file}}', detail: 'high' } },
                    ],
                }],
            }, 'choices.0.message.content'),
            authorization: { type: 'Bearer', headerName: 'Authorization', secret },
        }),
    },
    {
        id: 'gemini',
        name: 'Google Gemini',
        description: 'Fast multimodal OCR through Gemini 2.5 Flash.',
        credentialLabel: 'Gemini API key',
        defaultModel: 'gemini-2.5-flash',
        defaultName: 'Gemini OCR',
        createInput: (name, secret) => ({
            ...baseInput(name, 'gemini', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
                contents: [{
                    parts: [
                        { inline_data: { mime_type: '{{mime}}', data: '{{base64}}' } },
                        { text: OCR_PROMPT },
                    ],
                }],
            }, 'candidates.0.content.parts.*.text'),
            authorization: { type: 'API-Key', headerName: 'x-goog-api-key', secret },
        }),
    },
    {
        id: 'anthropic',
        name: 'Anthropic',
        description: 'Vision OCR through Claude Sonnet 4.6.',
        credentialLabel: 'Anthropic API key',
        defaultModel: 'claude-sonnet-4-6',
        defaultName: 'Claude OCR',
        createInput: (name, secret) => ({
            ...baseInput(name, 'anthropic', 'https://api.anthropic.com/v1/messages', {
                model: 'claude-sonnet-4-6',
                max_tokens: 4096,
                messages: [{
                    role: 'user',
                    content: [
                        { type: 'image', source: { type: 'base64', media_type: '{{mime}}', data: '{{base64}}' } },
                        { type: 'text', text: OCR_PROMPT },
                    ],
                }],
            }, 'content.*.text'),
            headers: {
                'Content-Type': 'application/json',
                'anthropic-version': '2023-06-01',
            },
            authorization: { type: 'API-Key', headerName: 'x-api-key', secret },
        }),
    },
    {
        id: 'mistral',
        name: 'Mistral OCR',
        description: 'Dedicated document OCR through Mistral OCR.',
        credentialLabel: 'Mistral API key',
        defaultModel: 'mistral-ocr-latest',
        defaultName: 'Mistral OCR',
        createInput: (name, secret) => ({
            ...baseInput(name, 'mistral', 'https://api.mistral.ai/v1/ocr', {
                model: 'mistral-ocr-latest',
                document: { type: 'image_url', image_url: '{{file}}' },
            }, 'pages.*.markdown'),
            authorization: { type: 'Bearer', headerName: 'Authorization', secret },
        }),
    },
]

export function getOCRProviderTemplate(id: string | null): OCRProviderTemplate | null {
    return OCR_PROVIDER_TEMPLATES.find(template => template.id === id) ?? null
}

export interface APIProviderPreset {
    id: string
    name: string
    description: string
    defaults: Pick<APIModelInput,
        'method' | 'headers' | 'body' | 'contentType' | 'imagePlaceholder'
        | 'requestBodyType' | 'multipartFields' | 'responseFormat' | 'execution' | 'providerPreset'>
}

/** Generic building blocks for the Advanced cURL editor. */
export const API_PROVIDER_PRESETS: APIProviderPreset[] = [
    {
        id: 'json-base64',
        name: 'JSON + Base64',
        description: 'Send image bytes in a JSON field.',
        defaults: {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"image":"{{base64}}"}',
            contentType: 'application/json', imagePlaceholder: 'base64', requestBodyType: 'template',
            multipartFields: [], responseFormat: 'json', execution: { type: 'sync' }, providerPreset: 'json-base64',
        },
    },
    {
        id: 'multipart-image',
        name: 'Multipart image',
        description: 'Upload the captured image as a multipart file field.',
        defaults: {
            method: 'POST', headers: {}, body: null, contentType: null, imagePlaceholder: null,
            requestBodyType: 'multipart', multipartFields: [{ name: 'file', kind: 'image', value: 'capture' }],
            responseFormat: 'json', execution: { type: 'sync' }, providerPreset: 'multipart-image',
        },
    },
    {
        id: 'binary-image',
        name: 'Binary image body',
        description: 'Send image bytes as the complete HTTP request body.',
        defaults: {
            method: 'POST', headers: {}, body: null, contentType: null, imagePlaceholder: null,
            requestBodyType: 'binary', multipartFields: [], responseFormat: 'json',
            execution: { type: 'sync' }, providerPreset: 'binary-image',
        },
    },
]

export function getAPIProviderPreset(id: string): APIProviderPreset | null {
    return API_PROVIDER_PRESETS.find(preset => preset.id === id) ?? null
}
