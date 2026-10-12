/**
 * API Model Types
 * 
 * Defines the structure for saved API models
 */

export interface APIModel {
    id: string
    name: string
    url: string
    method: string
    headers: Record<string, string>
    body: string | null
    authorization: {
        type: 'Bearer' | 'Basic' | 'API-Key' | 'None'
        value: string
        headerName: string
    } | null
    contentType: string | null
    imagePlaceholder: 'file' | 'base64' | null
    responsePath: string | null  // JSONPath-like path, e.g. "pages.0.markdown" or "choices.0.message.content"
    createdAt: number
}

export interface APIModelCreate {
    name: string
    url: string
    method: string
    headers: Record<string, string>
    body: string | null
    authorization: APIModel['authorization']
    contentType: string | null
    imagePlaceholder: 'file' | 'base64' | null
    responsePath: string | null
}
