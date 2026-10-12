/**
 * Electron Preload Script
 * 
 * This script runs in a sandboxed context and exposes a safe API
 * to the Renderer process via contextBridge.
 * 
 * SECURITY NOTE:
 * - Never expose the entire ipcRenderer or any Node.js APIs directly.
 * - Only expose specific, validated functions.
 */

import { contextBridge, ipcRenderer } from 'electron'
import { subscribeToIpc, Unsubscribe } from './ipcSubscription'

console.log('[Preload] Initializing preload script')

// Expose protected methods to the Renderer process
contextBridge.exposeInMainWorld('electron', {
    /**
     * Test IPC communication with ping-pong
     * @returns Promise resolving to 'pong'
     */
    ping: async (): Promise<string> => {
        console.log('[Preload] ping: Sending ping to Main process')
        const response = await ipcRenderer.invoke('ping')
        console.log('[Preload] ping: Received response:', response)
        return response
    },

    /**
     * Window Controls
     */
    minimize: (): void => {
        console.log('[Preload] minimize: Sending minimize command')
        ipcRenderer.send('window:minimize')
    },

    expand: (): void => {
        console.log('[Preload] expand: Sending expand command')
        ipcRenderer.send('window:expand')
    },

    close: (): void => {
        console.log('[Preload] close: Sending close command')
        ipcRenderer.send('window:close')
    },

    /**
     * Screen Capture API
     */
    capture: {
        /**
         * Start screen capture - opens overlay for region selection
         */
        start: (): void => {
            console.log('[Preload] capture.start: Starting screen capture')
            ipcRenderer.send('capture:start')
        },

        /**
         * Select region to capture
         */
        selectRegion: (x: number, y: number, width: number, height: number): void => {
            console.log('[Preload] capture.selectRegion:', { x, y, width, height })
            ipcRenderer.send('capture:region', x, y, width, height)
        },

        /**
         * Cancel capture and return to main window
         */
        cancel: (): void => {
            console.log('[Preload] capture.cancel: Canceling capture')
            ipcRenderer.send('capture:cancel')
        },

        /**
         * Listen for capture complete event
         */
        onComplete: (callback: (imageData: string) => void): Unsubscribe => {
            console.log('[Preload] capture.onComplete: Registering callback')
            return subscribeToIpc(ipcRenderer, 'capture:complete', callback)
        },

        /**
         * Listen for capture error event
         */
        onError: (callback: (error: string) => void): Unsubscribe => {
            console.log('[Preload] capture.onError: Registering callback')
            return subscribeToIpc(ipcRenderer, 'capture:error', callback)
        }
    },

    /**
     * Settings API
     */
    settings: {
        /**
         * Get all settings
         */
        get: async (): Promise<{ ocrQuality: 'fast' | 'best'; closeAfterCopy: boolean; startWithSystem: boolean }> => {
            console.log('[Preload] settings.get: Getting settings')
            return await ipcRenderer.invoke('settings:get')
        },

        /**
         * Set a specific setting
         */
        set: async (key: string, value: unknown): Promise<{ ocrQuality: 'fast' | 'best'; closeAfterCopy: boolean; startWithSystem: boolean }> => {
            console.log('[Preload] settings.set:', key, '=', value)
            return await ipcRenderer.invoke('settings:set', key, value)
        }
    },

    /**
     * API Models API
     */
    models: {
        /**
         * Get all API models
         */
        list: async (): Promise<unknown[]> => {
            console.log('[Preload] models.list: Getting all models')
            return await ipcRenderer.invoke('models:list')
        },

        /**
         * Add a new API model
         */
        add: async (modelData: unknown): Promise<unknown> => {
            console.log('[Preload] models.add: Adding model')
            return await ipcRenderer.invoke('models:add', modelData)
        },

        /**
         * Delete an API model
         */
        delete: async (modelId: string): Promise<unknown[]> => {
            console.log('[Preload] models.delete: Deleting model:', modelId)
            return await ipcRenderer.invoke('models:delete', modelId)
        },

        /**
         * Get a single API model
         */
        get: async (modelId: string): Promise<unknown> => {
            console.log('[Preload] models.get: Getting model:', modelId)
            return await ipcRenderer.invoke('models:get', modelId)
        },

        /**
         * Update an existing API model
         */
        update: async (modelId: string, modelData: unknown): Promise<unknown> => {
            console.log('[Preload] models.update: Updating model:', modelId)
            return await ipcRenderer.invoke('models:update', modelId, modelData)
        }
    },

    /**
     * API call from main process (avoids CORS)
     */
    api: {
        call: async (jobId: string, modelId: string, imageData: string): Promise<unknown> => {
            console.log('[Preload] api.call: Starting request', { jobId, modelId })
            return await ipcRenderer.invoke('api:call', jobId, modelId, imageData)
        },

        cancel: (jobId: string): void => {
            console.log('[Preload] api.cancel:', jobId)
            ipcRenderer.send('api:cancel', jobId)
        }
    },

    /**
     * Close window after copy (if setting is enabled)
     */
    closeAfterCopy: (): void => {
        console.log('[Preload] closeAfterCopy: Requesting close')
        ipcRenderer.send('window:closeAfterCopy')
    }
})

console.log('[Preload] Preload script initialized successfully')

