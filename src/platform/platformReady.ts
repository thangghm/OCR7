/**
 * Resolves once `window.ocr7` is available: the Tauri bridge is installed here. Outside Tauri, as in
 * a plain browser during UI work, there is no platform and the page loads without it.
 */
export async function whenPlatformReady(): Promise<void> {
    if (!('__TAURI_INTERNALS__' in window)) return
    const { installTauriBridge } = await import('./tauriBridge')
    await installTauriBridge()
}
