/**
 * React Application Entry Point
 * 
 * Mounts the React application to the DOM.
 */

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'

console.log('[Renderer] main.tsx: Initializing React application')

const container = document.getElementById('root')

if (!container) {
    console.error('[Renderer] main.tsx: Root element not found!')
    throw new Error('Root element not found')
}

console.log('[Renderer] main.tsx: Mounting React app to DOM')

createRoot(container).render(
    <StrictMode>
        <App />
    </StrictMode>,
)
