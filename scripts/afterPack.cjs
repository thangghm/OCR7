const path = require('path')
const { execFileSync } = require('child_process')
const packageMetadata = require('../package.json')

function windowsVersion(version) {
    const parts = version.split('.')
    if (parts.length < 3 || parts.length > 4 || parts.some(part => !/^\d+$/.test(part))) {
        throw new Error(`Invalid package version for Windows metadata: ${version}`)
    }
    return [...parts, ...Array(4 - parts.length).fill('0')].join('.')
}

exports.windowsVersion = windowsVersion

// Packaging edits Info.plist and adds resources, which invalidates the Electron binary's ad-hoc
// signature. Apple Silicon refuses to launch an app whose signature does not match, so the bundle is
// re-signed ad hoc. There is no Developer ID, so Gatekeeper still treats the app as unidentified.
function adHocSignMacApp(context) {
    const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`)
    console.log('[afterPack] Ad-hoc signing macOS app')
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' })
    execFileSync('codesign', ['--verify', '--deep', '--strict', appPath], { stdio: 'inherit' })
    console.log('[afterPack] macOS app signature verified')
}

exports.default = async function (context) {
    if (context.electronPlatformName === 'darwin') {
        adHocSignMacApp(context)
        return
    }
    if (context.electronPlatformName !== 'win32') {
        console.log('[afterPack] Skipping — not a Windows or macOS build')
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
