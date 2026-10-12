const path = require('path')

exports.default = async function (context) {
    // Only run on Windows builds
    if (context.electronPlatformName !== 'win32') {
        console.log('[afterPack] Skipping — not a Windows build')
        return
    }

    const exePath = path.join(context.appOutDir, 'OCR7.exe')

    console.log('[afterPack] Patching version info for', exePath)

    try {
        const { rcedit } = require('rcedit')

        await rcedit(exePath, {
            'version-string': {
                FileDescription: 'OCR7 Desktop Application',
                ProductName: 'OCR7',
                CompanyName: 'Nodehub.studio',
                LegalCopyright: 'Copyright (C) 2025 Nodehub.studio',
                OriginalFilename: 'OCR7.exe',
                InternalName: 'OCR7',
            },
            'file-version': '1.0.5.0',
            'product-version': '1.0.5.0',
        })

        console.log('[afterPack] Version info patched successfully')

        // Patch application icon
        const iconPath = path.join(__dirname, '..', 'imgs', 'icon.ico')
        console.log('[afterPack] Patching icon for', exePath)
        await rcedit(exePath, { icon: iconPath })
        console.log('[afterPack] Icon patched successfully')
    } catch (err) {
        console.error('[afterPack] Failed to patch version info:', err)
        // Do not throw — allow build to continue even if patch fails
    }
}
