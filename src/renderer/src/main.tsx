import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { applyTheme, storedThemePreference } from './lib/theme'
import { applyZoom, storedZoom } from './lib/textSize'

// Apply stored theme class before React renders to prevent flash
applyTheme(storedThemePreference())
applyZoom(storedZoom())

// Monaco internally rejects promises when completions are cancelled (e.g. user keeps typing).
// This is harmless but pollutes the console — swallow it here.
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason?.type === 'cancelation') e.preventDefault()
})

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
