// Refuse to run inside another page's frame (clickjacking); GitHub Pages cannot send frame-ancestors.
if (window.top !== window.self) { document.documentElement.textContent = 'LifeOS cannot be shown inside another page.'; throw new Error('framed') }
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist/wght.css' // self-hosted (CSP font-src 'self'), OFL-1.1
import './styles/tokens.css'
import './styles/app.css'
import './styles/modules.css'
import App from './app/App'
import { Consent, consentId } from './app/Consent'
import { AuthGate } from './app/Auth'
import { applyLook, storedLook } from './app/prefs'
import { DataProvider, makeQueryClient } from './data/store'
import { supabaseBackend } from './data/supabaseBackend'
import { registerServiceWorker } from './app/pwa'
import type { Backend } from './data/backend'
import { ConfirmHost } from './ui/ui'

applyLook(storedLook())
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyLook(storedLook()))

async function pickBackend(): Promise<Backend | string> {
  // The demo backend exists only in dev/test builds; vite.config.ts refuses it for production.
  if (import.meta.env.VITE_DATA_BACKEND === 'memory' && import.meta.env.MODE !== 'production') {
    const { memoryBackend } = await import('./data/memoryBackend')
    return memoryBackend()
  }
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return 'LifeOS is not configured: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY are missing.'
  return supabaseBackend(url, key)
}

const root = createRoot(document.getElementById('root')!)
pickBackend().then(backend => {
  if (typeof backend === 'string') {
    root.render(<main className="auth"><p className="form-error" role="alert">{backend}</p></main>)
    return
  }
  root.render(
    <StrictMode>
      <DataProvider backend={backend} client={makeQueryClient()}>
        <AuthGate>{() => { const id = consentId(); return id ? <Consent id={id} /> : <App /> }}</AuthGate>
        <ConfirmHost />
      </DataProvider>
    </StrictMode>,
  )
})
if (import.meta.env.PROD) registerServiceWorker()
