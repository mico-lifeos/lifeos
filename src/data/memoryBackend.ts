// Development / end-to-end test backend with SYNTHETIC data only. Never included in a production build
// (vite.config.ts refuses VITE_DATA_BACKEND=memory for production, and main.ts only imports it in that mode).
// It mirrors the database contract the app relies on: defaults, updated_at conflict checks, cascades,
// and idempotent complete_task. Data lives in sessionStorage so a page refresh keeps it within the tab.
import { KEY, TABLE_ORDER, type TableName } from '../domain/types'
import { AuthError, ConflictError, type Backend, type Row, type Session } from './backend'
import { seed } from './demoSeed'
import { DEFAULTS } from '../domain/defaults'

const STORE = 'lifeos-demo-db'
const SESSION = 'lifeos-demo-session'
const DEMO_USER = '00000000-0000-4000-8000-0000000000d0'
type DB = { [T in TableName]: Row<T>[] }

const now = () => new Date().toISOString()
// Foreign keys the app depends on: [child table, column, parent table, on delete]
const FKS: [TableName, string, TableName, 'cascade' | 'null'][] = [
  ['subjects', 'term_id', 'terms', 'null'], ['grading_categories', 'subject_id', 'subjects', 'cascade'],
  ['study_topics', 'subject_id', 'subjects', 'cascade'], ['projects', 'category_id', 'categories', 'null'],
  ['projects', 'subject_id', 'subjects', 'null'], ['milestones', 'project_id', 'projects', 'cascade'],
  ['tasks', 'category_id', 'categories', 'null'], ['tasks', 'project_id', 'projects', 'null'], ['tasks', 'subject_id', 'subjects', 'null'],
  ['tasks', 'topic_id', 'study_topics', 'null'], ['tasks', 'parent_id', 'tasks', 'cascade'],
  ['academic_requirements', 'task_id', 'tasks', 'cascade'], ['assessments', 'subject_id', 'subjects', 'cascade'],
  ['assessments', 'category_id', 'grading_categories', 'null'], ['assessments', 'task_id', 'tasks', 'null'],
  ['events', 'category_id', 'categories', 'null'], ['events', 'subject_id', 'subjects', 'null'],
]

export function memoryBackend(): Backend {
  const empty = () => Object.fromEntries(TABLE_ORDER.map(t => [t, []])) as unknown as DB
  const load = (): DB => {
    const raw = sessionStorage.getItem(STORE)
    if (raw) return { ...empty(), ...JSON.parse(raw) }
    const db = empty()
    for (const [t, rows] of Object.entries(seed(DEMO_USER))) (db as Record<string, unknown[]>)[t] = rows
    return db
  }
  let db = load()
  const save = () => sessionStorage.setItem(STORE, JSON.stringify(db))
  save()
  const listeners = new Set<(e: string, s: Session | null) => void>()
  const session = (): Session | null => (sessionStorage.getItem(SESSION) ? { userId: DEMO_USER, email: 'demo@example.test' } : null)
  const params = new URLSearchParams(location.search)
  const latency = () => new Promise(r => setTimeout(r, params.has('slow') ? 1200 : 60))
  const failWrites = () => params.get('fail') === 'write' || sessionStorage.getItem('lifeos-demo-fail') === 'write'
  const writeGuard = async () => {
    await latency()
    if (!navigator.onLine) throw new TypeError('Failed to fetch')
    if (failWrites()) throw new Error('The server rejected the change (simulated failure).')
  }

  // Test hooks for end-to-end tests (demo backend only).
  ;(window as unknown as { __lifeosDemo: object }).__lifeosDemo = {
    /** Simulate another device editing a row. */
    touch(table: TableName, key: string, patch: object) {
      const row = (db[table] as unknown as Record<string, unknown>[]).find(r => r[KEY[table]] === key)
      if (row) Object.assign(row, patch, { updated_at: now() })
      save()
    },
    rows: (table: TableName) => structuredClone(db[table]),
    /** Replay an auth event, e.g. the SIGNED_IN that supabase-js emits when a tab becomes visible again. */
    emitAuth: (event: string) => listeners.forEach(l => l(event, session())),
    /** Replace a table's rows (e.g. [] to simulate a brand-new account). */
    setRows(table: TableName, rows: unknown[]) { (db as Record<string, unknown[]>)[table] = rows; save() },
  }

  function removeCascade(table: TableName, keys: Set<string>) {
    ;(db as Record<string, unknown[]>)[table] = (db[table] as unknown as Record<string, unknown>[]).filter(r => !keys.has(r[KEY[table]] as string))
    for (const [child, col, parent, mode] of FKS) {
      if (parent !== table) continue
      const rows = db[child] as unknown as Record<string, unknown>[]
      if (mode === 'null') rows.forEach(r => { if (keys.has(r[col] as string)) { r[col] = null; r.updated_at = now() } })
      else {
        const gone = new Set(rows.filter(r => keys.has(r[col] as string)).map(r => r[KEY[child]] as string))
        if (gone.size) removeCascade(child, gone)
      }
    }
  }

  return {
    kind: 'memory',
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
    async isOwner() { await new Promise(r => setTimeout(r, 50)); return session() !== null }, // a real network round trip
    async list(table) { await latency(); if (params.get('fail') === 'read') throw new Error('Could not reach the server (simulated).'); return structuredClone(db[table]) },
    async insert<T extends TableName>(table: T, rows: Partial<Row<T>>[]) {
      await writeGuard()
      const out = rows.map(r => {
        const supplied = (r as Record<string, unknown>).user_id
        if (supplied !== undefined && supplied !== DEMO_USER) throw Object.assign(new Error('new row violates row-level security policy'), { code: '42501' })
        const key = KEY[table]
        const row = { ...DEFAULTS[table], [key]: crypto.randomUUID(), ...r, user_id: DEMO_USER, created_at: now(), updated_at: now() } as Row<T>
        if ((db[table] as unknown as Record<string, unknown>[]).some(x => x[key] === (row as unknown as Record<string, unknown>)[key])) {
          throw Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' })
        }
        return row
      })
      ;(db[table] as Row<T>[]).push(...out)
      save()
      return structuredClone(out)
    },
    async update<T extends TableName>(table: T, key: string, patch: Partial<Row<T>>, expected?: string) {
      await writeGuard()
      const row = (db[table] as unknown as Record<string, unknown>[]).find(r => r[KEY[table]] === key)
      if (!row || (expected && row.updated_at !== expected)) throw new ConflictError(row ? structuredClone(row) : null)
      const { user_id: _u, created_at: _c, ...safe } = patch as Record<string, unknown>
      Object.assign(row, safe, { updated_at: now() })
      save()
      return structuredClone(row) as unknown as Row<T>
    },
    async remove(table, keys) { await writeGuard(); removeCascade(table, new Set(keys)); save() },
    async completeTask(id, next) {
      await writeGuard()
      const t = db.tasks.find(r => r.id === id)
      if (!t) throw new Error('task not found')
      if (t.status === 'completed') return { task: structuredClone(t), next: null, changed: false }
      Object.assign(t, { status: 'completed', completed_at: now(), updated_at: now(), series_id: t.recurrence ? (t.series_id ?? t.id) : t.series_id })
      let n: Row<'tasks'> | null = null
      if (t.recurrence && next) {
        const nx = next as Record<string, string>
        const day = nx.due_date ?? nx.due_at?.slice(0, 10)
        const dup = db.tasks.some(r => r.series_id === t.series_id && (r.due_date ?? r.due_at?.slice(0, 10)) === day)
        if (!dup) {
          n = { ...t, ...DEFAULTS.tasks, kind: t.kind, title: t.title, notes: t.notes, priority: t.priority, category_id: t.category_id,
            project_id: t.project_id, subject_id: t.subject_id, topic_id: t.topic_id, estimate_min: t.estimate_min, recurrence: t.recurrence,
            series_id: t.series_id, links: t.links, sort_order: t.sort_order, id: nx.id ?? crypto.randomUUID(), status: 'todo',
            due_date: nx.due_date ?? null, due_at: nx.due_at ?? null, scheduled_start: nx.scheduled_start ?? null,
            scheduled_end: nx.scheduled_end ?? null, completed_at: null, created_at: now(), updated_at: now() }
          db.tasks.push(n)
        }
      }
      save()
      return { task: structuredClone(t), next: n && structuredClone(n), changed: true, next_skipped: !!(t.recurrence && next && !n) }
    },
  }
}
