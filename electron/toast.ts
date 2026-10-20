import { BrowserWindow, screen } from 'electron'
import path from 'node:path'
import { toastQuery } from '../shared/toast'
import type { ToastPayload } from '../shared/toast'
import { guardNavigation } from './navigationGuard'

const WIDTH = 330
const HEIGHT = 44
const MARGIN = 16
const VISIBLE_MS = 2200

interface ToasterOptions {
    isMac: boolean
    /** Vite dev server URL (with trailing slash) while developing; undefined in a packaged app. */
    devServerUrl?: string
    distPath: string
}

export interface Toaster {
    show(payload: ToastPayload): void
    dispose(): void
}

/**
 * A small notice in the corner of the display the pointer is on. It never takes focus or mouse input,
 * so it cannot interrupt whatever the user is doing in another application.
 */
export function createToaster(options: ToasterOptions): Toaster {
    let current: BrowserWindow | null = null
    let timer: ReturnType<typeof setTimeout> | null = null

    const close = () => {
        if (timer) clearTimeout(timer)
        timer = null
        if (current && !current.isDestroyed()) current.close()
        current = null
    }

    return {
        show(payload) {
            close()
            // The work area excludes the taskbar and menu bar, wherever they are docked.
            const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
            const toast = new BrowserWindow({
                x: workArea.x + workArea.width - WIDTH - MARGIN,
                y: options.isMac ? workArea.y + MARGIN : workArea.y + workArea.height - HEIGHT - MARGIN,
                width: WIDTH,
                height: HEIGHT,
                frame: false,
                transparent: true,
                show: false,
                focusable: false,
                skipTaskbar: true,
                resizable: false,
                movable: false,
                minimizable: false,
                maximizable: false,
                fullscreenable: false,
                hasShadow: false,
                alwaysOnTop: true,
                ...(options.isMac ? { type: 'panel' } : {}),
                webPreferences: {
                    nodeIntegration: false,
                    contextIsolation: true,
                    sandbox: true,
                },
            })
            current = toast
            toast.setIgnoreMouseEvents(true)
            toast.setAlwaysOnTop(true, 'screen-saver')
            guardNavigation(toast.webContents)
            toast.once('ready-to-show', () => {
                if (!toast.isDestroyed()) toast.showInactive()
            })
            toast.on('closed', () => {
                if (current === toast) current = null
            })

            const query = toastQuery(payload)
            if (options.devServerUrl) {
                void toast.loadURL(`${options.devServerUrl}toast.html?${new URLSearchParams(query)}`)
            } else {
                void toast.loadFile(path.join(options.distPath, 'toast.html'), { query })
            }
            timer = setTimeout(close, VISIBLE_MS)
        },
        dispose: close,
    }
}
