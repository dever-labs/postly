import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import type { Plugin } from 'vite'

// index.html carries a strict CSP for the packaged renderer (file://). Dev drops it: Vite HMR
// needs inline scripts and a websocket that the policy intentionally forbids.
const devWithoutCsp = (): Plugin => ({
  name: 'postly-dev-without-csp',
  apply: 'serve',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html.replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/, ''),
  },
})

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@main': path.resolve('src/main') } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    plugins: [tailwindcss(), react(), devWithoutCsp()],
    resolve: { alias: { '@': path.resolve('src/renderer/src') } }
  }
})
