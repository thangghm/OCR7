import type { WebContents } from 'electron'

export type GuardedWebContents = Pick<WebContents, 'on' | 'getURL' | 'setWindowOpenHandler'>

/**
 * App pages never leave their own document. A file dropped outside the renderer's drop handling
 * would otherwise navigate the window to it, and the new page would keep the preload bridge.
 * Reloading the current page stays allowed for development.
 */
export function guardNavigation(contents: GuardedWebContents): void {
    contents.on('will-navigate', (event, url) => {
        if (url === contents.getURL()) return
        event.preventDefault()
        console.warn('[Main] guardNavigation: navigation blocked')
    })
    contents.setWindowOpenHandler(() => {
        console.warn('[Main] guardNavigation: window open blocked')
        return { action: 'deny' }
    })
}
