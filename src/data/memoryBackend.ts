// Synthetic demo and end-to-end test backend: the shared document-store contract over sessionStorage.
// The website's production build never includes it (vite.config.ts refuses VITE_DATA_BACKEND=memory, and main.tsx only imports it in that mode).
// The Claude artifact uses it for "Try with sample data", in memory only.
import { KEY, TABLE_ORDER, type TableName } from '../domain/types'
import { DEFAULTS } from '../domain/defaults'
import { AuthError, type Backend, type Session } from './backend'
import { setPlatform } from '../platform'
import { demoGoogle, googleRows, wantsGoogle } from './demoGoogle'
import { seed } from './demoSeed'
import { docBackend, type Doc, type DocStore } from './docBackend'

const STORE = 'lifeos-demo-db'
const SESSION = 'lifeos-demo-session'
const DEMO_USER = '00000000-0000-4000-8000-0000000000d0'

/** `sample`: no sign-in, nothing written to the browser, no simulated latency. */
export function memoryBackend({ sample = false } = {}): Backend {
  const db = new Map<TableName, Map<string, Doc>>()
  const load = (rows: Record<string, unknown[]>) => TABLE_ORDER.forEach(t => db.set(t, new Map(((rows[t] ?? []) as Doc[]).map(r => [r[KEY[t]] as string, { ...DEFAULTS[t], ...r }]))))
  const saved = sample ? null : sessionStorage.getItem(STORE)
  const google = wantsGoogle(sample), start = () => { const rows = seed(DEMO_USER); return google ? { ...rows, ...googleRows(rows) } : rows }
  load(saved ? JSON.parse(saved) : start())
  const save = () => { if (!sample) sessionStorage.setItem(STORE, JSON.stringify(Object.fromEntries([...db].map(([t, m]) => [t, [...m.values()]])))) }
  save()

  const listeners = new Set<(e: string, s: Session | null) => void>()
  const session = (): Session | null => (sample || sessionStorage.getItem(SESSION) ? { userId: DEMO_USER, email: sample ? null : 'demo@example.test' } : null)
  const params = new URLSearchParams(location.search)
  const latency = () => (sample ? Promise.resolve() : new Promise(r => setTimeout(r, params.has('slow') ? 1200 : 60)))
  const store: DocStore = {
    async read(t) { return db.get(t)! },
    async fresh(t, k) { return db.get(t)!.get(k) ?? null },
    async put(t, k, row) { db.get(t)!.set(k, structuredClone(row)); save() },
    async remove(t, k) { db.get(t)!.delete(k); save() },
  }
  const base = docBackend('memory', store, DEMO_USER, {
    accounts: !sample,
    async getSession() { return session() },
    onAuthChange(cb) { listeners.add(cb); return () => listeners.delete(cb) },
    async signIn(email, password) {
      await latency()
      if (email !== 'demo@example.test' || password !== 'demo-password') throw new AuthError('Incorrect email or password.')
      sessionStorage.setItem(SESSION, '1')
      listeners.forEach(l => l('SIGNED_IN', session()))
    },
    async signOut() { sessionStorage.removeItem(SESSION); listeners.forEach(l => l('SIGNED_OUT', null)) },
    async sendPasswordReset() { await latency() },
    async updatePassword() { await latency() },
    async isOwner() { await new Promise(r => setTimeout(r, sample ? 0 : 50)); return session() !== null }, // a real network round trip
  })
  if (google || sample) setPlatform({ calendar: null, google: null, ...(google && demoGoogle(base, !sample)) }) // never the owner's own calendar beside made-up records
  if (sample) return base

  // Test hooks for end-to-end tests.
  ;(window as unknown as { __lifeosDemo: object }).__lifeosDemo = {
    /** Simulate another device editing a row. */
    touch(table: TableName, key: string, patch: object) {
      const row = db.get(table)!.get(key)
      if (row) db.get(table)!.set(key, { ...row, ...patch, updated_at: new Date().toISOString() })
      save()
    },
    rows: (table: TableName) => structuredClone([...db.get(table)!.values()]),
    /** Replay an auth event, e.g. the SIGNED_IN that supabase-js emits when a tab becomes visible again. */
    emitAuth: (event: string) => listeners.forEach(l => l(event, session())),
    /** Replace a table's rows (e.g. [] to simulate a brand-new account). */
    setRows(table: TableName, rows: Doc[]) { db.set(table, new Map(rows.map(r => [r[KEY[table]] as string, r]))); save() },
  }
  const guard = async () => {
    await latency()
    if (!navigator.onLine) throw new TypeError('Failed to fetch')
    if (params.get('fail') === 'write' || sessionStorage.getItem('lifeos-demo-fail') === 'write') throw new Error('The server rejected the change (simulated failure).')
  }
  return {
    ...base,
    appCode: { available: async () => params.has('connector'), create: async () => { await latency(); return 'demo0code'.repeat(7) } },
    // Synthetic connection requests: "claude", an impostor, and one already used.
    consent: {
      async details(id) {
        await latency()
        if (id === 'used') throw new Error('This request has expired or was already used. Start again from Claude.')
        return { client: 'Claude', redirectUri: id === 'claude' ? 'https://claude.ai/api/mcp/auth_callback' : 'https://claude.ai.example.test/callback' }
      },
      async decide(_id, approve) { await latency(); return `${location.pathname}#/today?connected=${approve}` },
    },
    async list(t) { await latency(); if (params.get('fail') === 'read') throw new Error('Could not reach the server (simulated).'); return base.list(t) },
    async insert(t, rows) { await guard(); return base.insert(t, rows) },
    async update(t, k, patch, expected) { await guard(); return base.update(t, k, patch, expected) },
    async remove(t, keys) { await guard(); return base.remove(t, keys) },
    async completeTask(id, next) { await guard(); return base.completeTask(id, next) },
  }
}
