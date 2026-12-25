// The database contract on top of a plain document store (one document per row): the demo's sessionStorage and the
// Claude artifact's database. It enforces what Postgres enforces on the website, so rows written here can always be
// moved to Supabase: column defaults, row validation, unique keys, foreign-key cascades, conflict checks on updated_at,
// and idempotent completion of repeating tasks.
// Lists come from the store's live copy. Every change to an existing row first asks storage for that row as it is now, because the
// live copy of a device that slept is old, and checking an edit against it would let the edit replace newer work.
import { DEFAULTS } from '../domain/defaults'
import { FOREIGN_KEYS, KEY, type TableName } from '../domain/types'
import { ConflictError, type Backend, type CompleteResult, type Damaged, type Row } from './backend'
import { UNIQUE, rowProblem } from './portability'

export type Doc = Record<string, unknown>
export interface DocStore {
  /** Resolves with the rows of a table, or rejects when storage has never answered. */
  read(table: TableName): Promise<Map<string, Doc>>
  /** One row as storage has it now (not a cached copy); null when it does not exist. */
  fresh(table: TableName, key: string): Promise<Doc | null>
  /** Writes a whole row. */
  put(table: TableName, key: string, row: Doc): Promise<void>
  /** Writes some fields of an existing row (`row` is the full result). Rejects with a ConflictError when the row is gone. */
  patch?(table: TableName, key: string, fields: Doc, row: Doc): Promise<void>
  remove(table: TableName, key: string): Promise<void>
  /** Calls back when a table changed outside this page (another device, another tab). */
  onChange?(cb: (table: TableName) => void): () => void
}

/** JSON with sorted keys: stores may return nested objects with their keys in another order. */
export const canonical = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x))

const coded = (message: string, code: string) => Object.assign(new Error(message), { code })
/** Always later than the version it replaces, even within one millisecond. */
const stamp = (after?: unknown) => { const n = Date.now(), p = typeof after === 'string' ? Date.parse(after) : 0; return new Date(n > p ? n : p + 1).toISOString() }
const EPOCH = '1970-01-01T00:00:00.000Z'
const dayOf = (r: Doc) => (r.due_date as string | null) ?? (r.due_at as string | null)?.slice(0, 10)
/** A row from an older version may miss a column. */
const full = (table: TableName, key: string, r: Doc): Doc => ({ ...DEFAULTS[table], [KEY[table]]: key, created_at: EPOCH, updated_at: EPOCH, ...r })
/** Up to this many inserted rows are looked up one by one first; larger sets are imports, which have just read every table. */
const LOOKUP = 25

export function docBackend(kind: Backend['kind'], store: DocStore, owner: string, auth: Omit<Backend, 'kind' | 'list' | 'insert' | 'update' | 'remove' | 'completeTask' | 'onChange' | 'damaged' | 'refuses'>): Backend {
  const verdicts = new WeakMap<Doc, string | null>() // rows are replaced, never edited, so one check per version is enough
  const damaged = new Map<TableName, Damaged[]>()
  const now = async (table: TableName, key: string) => { const r = await store.fresh(table, key); return r && full(table, key, r) }
  const change = (table: TableName, key: string, fields: Doc, row: Doc) => (store.patch ?? ((t, k, _f, r) => store.put(t, k, r)))(table, key, fields, row)
  async function check(table: TableName, row: Doc) {
    const problem = rowProblem(table, row)
    if (problem) throw coded(problem, '23514')
    if (table === 'tasks' && row.series_id && dayOf(row)) {
      for (const [k, r] of await store.read('tasks')) if (k !== row.id && r.series_id === row.series_id && dayOf(r) === dayOf(row)) throw coded('This repeating task already has an occurrence on that date.', '23505')
    }
    if (table === 'habit_logs') for (const [k, r] of await store.read(table)) if (k !== row.id && r.habit_id === row.habit_id && r.log_date === row.log_date) throw coded('Already logged for that day.', '23505')
    if (table === 'money_budgets') for (const [k, r] of await store.read(table)) if (k !== row.id && r.category === row.category) throw coded('This category already has a limit.', '23505')
    const same = UNIQUE[table]
    if (same) for (const [k, r] of await store.read(table)) if (k !== row.id && same.every(c => r[c] === row[c])) throw coded('This is already here.', '23505')
    if (table === 'focus_sessions' && !row.ended_at) for (const [k, r] of await store.read(table)) if (k !== row.id && !r.ended_at) throw coded('A focus session is already running.', '23505')
  }

  // The rows themselves go first, then what belongs to them. If storage stops answering in between, what was asked for is gone and only
  // unreachable leftovers remain (Settings lists them). The other order could take the children of a row that then stays.
  async function removeRows(table: TableName, keys: Set<string>) {
    const linked = await Promise.all(FOREIGN_KEYS.filter(([, , parent]) => parent === table).map(async ([child, col, , mode]) =>
      ({ child, col, mode, keys: [...(await store.read(child)).entries()].filter(([, r]) => keys.has(r[col] as string)).map(([k]) => k) })))
    await Promise.all([...keys].map(k => store.remove(table, k)))
    for (const l of linked) {
      if (!l.keys.length) continue
      if (l.mode === 'cascade') await removeRows(l.child, new Set(l.keys))
      else await Promise.all(l.keys.map(async k => { const r = await now(l.child, k); if (r && keys.has(r[l.col] as string)) { const f = { [l.col]: null, updated_at: stamp(r.updated_at) }; await change(l.child, k, f, { ...r, ...f }) } }))
    }
  }

  return {
    kind,
    ...auth,
    onChange: store.onChange?.bind(store),
    // Checked on the way out too: a row from an older version may miss a column (filled in), and one that cannot be read is
    // left out and reported instead of breaking every page that touches it.
    async list<T extends TableName>(table: T) {
      const out: Doc[] = [], bad: Damaged[] = []
      for (const [k, r] of await store.read(table)) {
        const row = full(table, k, r)
        let problem = verdicts.get(r)
        if (problem === undefined) verdicts.set(r, (problem = rowProblem(table, row)))
        if (problem) bad.push({ table, key: k, problem, row: structuredClone(r) })
        else out.push(structuredClone(row))
      }
      damaged.set(table, bad)
      return out as unknown as Row<T>[]
    },
    damaged: () => [...damaged.values()].flat(),
    async insert<T extends TableName>(table: T, rows: Partial<Row<T>>[]) {
      const pk = KEY[table]
      const have = rows.length > LOOKUP ? await store.read(table)
        : new Map(await Promise.all((rows as Doc[]).filter(r => r[pk]).map(async r => [r[pk], await store.fresh(table, r[pk] as string)] as [string, Doc | null])))
      const out: Doc[] = [], fresh: Doc[] = []
      for (const r of rows as Doc[]) {
        if (r.user_id !== undefined && r.user_id !== owner) throw coded('new row violates row-level security policy', '42501')
        const at = stamp()
        const row: Doc = { ...DEFAULTS[table], [pk]: crypto.randomUUID(), ...r, user_id: owner, created_at: at, updated_at: at }
        const old = have.get(row[pk] as string)
        if (old) {
          // The same insert sent again after a lost reply is a success, not a duplicate.
          const same = Object.keys(row).every(k => k === 'created_at' || k === 'updated_at' || canonical(old[k] ?? null) === canonical(row[k] ?? null))
          if (!same) throw coded('duplicate key value violates unique constraint', '23505')
          out.push(old)
          continue
        }
        await check(table, row)
        out.push(row); fresh.push(row)
      }
      await Promise.all(fresh.map(r => store.put(table, r[pk] as string, r)))
      return structuredClone(out) as unknown as Row<T>[]
    },
    async update<T extends TableName>(table: T, key: string, patch: Partial<Row<T>>, expected?: string) {
      const row = await now(table, key)
      if (!row || (expected && row.updated_at !== expected)) throw new ConflictError(row && structuredClone(row))
      const { user_id: _u, created_at: _c, ...safe } = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Doc // as JSON does on the way to Supabase
      const fields = { ...safe, updated_at: stamp(row.updated_at) }, next = { ...row, ...fields }
      await check(table, next)
      await change(table, key, fields, next)
      return structuredClone(next) as unknown as Row<T>
    },
    async remove(table, keys) { if (keys.length) await removeRows(table, new Set(keys)) },
    async completeTask(id, next): Promise<CompleteResult> {
      const t = await now('tasks', id) as unknown as Row<'tasks'> | null
      if (!t) throw coded('task not found', 'P0002')
      if (t.status === 'completed') return { task: structuredClone(t), next: null, changed: false }
      const series = t.recurrence ? (t.series_id ?? t.id) : t.series_id
      const fields = { status: 'completed' as const, completed_at: stamp(), series_id: series, updated_at: stamp(t.updated_at) }
      let created: Row<'tasks'> | null = null
      if (t.recurrence && next) {
        const n = next as Doc
        const row = { ...DEFAULTS.tasks, ...t, id: (n.id as string) ?? crypto.randomUUID(), status: 'todo' as const, series_id: series, parent_id: null, focus_date: null,
          due_date: n.due_date ?? null, due_at: n.due_at ?? null, scheduled_start: n.scheduled_start ?? null, scheduled_end: n.scheduled_end ?? null,
          completed_at: null, created_at: stamp(), updated_at: stamp() } as Row<'tasks'>
        const taken = !!await store.fresh('tasks', row.id) || [...(await store.read('tasks')).entries()].some(([k, r]) => k !== id && r.series_id === series && dayOf(r) === dayOf(row as unknown as Doc))
        if (!taken) { // the next occurrence first: a dropped connection can leave an extra copy, never a lost series
          await store.put('tasks', row.id, row as unknown as Doc)
          created = row
        }
      }
      const done = { ...t, ...fields }
      await change('tasks', id, fields, done as unknown as Doc)
      return { task: structuredClone(done), next: created && structuredClone(created), changed: true, next_skipped: !!(t.recurrence && next && !created) }
    },
  }
}
