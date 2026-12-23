// Runs the store contract inside a real Claude artifact, on its own collections, and leaves a report document behind.
// Build: npx vite build -c tests/contract/vite.selftest.ts ; put dist-selftest in a separate artifact, never in LifeOS itself.
import { claudeStore } from '../../src/data/claudeStore'
import { docBackend } from '../../src/data/docBackend'
import { TABLE_ORDER } from '../../src/domain/types'
import { runContract } from './contract'

const out = document.getElementById('out')!
const claude = (window as unknown as { claude: { use: (n: string) => Promise<any> } }).claude
const db = await claude.use('db')
const auth = { accounts: false, getSession: async () => ({ userId: 'owner', email: null }), onAuthChange: () => () => {}, isOwner: async () => true, signIn: async () => {}, signOut: async () => {}, sendPasswordReset: async () => {}, updatePassword: async () => {} }
const b = docBackend('claude', claudeStore(db, 'selftest_'), 'owner', auth)
out.textContent = 'running'
const started = new Date().toISOString(), report = await runContract(b)
for (const t of [...TABLE_ORDER].reverse()) { const rows = await b.list(t); await b.remove(t, rows.map(r => (r as unknown as Record<string, string>)[t === 'academic_requirements' ? 'task_id' : t === 'user_settings' ? 'user_id' : 'id'])) }
const left = (await Promise.all(TABLE_ORDER.map(t => b.list(t)))).reduce((n, r) => n + r.length, 0)
const result = { started, finished: new Date().toISOString(), passed: report.filter(r => r.ok).length, failed: report.filter(r => !r.ok).length, left, report, agent: navigator.userAgent }
out.textContent = JSON.stringify(result, null, 1)
await db.doc('probe/contract').set(result)
