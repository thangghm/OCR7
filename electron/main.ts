/**
 * Electron Main Process Entry Point
 * 
 * This file initializes the Electron application, creates the main window,
 * and sets up IPC handlers for communication with the Renderer process.
 */

import { app, BrowserWindow, clipboard, ipcMain, desktopCapturer, globalShortcut, screen, Tray, Menu, safeStorage, shell, systemPreferences } from 'electron'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Store from 'electron-store'
import type { AppSettings, CaptureSelection } from '../shared/contracts'
import { DEFAULT_SETTINGS, normalizeSettings } from '../shared/settings'
import { findCaptureSourceByDisplayId, mapDipSelectionToThumbnail } from '../shared/captureGeometry'
import { registerAppIpc } from './ipc/registerAppIpc'
import { HistoryRepository } from './services/HistoryRepository'
import { HotkeyManager } from './services/HotkeyManager'
import { createToaster } from './toast'
import type { Toaster } from './toast'
import type { ToastKind } from '../shared/toast'
import { guardNavigation } from './navigationGuard'
import { apiServiceMain } from './services/APIServiceMain'
import { APIRequestRegistry } from './services/APIRequestRegistry'
import { TranslationServiceMain } from './services/TranslationServiceMain'
import { CaptureSessionController } from './services/CaptureSessionController'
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
const intentionallyClosingOverlays = new Set<BrowserWindow>()
let tray: Tray | null = null
let hotkeyManager: HotkeyManager | null = null
let toaster: Toaster | null = null
let isQuitting = false
const apiRequests = new APIRequestRegistry()
const captureSessions = new CaptureSessionController()

const isMac = process.platform === 'darwin'
// macOS ignores the window icon (the bundle's .icns is used) and cannot show an .ico in the menu bar.
const windowIcon = isMac ? undefined : path.join(__dirname, '../imgs/icon.ico')
const SCREEN_RECORDING_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'

// Vite dev server URL (used in development mode)
const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL']

// Development runs must not share the installed app's settings, encrypted API keys, single-instance
// lock or startup entry. This has to happen before any electron-store is created. Packaged builds keep
// the original userData folder so existing installs are not migrated or reset.
if (!app.isPackaged) {
    app.setPath('userData', path.join(app.getPath('appData'), 'ocr7-app-dev'))
}

const store = new Store<AppSettings>({ defaults: DEFAULT_SETTINGS })
// Older stores lack the newer keys and a damaged file may hold invalid values: keep what is valid, default the rest.
const migratedSettings = normalizeSettings(store.store)
if (JSON.stringify(migratedSettings) !== JSON.stringify(store.store)) store.set(migratedSettings)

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
        icon: windowIcon,
        // macOS keeps its native traffic-light buttons inside the app header; Windows draws its own.
        ...(isMac
            ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 12, y: 13 } }
            : { frame: false }),
        transparent: false,     // Solid background (can set to true for transparency)
        resizable: true,
        maximizable: false,     // Disable maximize button
        webPreferences: {
            preload: preloadPath,
            nodeIntegration: false, // Security: Keep disabled
            contextIsolation: true, // Security: Keep enabled
            // OCR keeps running in this renderer while the window sits hidden in the tray.
            backgroundThrottling: false,
        },
    })

    console.log('[Main] createWindow: BrowserWindow created with dimensions 450x280')
    guardNavigation(mainWindow.webContents)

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

    // Files named *Template.png are tinted by macOS to match the menu bar; @2x is picked up automatically.
    const iconPath = path.join(__dirname, isMac ? '../imgs/trayTemplate.png' : '../imgs/icon.ico')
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

    // On macOS a click on a menu bar item opens its menu, so the show/hide toggle is Windows-only.
    if (!isMac) tray.on('click', () => {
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
 * This is the correct approach for multi-monitor support on Windows and macOS
 */
function createOverlayWindows(sessionId: string): void {
    if (!captureSessions.isSelecting(sessionId)) return
    const displays = screen.getAllDisplays()
    if (!displays.length) throw new Error('No display found')
    console.log('[Main] createOverlayWindows: Creating overlays', {
        sessionId,
        displayCount: displays.length,
    })

    displays.forEach(display => {
        const { x, y, width, height } = display.bounds
        const overlay = new BrowserWindow({
            x,
            y,
            width,
            height,
            frame: false,
            transparent: true,
            alwaysOnTop: true,
            skipTaskbar: true,
            resizable: false,
            movable: false,
            hasShadow: false,
            // macOS limits windows to the area below the menu bar unless they may exceed the screen.
            enableLargerThanScreen: isMac,
            // A panel floats above other apps' fullscreen windows and appears on every Space, without
            // setVisibleOnAllWorkspaces, which briefly hides the Dock icon each time it is called.
            ...(isMac ? { type: 'panel' } : {}),
            webPreferences: {
                preload: path.join(__dirname, 'preload.js'),
                nodeIntegration: false,
                contextIsolation: true
            },
            icon: windowIcon
        })
        guardNavigation(overlay.webContents)

        if (isMac) {
            // Native fullscreen would open a separate Space per display with an animation.
            overlay.setBounds(display.bounds)
        } else {
            overlay.setFullScreen(true)
        }
        overlay.setAlwaysOnTop(true, 'screen-saver')

        const baseUrl = VITE_DEV_SERVER_URL
            ? `${VITE_DEV_SERVER_URL}overlay.html`
            : path.join(process.env.DIST!, 'overlay.html')
        const query = { sessionId, displayId: String(display.id) }

        if (VITE_DEV_SERVER_URL) {
            overlay.loadURL(`${baseUrl}?${new URLSearchParams(query)}`)
        } else {
            overlay.loadFile(baseUrl, { query })
        }

        overlay.on('closed', () => {
            overlayWindows = overlayWindows.filter(w => w !== overlay)
            const intentional = intentionallyClosingOverlays.delete(overlay)
            if (!intentional
                && overlayWindows.length === 0
                && captureSessions.cancel(sessionId)) {
                showMainWindowAfterCapture('cancelled')
            }
        })

        overlayWindows.push(overlay)
    })
}

/**
 * Closes all overlay windows
 */
function closeAllOverlays(): void {
    overlayWindows.forEach(w => {
        if (!w.isDestroyed()) {
            intentionallyClosingOverlays.add(w)
            w.close()
        }
    })
    overlayWindows = []
}

/**
 * Without Screen Recording permission macOS still returns capture sources, but their images contain
 * only the wallpaper, so the check has to happen before capturing.
 */
function hasScreenCapturePermission(): boolean {
    if (!isMac) return true
    const status = systemPreferences.getMediaAccessStatus('screen')
    console.log('[Main] hasScreenCapturePermission:', status)
    if (status === 'granted') return true
    if (status === 'not-determined') {
        // The first capture request shows the system prompt and adds OCR7 to the Screen Recording list.
        void desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => undefined)
    } else {
        void shell.openExternal(SCREEN_RECORDING_SETTINGS_URL)
    }
    return false
}

/** Whether the main window comes back after the current capture; false when it was hidden in the tray. */
let restoreMainWindowAfterCapture = true

/**
 * Capture results always reach the renderer. The window reappears if it was open before the capture,
 * and also for a finished capture while automatic copy is off: a hidden OCR7 would otherwise recognize
 * the text where nobody can see it. A cancelled capture never opens a window that was hidden.
 */
function showMainWindowAfterCapture(outcome: 'cancelled' | 'completed'): void {
    const needsToBeSeen = outcome === 'completed' && !normalizeSettings(store.store).autoCopy
    if (restoreMainWindowAfterCapture || needsToBeSeen) {
        mainWindow?.show()
        toaster?.dismissPending()
    } else if (outcome === 'cancelled') {
        toaster?.dismissPending()
    }
}

function isMainWindowVisible(): boolean {
    return !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()
}

function showToast(kind: ToastKind, count?: number, percent?: number): void {
    toaster?.show({ kind, count, percent })
}

/** The window shows capture problems when it was open; a hidden OCR7 uses a corner notice instead. */
function reportCaptureProblem(message: string, toastKind: ToastKind): void {
    if (restoreMainWindowAfterCapture) {
        mainWindow?.show()
        mainWindow?.webContents.send('capture:error', message)
        return
    }
    showToast(toastKind)
}

/** Copies recognized text; while OCR7 is hidden the corner notice is the only sign that it worked. */
function autoCopyText(text: string): { copied: boolean; length: number } {
    const hidden = !isMainWindowVisible()
    if (!text.trim()) {
        if (hidden) showToast('empty')
        return { copied: false, length: 0 }
    }
    clipboard.writeText(text)
    if (hidden) showToast('copied', text.length)
    return { copied: true, length: text.length }
}

function startCapture(options: { restoreMainWindow: boolean } = { restoreMainWindow: true }): void {
    restoreMainWindowAfterCapture = options.restoreMainWindow
    if (!hasScreenCapturePermission()) {
        reportCaptureProblem(
            'Allow OCR7 in System Settings → Privacy & Security → Screen Recording, then reopen OCR7',
            'permission',
        )
        return
    }
    closeAllOverlays()
    // A hidden OCR7 answers right away: the notice stays through selecting, grabbing and reading.
    if (!restoreMainWindowAfterCapture) showToast('selecting')
    mainWindow?.hide()
    const sessionId = captureSessions.begin(activeSessionId => {
        try {
            createOverlayWindows(activeSessionId)
        } catch {
            captureSessions.cancel(activeSessionId)
            closeAllOverlays()
            reportCaptureProblem('Screen capture could not be started', 'capture-failed')
        }
    })
    console.log('[Main] startCapture: Session started', { sessionId })
}

function cancelCapture(sessionId: string): void {
    if (!captureSessions.cancel(sessionId)) return
    console.log('[Main] cancelCapture: Session cancelled', { sessionId })
    toaster?.dismissPending()
    closeAllOverlays()
    showMainWindowAfterCapture('cancelled')
}

async function captureRegion(selection: CaptureSelection): Promise<void> {
    if (!captureSessions.claimSelection(selection.sessionId)) return
    const startedAt = Date.now()
    console.log('[Main] captureRegion: Capture started', {
        sessionId: selection.sessionId,
        displayId: selection.displayId,
        widthDip: selection.width,
        heightDip: selection.height,
    })

    try {
        // The notice would otherwise sit in the corner of the picture.
        if (!restoreMainWindowAfterCapture) toaster?.conceal()
        closeAllOverlays()
        if (!await captureSessions.delay(selection.sessionId, 150)) return

        const displays = screen.getAllDisplays()
        const targetDisplay = displays.find(display => String(display.id) === selection.displayId)
        if (!targetDisplay) throw new Error('No display found')
        const sources = await desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: {
                width: Math.max(1, Math.round(targetDisplay.bounds.width * targetDisplay.scaleFactor)),
                height: Math.max(1, Math.round(targetDisplay.bounds.height * targetDisplay.scaleFactor)),
            },
        })
        const source = findCaptureSourceByDisplayId(sources, selection.displayId)
        if (!source) throw new Error('No matching screen source found')
        const thumbnail = source.thumbnail
        const thumbnailSize = thumbnail.getSize()
        const crop = mapDipSelectionToThumbnail(selection, targetDisplay.bounds, thumbnailSize)
        const croppedImage = thumbnail.crop(crop)
        const croppedSize = croppedImage.getSize()
        if (croppedImage.isEmpty() || croppedSize.width <= 0 || croppedSize.height <= 0) {
            throw new Error('Captured image is empty')
        }

        if (!captureSessions.complete(selection.sessionId)) return
        showMainWindowAfterCapture('completed')
        if (!restoreMainWindowAfterCapture && !isMainWindowVisible()) showToast('working', undefined, 0)
        mainWindow?.webContents.send('capture:complete', croppedImage.toDataURL())
        console.log('[Main] captureRegion: Capture completed', {
            sessionId: selection.sessionId,
            displayId: selection.displayId,
            widthPx: croppedSize.width,
            heightPx: croppedSize.height,
            durationMs: Date.now() - startedAt,
        })
    } catch {
        if (!captureSessions.complete(selection.sessionId)) return
        console.error('[Main] captureRegion: Capture failed', {
            sessionId: selection.sessionId,
            displayId: selection.displayId,
            durationMs: Date.now() - startedAt,
        })
        reportCaptureProblem('Screen capture failed', 'capture-failed')
    }
}

/** The global shortcut: capture without opening the window when OCR7 sits in the tray. */
function captureFromHotkey(): void {
    if (!mainWindow || mainWindow.isDestroyed()) return
    // A capture that is already preparing or selecting has hidden the window, so a second press (or a
    // double-tap) must not read that as "OCR7 was hidden" and keep the window away afterwards.
    if (captureSessions.snapshot) return
    const windowVisible = mainWindow.isVisible() && !mainWindow.isMinimized()
    console.log('[Main] captureFromHotkey: Triggered', { windowVisible })
    startCapture({ restoreMainWindow: windowVisible })
}

function applyStartWithSystem(value?: boolean): void {
    // A dev run would register node_modules' electron.exe and overwrite the installed app's entry.
    if (!app.isPackaged) {
        console.log('[Main] applyStartWithSystem: skipped in development')
        return
    }
    const enabled = value ?? store.get('startWithSystem', false)
    console.log('[Main] applyStartWithSystem:', enabled)
    if (isMac) {
        // macOS registers the running app bundle and can reject the request for an unsigned app
        // ("Operation not permitted"), so it is only asked when the setting actually differs.
        if (app.getLoginItemSettings().openAtLogin === enabled) return
        app.setLoginItemSettings({ openAtLogin: enabled })
        return
    }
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
            const backupPath = `${modelsStore.path}.backup-before-v3-${Date.now()}.enc`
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

app.on('will-quit', () => {
    hotkeyManager?.dispose()
    toaster?.dispose()
})

app.on('before-quit', () => {
    console.log('[Main] before-quit: Allowing real quit')
    isQuitting = true
    captureSessions.cancel()
    closeAllOverlays()
})

app.whenReady().then(() => {
    console.log('[Main] App ready: Creating main window and tray')
    if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'com.ocr7.app' : 'com.ocr7.app.dev')
    app.setName('OCR7')
    applyStartWithSystem()
    const modelRepository = createModelRepository()
    // Kept apart from the settings so clearing or damaging one never touches the other.
    const historyStore = new Store<{ entries: unknown }>({ name: 'history', defaults: { entries: [] } })
    const history = new HistoryRepository({
        read: () => historyStore.get('entries'),
        write: entries => historyStore.set('entries', entries),
    }, Date.now, () => normalizeSettings(store.store).historyLimit)
    toaster = createToaster({ isMac, devServerUrl: VITE_DEV_SERVER_URL, distPath: process.env.DIST! })
    const hotkeys = new HotkeyManager({
        shortcuts: globalShortcut,
        platform: process.platform,
        onTrigger: captureFromHotkey,
    })
    hotkeyManager = hotkeys
    const savedHotkey = normalizeSettings(store.store).captureHotkey
    const hotkeyStatus = hotkeys.init(savedHotkey)
    if (savedHotkey && !hotkeyStatus.registered) {
        console.warn('[Main] Hotkey could not be registered; it may be used by another application')
    }
    registerAppIpc({
        ipcMain,
        getMainWindow: () => mainWindow,
        getOverlayWindows: () => [...overlayWindows],
        minimizeMainWindow: () => mainWindow?.minimize(),
        toggleMainWindowSize,
        hideMainWindow: () => mainWindow?.hide(),
        startCapture: () => startCapture(),
        cancelCapture,
        captureRegion,
        closeAfterCopy: () => {
            if (store.get('closeAfterCopy')) mainWindow?.hide()
        },
        settings: {
            get: () => normalizeSettings(store.store),
            set: (key, value) => {
                store.set(key, value)
                return store.store
            },
        },
        autoCopy: autoCopyText,
        notifyOcrFailed: () => {
            if (!isMainWindowVisible()) showToast('ocr-failed')
        },
        notifyProgress: percent => toaster?.progress(percent),
        hotkeys,
        history,
        models: modelRepository,
        apiRequests,
        apiService: apiServiceMain,
        translationService: new TranslationServiceMain(),
        applyStartWithSystem,
    })
    createWindow()
    if (!tray) createTray()
})

