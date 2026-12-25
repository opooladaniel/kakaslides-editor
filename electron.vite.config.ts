import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

/**
 * Content-Security-Policy for the packaged app: only bundled code, local media (media://),
 * data/blob URLs. No remote hosts. Added at build time only, so the dev server keeps working.
 */
function productionCsp(): Plugin {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' media: data: blob:",
    "media-src 'self' media: blob:",
    "connect-src 'self' media:",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'"
  ].join('; ')
  return {
    name: 'kakaslides-production-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`)
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react(), productionCsp()]
  }
})
