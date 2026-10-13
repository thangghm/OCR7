const path = require('path')
const packageMetadata = require('../package.json')

function windowsVersion(version) {
    const parts = version.split('.')
    if (parts.length < 3 || parts.length > 4 || parts.some(part => !/^\d+$/.test(part))) {
        throw new Error(`Invalid package version for Windows metadata: ${version}`)
    }
    return [...parts, ...Array(4 - parts.length).fill('0')].join('.')
}

exports.windowsVersion = windowsVersion

exports.default = async function (context) {
    // Only run on Windows builds
    if (context.electronPlatformName !== 'win32') {
        console.log('[afterPack] Skipping — not a Windows build')
        return
    }

    const exePath = path.join(context.appOutDir, 'OCR7.exe')

    const version = windowsVersion(packageMetadata.version)
    const iconPath = path.join(__dirname, '..', 'imgs', 'icon.ico')
    const { rcedit } = require('rcedit')

    console.log('[afterPack] Patching Windows metadata', { version })
    await rcedit(exePath, {
        'version-string': {
            FileDescription: 'OCR7 Desktop Application',
            ProductName: 'OCR7',
            CompanyName: 'Nodehub.studio',
            LegalCopyright: `Copyright (C) ${new Date().getUTCFullYear()} Nodehub.studio`,
            OriginalFilename: 'OCR7.exe',
            InternalName: 'OCR7',
        },
        'file-version': version,
        'product-version': version,
        icon: iconPath,
    })
    console.log('[afterPack] Windows metadata patched successfully', { version })
}
