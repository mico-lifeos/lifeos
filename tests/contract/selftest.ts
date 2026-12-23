// Runs the store contract inside a real Claude artifact, on its own collections, and leaves a report document behind.
// Build: npx vite build -c tests/contract/vite.selftest.ts ; put dist-selftest in a separate artifact, never in LifeOS itself.
import { ConflictError } from '../../src/data/backend'
import { claudeStore } from '../../src/data/claudeStore'
import { docBackend } from '../../src/data/docBackend'
import { TABLE_ORDER } from '../../src/domain/types'
import { runContract } from './contract'

const out = document.getElementById('out')!
const claude = (window as unknown as { claude: { use: (n: string) => Promise<any> } }).claude
const db = await claude.use('db')
const auth = { accounts: false, getSession: async () => ({ userId: 'owner', email: null }), onAuthChange: () => () => {}, isOwner: async () => true, signIn: async () => {}, signOut: async () => {}, sendPasswordReset: async () => {}, updatePassword: async () => {} }
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))
const started = new Date().toISOString()
const RUN = Math.random().toString(36).slice(2, 8), PREFIX = `selftest_${RUN}_` // the app may open the page twice; two runs on the same rows would (rightly) report each other's changes as conflicts

/** What src/data/claudeStore.ts and src/claude/runtime.ts rely on, asked of the real database. */
async function facts() {
  const f: Record<string, unknown> = {}, d = db.doc(`${PREFIX}facts/a`)
  await d.delete()
  const none = await d.get()
  f.readOfNothing = { exists: none.exists, ...none.metadata }
  f.updateOfNothing = await d.update({ a: 1 }).then(() => 'accepted', (e: { code: string }) => e.code)
  await d.set({ a: 1, b: 'kept', nested: { x: 1, y: 2 }, list: [1, 2] })
  let t = performance.now()
  await d.update({ a: null, nested: { y: 3 }, list: [3] })
  f.updateMs = Math.round(performance.now() - t)
  t = performance.now()
  const got = await d.get()
  f.getMs = Math.round(performance.now() - t)
  f.afterUpdate = got.data(); f.read = got.metadata
  const seen: unknown[] = [], off = d.onSnapshot((s: any) => seen.push([s.exists, s.data()?.a ?? null, s.metadata.fromCache]))
  await wait(1500); await d.update({ a: 5 }); await wait(1500); off()
  f.snapshotsOfOneDocument = seen.slice(-4)
  await d.delete()
  return f
}
/** Two independent stores on the same records: two devices. */
async function twoDevices() {
  const a = docBackend('claude', claudeStore(db, PREFIX), 'owner', auth), b = docBackend('claude', claudeStore(db, PREFIX), 'owner', auth)
  await b.list('tasks')
  const [t] = await a.insert('tasks', [{ title: 'Two devices' }])
  await b.update('tasks', t.id, { notes: 'from the other device' })
  const e = await a.update('tasks', t.id, { priority: 4 }, t.updated_at).then(() => 'overwritten', x => (x instanceof ConflictError ? `conflict, shows "${(x.current as { notes: string })?.notes}"` : String(x)))
  await b.remove('tasks', [t.id])
  const gone = await a.update('tasks', t.id, { priority: 4 }).then(() => 'brought back', x => (x instanceof ConflictError && !x.current ? 'told it is gone' : String(x)))
  return { staleEdit: e, editOfDeleted: gone }
}

/** The same database, with every call written down. */
const trace: string[] = [], short = (d: any) => (d ? `${String(d.status ?? '')} due ${d.due_date ?? '-'} v ${String(d.updated_at ?? '').slice(14, 23)}` : 'nothing')
const T0 = performance.now(), log = (s: string) => trace.push(`${Math.round(performance.now() - T0)} ${s}`)
const traced = { collection: (p: string) => { const c = db.collection(p); return { onSnapshot: (n: (s: any) => void, e: any) => c.onSnapshot((s: any) => { if (p.endsWith('tasks')) log(`snapshot ${s.docs.length} cache ${s.metadata.fromCache} pending ${s.metadata.hasPendingWrites}`); n(s) }, e) } },
  doc: (p: string) => { const d = db.doc(p), id = p.slice(-8), run = async (op: string, f: () => Promise<any>, x?: any) => { log(`${op} ${id} ${x ? short(x) : ''}`); try { const r = await f(); log(`${op} ${id} done ${r?.data ? `${r.exists} ${short(r.data())} cache ${r.metadata.fromCache}` : ''}`); return r } catch (e: any) { log(`${op} ${id} FAILED ${e?.code}`); throw e } }
    return { get: () => run('get', () => d.get()), set: (x: any) => run('set', () => d.set(x), x), update: (x: any) => run('update', () => d.update(x), x), delete: () => run('delete', () => d.delete()), onSnapshot: d.onSnapshot } } }
const b = docBackend('claude', claudeStore(traced as never, PREFIX), 'owner', auth)
out.textContent = 'running'
const known = await facts().catch(e => ({ error: String(e?.code ?? e) }))
const report = await runContract(b, trace), devices = await twoDevices().catch(e => ({ error: String(e?.code ?? e) }))
for (const t of [...TABLE_ORDER].reverse()) { const rows = await b.list(t); await b.remove(t, rows.map(r => (r as unknown as Record<string, string>)[t === 'academic_requirements' ? 'task_id' : t === 'user_settings' ? 'user_id' : 'id'])) }
const left = (await Promise.all(TABLE_ORDER.map(t => b.list(t)))).reduce((n, r) => n + r.length, 0)
const result = { run: RUN, started, finished: new Date().toISOString(), passed: report.filter(r => r.ok).length, failed: report.filter(r => !r.ok).length, left, facts: known, devices, report, agent: navigator.userAgent }
out.textContent = JSON.stringify(result, null, 1)
await db.doc(`probe/contract-${RUN}`).set(result)
