import type { IpcRenderer, IpcRendererEvent } from 'electron'

export type Unsubscribe = () => void

/** Registers one IPC listener and returns a disposer for that exact listener. */
export function subscribeToIpc<T>(
    source: Pick<IpcRenderer, 'on' | 'removeListener'>,
    channel: string,
    callback: (payload: T) => void
): Unsubscribe {
    const listener = (_event: IpcRendererEvent, payload: T) => callback(payload)
    source.on(channel, listener)

    let subscribed = true
    return () => {
        if (!subscribed) return
        subscribed = false
        source.removeListener(channel, listener)
    }
}
