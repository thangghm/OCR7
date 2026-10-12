/// <reference types="vite/client" />

import type { ElectronAPI } from '../shared/contracts'

declare global {
    interface Window {
        electron: ElectronAPI
    }
}

export {}