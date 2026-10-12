import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'
import renderer from 'vite-plugin-electron-renderer'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [
        react(),
        electron([
            {
                // Main process entry point
                entry: 'electron/main.ts',
                vite: {
                    build: {
                        outDir: 'dist-electron',
                        rollupOptions: {
                            external: ['electron']
                        }
                    }
                }
            },
            {
                // Preload script
                entry: 'electron/preload.ts',
                onstart(options) {
                    // Notify the Renderer process to reload the page when the Preload scripts build is complete
                    options.reload()
                },
                vite: {
                    build: {
                        outDir: 'dist-electron',
                        lib: {
                            entry: 'electron/preload.ts',
                            formats: ['cjs']
                        },
                        rollupOptions: {
                            external: ['electron'],
                            output: {
                                entryFileNames: 'preload.js'
                            }
                        }
                    }
                }
            }
        ]),
        renderer()
    ],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, './src')
        }
    },
    build: {
        outDir: 'dist',
        rollupOptions: {
            input: {
                main: 'index.html',
                overlay: 'overlay.html'
            }
        }
    }
})
