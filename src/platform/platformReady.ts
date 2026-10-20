/**
 * Resolves once `window.electron` is available. Electron's preload provides it before any page
 * script runs; the Tauri build installs its bridge here, loaded only when running inside Tauri.
 */
export async function whenPlatformReady(): Promise<void> {
    if (!('__TAURI_INTERNALS__' in window)) return
    const { installTauriBridge } = await import('./tauriBridge')
    await installTauriBridge()
}
