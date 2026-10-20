import { BrowserWindow, screen } from 'electron'
import path from 'node:path'
import { clampPercent, isToastPending, sanitizeToast, toastQuery } from '../shared/toast'
import type { ToastPayload } from '../shared/toast'
import { guardNavigation } from './navigationGuard'

const WIDTH = 290
const HEIGHT = 36
const MARGIN = 16
const VISIBLE_MS = 2200
/** A pending notice that never gets an answer (for example a crashed renderer) still goes away. */
const PENDING_LIMIT_MS = 5 * 60 * 1000

interface ToasterOptions {
    isMac: boolean
    /** Vite dev server URL (with trailing slash) while developing; undefined in a packaged app. */
    devServerUrl?: string
    distPath: string
}

export interface Toaster {
    /** Shows a notice, reusing the window that is already open so the corner does not flicker. */
    show(payload: ToastPayload): void
    /** Moves the bar of a "working" notice; ignored when the notice is something else. */
    progress(percent: number): void
    /** Hides the notice while the screen is being grabbed so it is not part of the picture; the next show() brings it back. */
    conceal(): void
    /** Closes a notice that is still waiting for an outcome; finished notices fade out by themselves. */
    dismissPending(): void
    dispose(): void
}

/**
 * A small notice in the corner of the display the pointer is on. It never takes focus or mouse input,
 * so it cannot interrupt whatever the user is doing in another application.
 */
export function createToaster(options: ToasterOptions): Toaster {
    let current: BrowserWindow | null = null
    let currentKind: ToastPayload['kind'] | null = null
    let loaded = false
    let paintable = false
    let latest: ToastPayload | null = null
    let concealed = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const alive = () => current !== null && !current.isDestroyed()

    const close = () => {
        if (timer) clearTimeout(timer)
        timer = null
        const window = current
        current = null
        currentKind = null
        loaded = false
        paintable = false
        latest = null
        concealed = false
        if (window && !window.isDestroyed()) window.close()
    }

    const arm = (kind: ToastPayload['kind']) => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(close, isToastPending(kind) ? PENDING_LIMIT_MS : VISIBLE_MS)
    }

    /** Only a sanitized payload is ever serialized into the page, never free text. */
    const apply = (payload: ToastPayload) => {
        latest = payload
        if (!alive() || !loaded) return
        void current!.webContents
            .executeJavaScript(`window.__setToast && window.__setToast(${JSON.stringify(payload)})`)
            .catch(() => undefined)
    }

    const open = (payload: ToastPayload) => {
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
        loaded = false
        paintable = false
        latest = payload
        toast.setIgnoreMouseEvents(true)
        toast.setAlwaysOnTop(true, 'screen-saver')
        guardNavigation(toast.webContents)
        toast.once('ready-to-show', () => {
            paintable = true
            if (!toast.isDestroyed() && !concealed) toast.showInactive()
        })
        toast.webContents.once('did-finish-load', () => {
            if (current !== toast) return
            loaded = true
            // Updates that arrived while the page was loading.
            if (latest) apply(latest)
        })
        toast.on('closed', () => {
            if (current === toast) {
                current = null
                currentKind = null
                loaded = false
                paintable = false
            }
        })

        const query = toastQuery(payload)
        if (options.devServerUrl) {
            void toast.loadURL(`${options.devServerUrl}toast.html?${new URLSearchParams(query)}`)
        } else {
            void toast.loadFile(path.join(options.distPath, 'toast.html'), { query })
        }
    }

    return {
        show(payload) {
            const safe = sanitizeToast(payload)
            if (!safe) return
            currentKind = safe.kind
            concealed = false
            if (alive()) {
                apply(safe)
                if (paintable) current!.showInactive()
            } else {
                open(safe)
            }
            arm(safe.kind)
        },
        progress(percent) {
            if (currentKind !== 'working') return
            apply({ kind: 'working', percent: clampPercent(percent) })
        },
        conceal() {
            concealed = true
            if (alive()) current!.hide()
        },
        dismissPending() {
            if (currentKind && isToastPending(currentKind)) close()
        },
        dispose: close,
    }
}
