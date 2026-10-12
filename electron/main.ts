/**
 * Electron Main Process Entry Point
 * 
 * This file initializes the Electron application, creates the main window,
 * and sets up IPC handlers for communication with the Renderer process.
 */

import { app, BrowserWindow, ipcMain, desktopCapturer, screen, Tray, Menu, safeStorage } from 'electron'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Store from 'electron-store'
import type { AppSettings } from '../shared/contracts'
import { registerAppIpc } from './ipc/registerAppIpc'
import { apiServiceMain } from './services/APIServiceMain'
import { APIRequestRegistry } from './services/APIRequestRegistry'
import { encodeMigrationBackup, ModelRepository } from './services/ModelRepository'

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

const store = new Store<AppSettings>({
    defaults: {
        ocrQuality: 'fast',
        closeAfterCopy: false,
        startWithSystem: false
    }
})

const modelsStore = new Store<Record<string, unknown>>({
    name: 'api-models',
    defaults: {
        apiModels: []
    }
})

console.log('[Main] Settings store initialized')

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

function startCapture(): void {
    console.log('[Main] startCapture: Starting screen capture')
    mainWindow?.hide()
    setTimeout(() => createOverlayWindows(), 100)
}

function cancelCapture(): void {
    console.log('[Main] cancelCapture: Cancelling screen capture')
    closeAllOverlays()
    mainWindow?.show()
}

async function captureRegion(x: number, y: number, width: number, height: number): Promise<void> {
    console.log('[Main] captureRegion: Capturing region', { x, y, width, height })

    try {
        isCapturing = true
        closeAllOverlays()
        await new Promise(resolve => setTimeout(resolve, 150))

        const displays = screen.getAllDisplays()
        let targetDisplayIndex = 0
        const targetDisplay = displays.find((display, index) => {
            const { x: displayX, y: displayY, width: displayWidth, height: displayHeight } = display.bounds
            const contains = x >= displayX && x < displayX + displayWidth
                && y >= displayY && y < displayY + displayHeight
            if (contains) targetDisplayIndex = index
            return contains
        }) || displays[0]

        if (!targetDisplay) throw new Error('No display found')
        const sources = await desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: {
                width: targetDisplay.bounds.width,
                height: targetDisplay.bounds.height,
            },
        })
        if (!sources.length) throw new Error('No screen sources found')

        const source = sources.find(candidate => candidate.display_id === String(targetDisplay.id))
            ?? sources[targetDisplayIndex]
            ?? sources[0]
        const thumbnail = source.thumbnail
        const thumbnailSize = thumbnail.getSize()
        const cropX = Math.max(0, Math.min(x - targetDisplay.bounds.x, thumbnailSize.width - 1))
        const cropY = Math.max(0, Math.min(y - targetDisplay.bounds.y, thumbnailSize.height - 1))
        const cropWidth = Math.min(width, thumbnailSize.width - cropX)
        const cropHeight = Math.min(height, thumbnailSize.height - cropY)
        const croppedImage = thumbnail.crop({ x: cropX, y: cropY, width: cropWidth, height: cropHeight })

        mainWindow?.show()
        mainWindow?.webContents.send('capture:complete', croppedImage.toDataURL())
        console.log('[Main] captureRegion: Image captured', { imageSize: croppedImage.getSize() })
    } catch {
        console.error('[Main] captureRegion: Capture failed')
        mainWindow?.show()
        mainWindow?.webContents.send('capture:error', 'Screen capture failed')
    } finally {
        isCapturing = false
    }
}

function applyStartWithSystem(value?: boolean): void {
    const enabled = value ?? store.get('startWithSystem', false)
    console.log('[Main] applyStartWithSystem:', enabled)
    app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
    })
}

function createModelRepository(): ModelRepository {
    const secretProtector = {
        isAvailable: () => safeStorage.isEncryptionAvailable(),
        encrypt: (value: string) => safeStorage.encryptString(value).toString('base64'),
        decrypt: (value: string) => safeStorage.decryptString(Buffer.from(value, 'base64')),
    }
    const repository = new ModelRepository(
        {
            read: () => modelsStore.store,
            replace: value => { modelsStore.store = value as Record<string, unknown> },
        },
        secretProtector,
        snapshot => {
            const backupPath = `${modelsStore.path}.backup-v1-${Date.now()}.enc`
            const encrypted = encodeMigrationBackup(snapshot, secretProtector)
            writeFileSync(backupPath, encrypted, { encoding: 'utf8', flag: 'wx' })
            console.log('[Main] createModelRepository: Migration backup created')
        },
    )
    repository.initialize()
    return repository
}

function toggleMainWindowSize(): void {
    if (!mainWindow) return
    const [, height] = mainWindow.getSize()
    mainWindow.setSize(450, height <= 300 ? 500 : 280)
}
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
    const modelRepository = createModelRepository()
    registerAppIpc({
        ipcMain,
        getMainWindow: () => mainWindow,
        getOverlayWindows: () => [...overlayWindows],
        minimizeMainWindow: () => mainWindow?.minimize(),
        toggleMainWindowSize,
        hideMainWindow: () => mainWindow?.hide(),
        startCapture,
        cancelCapture,
        captureRegion,
        closeAfterCopy: () => {
            if (store.get('closeAfterCopy')) mainWindow?.hide()
        },
        settings: {
            get: () => store.store,
            set: (key, value) => {
                store.set(key, value)
                return store.store
            },
        },
        models: modelRepository,
        apiRequests,
        apiService: apiServiceMain,
        applyStartWithSystem,
    })
    createWindow()
    if (!tray) createTray()
})

