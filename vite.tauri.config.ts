import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { readFileSync } from 'fs'

const { version } = JSON.parse(readFileSync(path.resolve(__dirname, 'package.json'), 'utf8')) as { version: string }

// The renderer build for Tauri: the same pages as the Electron build, without the Electron plugins.
export default defineConfig({
    plugins: [react()],
    define: {
        __APP_VERSION__: JSON.stringify(version)
    },
    resolve: {
        alias: {
            '@': path.resolve(__dirname, './src')
        }
    },
    clearScreen: false,
    server: {
        port: 5174,
        strictPort: true
    },
    build: {
        outDir: 'dist-tauri',
        rollupOptions: {
            input: {
                main: 'index.html',
                overlay: 'overlay.html',
                toast: 'toast.html'
            }
        }
    }
})
