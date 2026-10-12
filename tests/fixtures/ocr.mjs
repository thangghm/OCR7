// Synthetic inputs only. example.test must never be contacted by tests.
export const endpoint = 'https://example.test/ocr'
export const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9WQAAAAASUVORK5CYII='
export const pngDataUrl = `data:image/png;base64,${pngBase64}`

export function makeModel(overrides = {}) {
    return {
        id: 'model_fixture',
        name: 'Synthetic OCR',
        url: endpoint,
        method: 'POST',
        headers: {},
        body: '{"image":"{{file}}"}',
        authorization: null,
        contentType: 'application/json',
        imagePlaceholder: 'file',
        responsePath: null,
        createdAt: 0,
        ...overrides,
    }
}

export const authCases = [
    { name: 'Bearer', auth: { type: 'Bearer', value: 'fixture-token', headerName: 'Authorization' }, expected: 'Bearer fixture-token' },
    { name: 'already encoded Basic', auth: { type: 'Basic', value: 'ZGVtbzpwYXNzd29yZA==', headerName: 'Authorization' }, expected: 'Basic ZGVtbzpwYXNzd29yZA==' },
    { name: 'custom API key', auth: { type: 'API-Key', value: 'fixture-key', headerName: 'x-api-key' }, expected: 'fixture-key' },
]

export const responseCases = [
    { name: 'simple text', data: { text: 'Xin chào' }, path: null, expected: 'Xin chào' },
    { name: 'nested explicit path', data: { result: { lines: [{ text: 'Một' }] } }, path: 'result.lines.0.text', expected: 'Một' },
    { name: 'wildcard pages', data: { pages: [{ markdown: 'Một' }, { markdown: 'Hai' }] }, path: 'pages.*.markdown', expected: 'Một\n\nHai' },
    { name: 'automatic pages', data: { pages: [{ markdown: 'Một' }, { markdown: 'Hai' }] }, path: null, expected: 'Một\n\n---\n\nHai' },
    { name: 'chat response', data: { choices: [{ message: { content: 'Nội dung' } }] }, path: null, expected: 'Nội dung' },
]
