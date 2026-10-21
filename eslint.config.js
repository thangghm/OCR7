import js from '@eslint/js'
import ts from '@typescript-eslint/eslint-plugin'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

const tsFiles = ['src/**/*.{ts,tsx}', 'electron/**/*.ts', 'shared/**/*.ts', 'vite.config.ts', 'vite.tauri.config.ts']

export default [
    {
        ignores: [
            '**/node_modules/**', 'dist/**', 'dist-electron/**', 'dist-tauri/**', 'src-tauri/**', 'release/**',
            'coverage/**', '.cache/**', '.vite/**',
        ],
    },
    js.configs.recommended,
    ...ts.configs['flat/recommended'].map(config => ({ ...config, files: tsFiles })),
    {
        files: ['src/**/*.{ts,tsx}'],
        languageOptions: { globals: globals.browser },
        plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
        rules: {
            ...reactHooks.configs.recommended.rules,
            'react-refresh/only-export-components': ['error', { allowConstantExport: true }],
        },
    },
    {
        files: ['electron/**/*.ts', 'shared/**/*.ts', 'vite.config.ts', 'vite.tauri.config.ts', 'eslint.config.js', 'scripts/**/*.{cjs,mjs}', 'tests/**/*.mjs'],
        languageOptions: { globals: globals.node },
    },
    {
        // A plain browser script that runs before the app loads.
        files: ['public/**/*.js'],
        languageOptions: { sourceType: 'script', globals: globals.browser },
    },
    { linterOptions: { reportUnusedDisableDirectives: 'error' } },
]
