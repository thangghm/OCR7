/**
 * Electron Main Process Entry Point
 * 
 * This file initializes the Electron application, creates the main window,
 * and sets up IPC handlers for communication with the Renderer process.
 */

import { app, BrowserWindow, ipcMain, desktopCapturer, screen, Tray, Menu } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Store from 'electron-store'
import { apiServiceMain } from './services/APIServiceMain'
import { APIRequestRegistry } from './services/APIRequestRegistry'

// [Main] App initialization: Starting Electron main process
console.log('[Main] App initialization: Starting Electron main process')

// ES Module compatibility: Get __dirname equivalent
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Environment variables
process.env.DIST = path.join(__dirname, '../dist')
process.env.VITE_PUBLIC = app.isPackaged ? process.env.DIST : path.join(process.env.DIST, '../public')

let mainWindow: BrowserWindow | null = null
let overlayWindows: BrowserWindow[] = []
let isCapturing = false
let tray: Tray | null = null
let isQuitting = false
const apiRequests = new APIRequestRegistry()

// Vite dev server URL (used in development mode)
const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']

// Settings store
interface AppSettings {
    ocrQuality: 'fast' | 'best'
    closeAfterCopy: boolean
    startWithSystem: boolean
}

// API Model interface (same as src/types/apiModel.ts)
interface APIModel {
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
    responsePath: string | null
    createdAt: number
}

interface ModelsStore {
    apiModels: APIModel[]
}

const store = new Store<AppSettings>({
    defaults: {
        ocrQuality: 'fast',
        closeAfterCopy: false,
        startWithSystem: false
    }
})

const modelsStore = new Store<ModelsStore>({
    name: 'api-models',
    defaults: {
        apiModels: []
    }
})

console.log('[Main] Settings store initialized with:', store.store)
console.log('[Main] Models store initialized with:', modelsStore.store.apiModels.length, 'models')

// ----------------------------
// Single Instance Lock
// ----------------------------

const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
    console.log('[Main] Another instance is already running. Quitting.')
    app.quit()
} else {
    app.on('second-instance', () => {
        console.log('[Main] Second instance detected, focusing existing window')
        if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore()
            mainWindow.show()
            mainWindow.focus()
        }
    })
}

/**
 * Creates the main application window.
 * Window size: 450x280px
 */
function createWindow(): void {
    console.log('[Main] createWindow: Initializing BrowserWindow')

    const preloadPath = path.join(__dirname, 'preload.js')
    console.log('[Main] createWindow: Preload path:', preloadPath)

    mainWindow = new BrowserWindow({
        width: 450,
        height: 280,
        minWidth: 400,
        minHeight: 280,
        title: 'OCR7',
        icon: path.join(__dirname, '../imgs/icon.ico'),
        frame: false,           // Frameless: No Windows title bar
        transparent: false,     // Solid background (can set to true for transparency)
        resizable: true,
        maximizable: false,     // Disable maximize button
        webPreferences: {
            preload: preloadPath,
            nodeIntegration: false, // Security: Keep disabled
            contextIsolation: true  // Security: Keep enabled
        },
    })

    console.log('[Main] createWindow: BrowserWindow created with dimensions 450x280')

    // Load app content
    if (VITE_DEV_SERVER_URL) {
        console.log('[Main] createWindow: Loading from Vite dev server:', VITE_DEV_SERVER_URL)
        mainWindow.loadURL(VITE_DEV_SERVER_URL)
    } else {
        console.log('[Main] createWindow: Loading from dist folder')
        mainWindow.loadFile(path.join(process.env.DIST!, 'index.html'))
    }

    // Open DevTools in development - Detached and after load to prevent freezing
    if (!app.isPackaged) {
        mainWindow.webContents.once('did-finish-load', () => {
            // Delay DevTools to prevent blocking IPC messages on startup
            // Without this delay, capture and other IPC calls may fail on first click
            setTimeout(() => {
                mainWindow?.webContents.openDevTools({ mode: 'detach', activate: false })
            }, 1000) // 1 second delay
        })
    }

    // Override close to hide into tray instead of quitting
    mainWindow.on('close', (event) => {
        if (!isQuitting) {
            console.log('[Main] Window close intercepted — hiding to tray')
            event.preventDefault()
            mainWindow?.hide()
        } else {
            console.log('[Main] Window closing for real (quit)')
        }
    })

    mainWindow.on('closed', () => {
        console.log('[Main] Window closed')
        mainWindow = null
    })
}

/**
 * Creates the system tray icon and menu.
 */
function createTray(): void {
    if (tray) {
        console.log('[Main] Tray already exists, skipping')
        return
    }

    const iconPath = path.join(__dirname, '../imgs/icon.ico')
    tray = new Tray(iconPath)

    const contextMenu = Menu.buildFromTemplate([
        {
            label: 'Show OCR7',
            click: () => {
                if (mainWindow) {
                    mainWindow.show()
                    mainWindow.focus()
                } else {
                    createWindow()
                }
            }
        },
        { type: 'separator' },
        {
            label: 'Quit',
            click: () => {
                console.log('[Main] Tray Quit selected')
                isQuitting = true
                app.quit()
            }
        }
    ])

    tray.setToolTip('OCR7')
    tray.setContextMenu(contextMenu)

    tray.on('click', () => {
        console.log('[Main] Tray clicked')
        if (mainWindow) {
            if (mainWindow.isVisible()) {
                mainWindow.hide()
            } else {
                mainWindow.show()
                mainWindow.focus()
            }
        } else {
            createWindow()
        }
    })

    console.log('[Main] Tray created')
}

/**
 * Creates capture overlay windows - ONE per display
 * Each overlay is fullscreen on its respective display
 * This is the correct approach for Windows multi-monitor support
 */
function createOverlayWindows(): void {
    console.log('[Main] createOverlayWindows: Creating overlays for all displays')

    // Close any existing overlays first
    closeAllOverlays()

    // Get all displays
    const displays = screen.getAllDisplays()
    console.log('[Main] createOverlayWindows: Found', displays.length, 'display(s)')

    // Calculate global minX/minY for coordinate offset
    let minX = Infinity, minY = Infinity
    displays.forEach(d => {
        minX = Math.min(minX, d.bounds.x)
        minY = Math.min(minY, d.bounds.y)
    })

    // Create one overlay window for each display
    displays.forEach((display, index) => {
        const { x, y, width, height } = display.bounds
        console.log(`[Main] Display ${index}: ${width}x${height} at (${x}, ${y})`)

        const overlay = new BrowserWindow({
            x: x,
            y: y,
            width: width,
            height: height,
            frame: false,
            transparent: true,
            alwaysOnTop: true,
            skipTaskbar: true,
            resizable: false,
            movable: false,
            hasShadow: false,
            webPreferences: {
                preload: path.join(__dirname, 'preload.js'),
                nodeIntegration: false,
                contextIsolation: true
            },
            icon: path.join(__dirname, '../imgs/icon.ico') // Ensure app icon is used
        })

        // Make it fullscreen on this display
        overlay.setFullScreen(true)
        overlay.setAlwaysOnTop(true, 'screen-saver')

        // Pass display bounds so overlay can calculate global coords
        // offsetX/Y = display position (for global coord calculation)
        const baseUrl = VITE_DEV_SERVER_URL
            ? `${VITE_DEV_SERVER_URL}overlay.html`
            : path.join(process.env.DIST!, 'overlay.html')

        if (VITE_DEV_SERVER_URL) {
            overlay.loadURL(`${baseUrl}?offsetX=${x}&offsetY=${y}&displayIndex=${index}`)
        } else {
            overlay.loadFile(baseUrl, {
                query: { offsetX: String(x), offsetY: String(y), displayIndex: String(index) }
            })
        }

        overlay.on('closed', () => {
            console.log(`[Main] Overlay ${index} closed`)
            overlayWindows = overlayWindows.filter(w => w !== overlay)
            if (overlayWindows.length === 0 && !isCapturing) {
                mainWindow?.show()
            }
        })

        overlayWindows.push(overlay)
    })

    console.log('[Main] createOverlayWindows: Created', overlayWindows.length, 'overlay(s)')
}

/**
 * Closes all overlay windows
 */
function closeAllOverlays(): void {
    overlayWindows.forEach(w => {
        if (!w.isDestroyed()) {
            w.close()
        }
    })
    overlayWindows = []
}

// ----------------------------
// IPC Handlers
// ----------------------------

/**
 * IPC: ping-pong test handler
 * Used to verify IPC communication between Main and Renderer
 */
ipcMain.handle('ping', () => {
    console.log('[Main] IPC ping: Received ping from Renderer')
    return 'pong'
})

/**
 * IPC: Window minimize handler
 */
ipcMain.on('window:minimize', () => {
    console.log('[Main] IPC window:minimize: Minimizing window')
    mainWindow?.minimize()
})

/**
 * IPC: Window expand/collapse toggle handler
 * Toggles window height between 280 (collapsed) and 500 (expanded)
 */
ipcMain.on('window:expand', () => {
    if (!mainWindow) return
    const [, height] = mainWindow.getSize()
    if (height <= 300) {
        console.log('[Main] IPC window:expand: Expanding window to 450x500')
        mainWindow.setSize(450, 500)
    } else {
        console.log('[Main] IPC window:expand: Collapsing window to 450x280')
        mainWindow.setSize(450, 280)
    }
})

/**
 * IPC: Window close handler
 * Hides the window into the system tray instead of quitting.
 */
ipcMain.on('window:close', () => {
    console.log('[Main] IPC window:close: Hiding window to tray')
    mainWindow?.hide()
})

// ----------------------------
// API Models IPC Handlers
// ----------------------------

/**
 * IPC: Get all API models
 */
ipcMain.handle('models:list', () => {
    console.log('[Main] IPC models:list: Getting all models')
    return modelsStore.get('apiModels', [])
})

/**
 * IPC: Add new API model
 */
ipcMain.handle('models:add', (_event, modelData: Omit<APIModel, 'id' | 'createdAt'>) => {
    console.log('[Main] IPC models:add: Adding model:', modelData.name)

    const models = modelsStore.get('apiModels', [])
    const newModel: APIModel = {
        ...modelData,
        id: `model_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        createdAt: Date.now()
    }

    models.push(newModel)
    modelsStore.set('apiModels', models)

    console.log('[Main] IPC models:add: Model added, total:', models.length)
    return newModel
})

/**
 * IPC: Delete API model
 */
ipcMain.handle('models:delete', (_event, modelId: string) => {
    console.log('[Main] IPC models:delete: Deleting model:', modelId)

    const models = modelsStore.get('apiModels', [])
    const filtered = models.filter(m => m.id !== modelId)
    modelsStore.set('apiModels', filtered)

    console.log('[Main] IPC models:delete: Model deleted, remaining:', filtered.length)
    return filtered
})

/**
 * IPC: Get single API model
 */
ipcMain.handle('models:get', (_event, modelId: string) => {
    console.log('[Main] IPC models:get: Getting model:', modelId)

    const models = modelsStore.get('apiModels', [])
    return models.find(m => m.id === modelId) || null
})

/**
 * IPC: Update existing API model
 */
ipcMain.handle('models:update', (_event, modelId: string, modelData: Omit<APIModel, 'id' | 'createdAt'>) => {
    console.log('[Main] IPC models:update: Updating model:', modelId)

    const models = modelsStore.get('apiModels', [])
    const index = models.findIndex(m => m.id === modelId)

    if (index === -1) {
        console.error('[Main] IPC models:update: Model not found:', modelId)
        return null
    }

    const updatedModel: APIModel = {
        ...models[index],
        ...modelData,
        id: modelId, // Keep original ID
        createdAt: models[index].createdAt // Keep original creation time
    }

    models[index] = updatedModel
    modelsStore.set('apiModels', models)

    console.log('[Main] IPC models:update: Model updated successfully')
    return updatedModel
})

// ----------------------------
// Capture IPC Handlers
// ----------------------------

/**
 * IPC: Start screen capture
 * Hides main window and opens overlay for region selection
 */
ipcMain.on('capture:start', () => {
    console.log('[Main] IPC capture:start: Starting screen capture')
    mainWindow?.hide()

    // Small delay to ensure main window is hidden before capture
    setTimeout(() => {
        createOverlayWindows()
    }, 100)
})

/**
 * IPC: Cancel capture
 * Closes overlay and shows main window
 */
ipcMain.on('capture:cancel', () => {
    console.log('[Main] IPC capture:cancel: Canceling capture')
    closeAllOverlays()
    mainWindow?.show()
})

/**
 * IPC: Select region and capture
 * Captures the selected region of the screen (supports multi-monitor)
 */
ipcMain.on('capture:region', async (_event, x: number, y: number, width: number, height: number) => {
    console.log('[Main] IPC capture:region: Capturing region (global coords)', { x, y, width, height })

    try {
        isCapturing = true
        // Close all overlays first (so they're not in the capture)
        closeAllOverlays()

        // Small delay to ensure overlay is gone
        await new Promise(resolve => setTimeout(resolve, 150))

        // Get all displays to find which one contains the selection
        const displays = screen.getAllDisplays()
        console.log('[Main] capture:region: Found', displays.length, 'displays')

        // Find the display that contains the selection start point
        let targetDisplayIndex = 0
        const targetDisplay = displays.find((d, idx) => {
            const { x: dx, y: dy, width: dw, height: dh } = d.bounds
            const contains = x >= dx && x < dx + dw && y >= dy && y < dy + dh
            if (contains) {
                targetDisplayIndex = idx
                console.log('[Main] capture:region: Selection is on display', idx)
            }
            return contains
        }) || displays[0]

        console.log('[Main] capture:region: Target display:', targetDisplayIndex, targetDisplay.bounds)

        // Get sources - each display usually has its own source
        const sources = await desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: {
                width: targetDisplay.bounds.width,
                height: targetDisplay.bounds.height
            }
        })

        console.log('[Main] capture:region: Got', sources.length, 'sources')
        sources.forEach((s, i) => {
            console.log(`[Main] capture:region: Source ${i}: ${s.name}, display_id=${s.display_id}`)
        })

        if (sources.length > 0) {
            // Find the source matching target display
            // On Windows, display_id might match display.id, or sources are ordered by display
            let source = sources[0]

            // Try to match by display_id first
            const matchingSource = sources.find(s => s.display_id === String(targetDisplay.id))
            if (matchingSource) {
                source = matchingSource
                console.log('[Main] capture:region: Found matching source by display_id')
            } else if (sources.length > 1 && targetDisplayIndex < sources.length) {
                // Fallback: try matching by index (displays and sources often share same order)
                source = sources[targetDisplayIndex]
                console.log('[Main] capture:region: Using source by index:', targetDisplayIndex)
            }

            const thumbnail = source.thumbnail
            console.log('[Main] capture:region: Thumbnail size:', thumbnail.getSize())

            // Calculate crop coordinates relative to the TARGET DISPLAY (not global)
            const cropX = x - targetDisplay.bounds.x
            const cropY = y - targetDisplay.bounds.y

            console.log('[Main] capture:region: Cropping at (relative to display)', { cropX, cropY, width, height })

            // Safety bounds check
            const thumbSize = thumbnail.getSize()
            const safeCropX = Math.max(0, Math.min(cropX, thumbSize.width - 1))
            const safeCropY = Math.max(0, Math.min(cropY, thumbSize.height - 1))
            const safeCropWidth = Math.min(width, thumbSize.width - safeCropX)
            const safeCropHeight = Math.min(height, thumbSize.height - safeCropY)

            console.log('[Main] capture:region: Safe crop bounds:', { safeCropX, safeCropY, safeCropWidth, safeCropHeight })

            // Crop the thumbnail to the selected region
            const croppedImage = thumbnail.crop({
                x: safeCropX,
                y: safeCropY,
                width: safeCropWidth,
                height: safeCropHeight
            })
            const imageDataUrl = croppedImage.toDataURL()

            console.log('[Main] capture:region: Image captured, size:', croppedImage.getSize())

            // Send captured image to main window
            mainWindow?.show()
            mainWindow?.webContents.send('capture:complete', imageDataUrl)
            isCapturing = false
        } else {
            console.error('[Main] capture:region: No screen sources found')
            mainWindow?.show()
            mainWindow?.webContents.send('capture:error', 'No screen sources found')
        }
    } catch (error) {
        console.error('[Main] capture:region: Capture failed')
        isCapturing = false
        mainWindow?.show()
        mainWindow?.webContents.send('capture:error', error instanceof Error ? error.message : 'Screen capture failed')
    }
})

// ----------------------------
// Settings IPC Handlers
// ----------------------------

/**
 * IPC: Get all settings
 */
ipcMain.handle('settings:get', () => {
    console.log('[Main] IPC settings:get')
    return store.store
})

/**
 * Applies the start-with-system login item setting.
 */
function applyStartWithSystem(): void {
    const enabled = store.get('startWithSystem', false)
    console.log('[Main] applyStartWithSystem:', enabled)
    app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath
    })
}

/**
 * IPC: Set a specific setting
 */
ipcMain.handle('settings:set', (_event, key: keyof AppSettings, value: unknown) => {
    console.log('[Main] IPC settings:set:', key, '=', value)
    store.set(key, value as AppSettings[keyof AppSettings])
    if (key === 'startWithSystem') {
        applyStartWithSystem()
    }
    return store.store
})

/**
 * IPC: Call external OCR API from main process (avoids CORS in renderer)
 */
ipcMain.handle('api:call', async (event, jobId: string, modelId: string, imageData: string) => {
    console.log('[Main] IPC api:call: request received', { jobId, modelId })

    const models = modelsStore.get('apiModels', [])
    const model = models.find(m => m.id === modelId)

    if (!model) {
        console.error('[Main] IPC api:call: Model not found:', modelId)
        return { text: '', success: false, error: `Model not found: ${modelId}` }
    }

    const controller = apiRequests.start(event.sender.id, jobId)
    const cancelWhenRendererCloses = () => apiRequests.cancelOwner(event.sender.id)
    event.sender.once('destroyed', cancelWhenRendererCloses)

    try {
        return await apiServiceMain.recognize(model, imageData, undefined, { signal: controller.signal })
    } finally {
        event.sender.removeListener('destroyed', cancelWhenRendererCloses)
        apiRequests.finish(event.sender.id, jobId, controller)
    }
})

ipcMain.on('api:cancel', (event, jobId: string) => {
    if (!apiRequests.cancel(event.sender.id, jobId)) return
    console.log('[Main] IPC api:cancel: Cancelling request', { jobId })
})

/**
 * IPC: Close window (for close-after-copy feature)
 * Hides the window into the system tray instead of quitting.
 */
ipcMain.on('window:closeAfterCopy', () => {
    console.log('[Main] IPC window:closeAfterCopy')
    if (store.get('closeAfterCopy')) {
        mainWindow?.hide()
    }
})

// ----------------------------
// App Lifecycle Events
// ----------------------------

app.on('window-all-closed', () => {
    console.log('[Main] All windows closed — keeping app alive in tray')
    // Do NOT quit — app stays in background until user selects Quit from tray
})

app.on('activate', () => {
    console.log('[Main] App activated')
    if (mainWindow) {
        mainWindow.show()
        mainWindow.focus()
    } else {
        createWindow()
    }
})

app.on('before-quit', () => {
    console.log('[Main] before-quit: Allowing real quit')
    isQuitting = true
})

app.whenReady().then(() => {
    console.log('[Main] App ready: Creating main window and tray')
    app.setAppUserModelId('com.ocr7.app')
    app.setName('OCR7')
    applyStartWithSystem()
    createWindow()
    if (!tray) createTray()
})

