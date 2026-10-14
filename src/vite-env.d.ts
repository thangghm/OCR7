/// <reference types="vite/client" />

import type { ElectronAPI } from '../shared/contracts'

declare global {
    /** App version from package.json, injected by Vite `define`. */
    const __APP_VERSION__: string

    interface Window {
        electron: ElectronAPI
    }
}

export {}
