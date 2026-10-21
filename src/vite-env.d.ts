/// <reference types="vite/client" />

import type { PlatformAPI } from '../shared/contracts'

declare global {
    /** App version from package.json, injected by Vite `define`. */
    const __APP_VERSION__: string

    interface Window {
        ocr7: PlatformAPI
    }
}

export {}
