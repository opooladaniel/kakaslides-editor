import React from 'react'
import ReactDOM from 'react-dom/client'
// Bundled locally so the app (and exports) look identical offline and on every machine.
// The canvas renderer loads the exact glyph slices it needs via document.fonts.load().
import '@fontsource/ibm-plex-sans/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-500.css'
import '@fontsource/ibm-plex-sans/latin-600.css'
import '@fontsource/shippori-mincho/600.css'
import '@fontsource/shippori-mincho/700.css'
// Fonts from kakaslides.com
import '@fontsource/yuji-mai/400.css'
import '@fontsource/charm/400.css'
import '@fontsource/charm/700.css'
import '@fontsource/silkscreen/400.css'
import '@fontsource/handjet/400.css'
import '@fontsource/handjet/600.css'
import '@fontsource/noto-serif-display/600.css'
import '@fontsource/noto-serif-display/700.css'
import App from './App'
import './assets/main.css'
import './assets/themes.css'
import { ErrorBoundary } from './components/ErrorBoundary'
import { installCrashLog } from './utils/crashLog'

installCrashLog()

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)
