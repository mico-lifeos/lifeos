// Entry for LifeOS as a private Claude artifact: same app, stored in the artifact's own database, no sign-in screen.
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist/wght.css'
import './styles/tokens.css'
import './styles/app.css'
import './styles/modules.css'
import App from './app/App'
import { AuthGate } from './app/Auth'
import { applyLook, storedLook } from './app/prefs'
import { connectHost } from './claude/runtime'
import { claudeStore } from './data/claudeStore'
import { docBackend } from './data/docBackend'
import { DataProvider, makeQueryClient } from './data/store'
import type { Backend } from './data/backend'
import { linkedBackend } from './data/linkedBackend'
import { platform, session } from './platform'
import { ConfirmHost, Loading } from './ui/ui'

const relook = () => applyLook(storedLook())
relook()
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', relook)
new MutationObserver(relook).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }) // the viewer's theme

const root = createRoot(document.getElementById('root')!)
const show = (n: ReactNode) => root.render(<StrictMode>{n}</StrictMode>)
const SAMPLE = 'lifeos.sample'
const startSample = () => { session.set(SAMPLE, '1'); location.reload() }

function Message({ title, children, retry }: { title: string; children: ReactNode; retry?: boolean }) {
  return <main className="auth"><div className="card auth-card" role="alert"><div className="brand"><span className="brand-mark" aria-hidden="true" /><span>LifeOS</span></div>
    <h1 className="small" style={{ textAlign: 'center', fontWeight: 600 }}>{title}</h1><p className="small muted">{children}</p>
    {retry && <button className="btn btn-primary" onClick={() => location.reload()}>Reload</button>}<button className="btn btn-ghost" onClick={startSample}>Look around with sample data</button></div></main>
}

async function boot() {
  show(<div className="auth"><Loading label="Opening LifeOS" /></div>)
  const slow = setTimeout(() => show(<Message title="Still waiting for Claude" retry>Claude has not opened LifeOS’s storage yet. It keeps trying; check your connection if this stays.</Message>), 12_000)
  let store: ReturnType<typeof claudeStore> | null = null, moved = false
  const onMoved = (to: 'linked' | 'local') => {
    moved = true
    store?.close('LifeOS keeps its records somewhere else now. Reload this window. Your change was not saved.')
    show(<Message title="Your records have moved" retry>{to === 'linked' ? 'LifeOS was connected to the website’s records in another window or on another device.' : 'LifeOS went back to Claude storage in another window or on another device.'} Reload to continue there. Nothing was lost.</Message>)
  }
  const host = await connectHost(() => dispatchEvent(new Event('lifeos:capture')), onMoved).finally(() => clearTimeout(slow))
  let backend: Backend
  if (session.get(SAMPLE)) backend = (await import('./data/memoryBackend')).memoryBackend({ sample: true })
  else if (!host.db) return show(<Message title="Storage is not available here" retry>Open LifeOS on claude.ai in a browser or in Claude Desktop while signed in. This view cannot save data, so nothing is shown.</Message>)
  else if (!host.isOwner) return show(<Message title="This LifeOS belongs to someone else">Its records are private to its owner. You can still look around with made-up data.</Message>)
  else {
    const owner = { userId: 'owner', email: null }
    const none = async () => { throw new Error('There is no separate LifeOS account inside Claude.') }
    const auth = { accounts: false, getSession: async () => owner, onAuthChange: () => () => {}, isOwner: async () => true, signIn: none, signOut: none, sendPasswordReset: none, updatePassword: none }
    const { link } = platform()
    // Once linked, records live on the website's database only. Falling back to the old copy here would split them in two.
    if (host.mode === 'linked' && !link) return show(<Message title="Your records are on the LifeOS website" retry>This artifact reads them through the LifeOS connector, which is not available here. Reconnect it in Claude’s connector settings, or use the website.</Message>)
    backend = host.mode === 'linked' ? linkedBackend(link!.call, host.code, auth) : docBackend('claude', (store = claudeStore(host.db)), owner.userId, auth)
  }
  if (moved) return
  show(<DataProvider backend={backend} client={makeQueryClient()}><AuthGate>{() => <App />}</AuthGate><ConfirmHost /></DataProvider>)
}
boot().catch(() => show(<Message title="LifeOS could not start" retry>Reload the page. Your data is safe: nothing was changed.</Message>))
