// Server state. Supabase is authoritative; this layer caches per table with TanStack Query.
// Writes are optimistic: the cache changes at once, the server confirms, and a failure rolls the cache back
// with a visible error. Nothing is reported as saved until the server confirms it.
// Updates carry the row's updated_at; a row changed on another device raises a conflict instead of overwriting.
import { createContext, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import { KEY, type TableName, type Tables, type UserSettings } from '../domain/types'
import { DEFAULT_TZ } from '../domain/dates'
import { DEFAULTS } from '../domain/defaults'
import { ConflictError, type Backend, type CompleteResult, type Row } from './backend'
import { toast } from '../ui/toast'

const BackendCtx = createContext<Backend | null>(null)
export const useBackend = () => useContext(BackendCtx)!

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, refetchInterval: 60_000, refetchIntervalInBackground: false, refetchOnWindowFocus: true,
        refetchOnReconnect: true, retry: 2, gcTime: 10 * 60_000 },
    },
  })
}

// Changes that arrive from outside wait until this page's own writes to that table are done, so they cannot undo an optimistic edit.
const busy = new Map<TableName, number>()
const stale = new Set<TableName>()
let refresh: (t: TableName) => void = () => {}
const working = (t: TableName, n: 1 | -1) => { const v = (busy.get(t) ?? 0) + n; busy.set(t, v); if (!v && stale.delete(t)) refresh(t) }

export function DataProvider({ backend, client, children }: { backend: Backend; client: QueryClient; children: ReactNode }) {
  useEffect(() => {
    refresh = t => void client.invalidateQueries({ queryKey: qk(t) })
    return backend.onChange?.(t => { if (busy.get(t)) stale.add(t); else refresh(t) })
  }, [backend, client])
  return <BackendCtx.Provider value={backend}><QueryClientProvider client={client}>{children}</QueryClientProvider></BackendCtx.Provider>
}

const qk = (t: TableName) => ['table', t] as const

export function useTable<T extends TableName>(table: T) {
  const backend = useBackend()
  return useQuery({ queryKey: qk(table), queryFn: () => backend.list(table) })
}

/** Reads a loaded table at the moment of the call. For work that finishes later than the render that started it. */
export function useLatest() {
  const qc = useQueryClient()
  return useMemo(() => <T extends TableName>(table: T): Row<T>[] => qc.getQueryData<Row<T>[]>(qk(table)) ?? [], [qc])
}

/** Several tables at once; `ready` when all have loaded. */
export function useTables<const T extends readonly TableName[]>(...tables: T) {
  const results = tables.map(t => useTable(t)) // fixed list per call site
  const error = results.find(r => r.error)?.error ?? null
  const ready = results.every(r => r.data)
  const data = Object.fromEntries(tables.map((t, i) => [t, results[i].data ?? []])) as { [K in T[number]]: Tables[K][] }
  return { data, ready, error, refetch: () => results.forEach(r => r.refetch()) }
}

// ---------------------------------------------------------------- sync status
type Sync = { pending: number; failed: boolean; lastSaved: number | null }
let sync: Sync = { pending: 0, failed: false, lastSaved: null }
export const pendingWrites = () => sync.pending
const syncSubs = new Set<() => void>()
const setSync = (s: Partial<Sync>) => { sync = { ...sync, ...s }; syncSubs.forEach(f => f()) }
// Warn before closing the tab while a change is still being saved (prevents silent loss).
addEventListener('beforeunload', e => { if (sync.pending > 0) e.preventDefault() })
export const useSyncStatus = () => useSyncExternalStore(cb => { syncSubs.add(cb); return () => syncSubs.delete(cb) }, () => sync)
export const useOnline = () => useSyncExternalStore(
  cb => { addEventListener('online', cb); addEventListener('offline', cb); return () => { removeEventListener('online', cb); removeEventListener('offline', cb) } },
  () => navigator.onLine)

function describeError(e: unknown) {
  if (e instanceof TypeError || (e instanceof Error && /fetch|network/i.test(e.message))) return 'Could not reach the server. Your change was not saved.'
  if (e instanceof Error) return /not saved\.$/i.test(e.message) ? e.message : `Not saved: ${e.message}`
  return 'Not saved.'
}

// ---------------------------------------------------------------- writes
const rowChains = new Map<string, Promise<unknown>>()
/** Later updates to this row wait for `p` and start from the row it resolves to (null = not saved). */
function track(id: string, p: Promise<unknown>) {
  rowChains.set(id, p)
  void p.finally(() => { if (rowChains.get(id) === p) rowChains.delete(id) })
}
export function useWrite() {
  const qc = useQueryClient()
  const backend = useBackend()

  return useMemo(() => {
    const get = <T extends TableName>(t: T) => qc.getQueryData<Row<T>[]>(qk(t)) ?? []
    // Cancel any in-flight read of the table first: a response fetched before this write would overwrite it.
    // A table that was never read is read now instead: one new row must not pass for the whole table.
    const set = <T extends TableName>(t: T, rows: Row<T>[]) => {
      if (!qc.getQueryData(qk(t))) return void qc.invalidateQueries({ queryKey: qk(t) })
      void qc.cancelQueries({ queryKey: qk(t) }); qc.setQueryData(qk(t), rows)
    }
    const keyOf = <T extends TableName>(t: T, r: Row<T>) => (r as unknown as Record<string, unknown>)[KEY[t]] as string

    async function run<R>(table: TableName, op: () => Promise<R>, rollback: () => void, retry?: () => Promise<unknown>, quiet = false): Promise<R | null> {
      if (!navigator.onLine) {
        rollback()
        if (!quiet) toast({ tone: 'error', message: 'You are offline. This change was not saved.' })
        return null
      }
      setSync({ pending: sync.pending + 1 })
      working(table, 1)
      try {
        const r = await op()
        setSync({ pending: sync.pending - 1, failed: false, lastSaved: Date.now() })
        return r
      } catch (e) {
        setSync({ pending: sync.pending - 1, failed: true })
        rollback()
        if (e instanceof ConflictError) throw e
        if (!quiet) toast({ tone: 'error', message: describeError(e), action: retry ? { label: 'Retry', run: () => void retry() } : undefined })
        return null
      } finally { setTimeout(() => working(table, -1)) } // after the caller has put the saved row in the cache
    }

    const api = {
      /** Insert rows (ids generated client-side so retries are idempotent). Resolves to server rows, or null on failure. */
      async insert<T extends TableName>(table: T, rows: Partial<Row<T>>[]): Promise<Row<T>[] | null> {
        const ts = new Date().toISOString()
        // Tables keyed by user_id (user_settings) take the signed-in account's id; RLS rejects any other value.
        const own = KEY[table] === 'user_id' ? (await backend.getSession())?.userId : undefined
        const withIds = rows.map(r => ({ ...r, [KEY[table]]: (r as Record<string, unknown>)[KEY[table]] ?? own ?? crypto.randomUUID() })) as Partial<Row<T>>[]
        const before = get(table)
        set(table, [...before, ...withIds.map(r => ({ ...DEFAULTS[table], created_at: ts, updated_at: ts, ...r }) as Row<T>)])
        const pending = run(table, () => backend.insert(table, withIds), () => set(table, get(table).filter(x => !withIds.some(w => keyOf(table, w as Row<T>) === keyOf(table, x)))),
          () => api.insert(table, withIds))
        for (const w of withIds) { const id = keyOf(table, w as Row<T>); track(`${table}:${id}`, pending.then(r => r?.find(s => keyOf(table, s) === id) ?? null, () => null)) }
        const saved = await pending
        if (saved) { // upsert: a read that started after the optimistic insert may have dropped the row
          const ids = new Set([...saved, ...withIds as Row<T>[]].map(s => keyOf(table, s))) // the server may answer with its own key (settings)
          set(table, [...get(table).filter(x => !ids.has(keyOf(table, x))), ...saved])
        }
        return saved
      },

      /** Update one row. Conflicts are surfaced with a choice; the cache never silently drops the user's edit.
       *  Updates to the same row are sent one at a time, each based on the version the previous one saved,
       *  so quick successive edits are not mistaken for a change made on another device. */
      async update<T extends TableName>(table: T, key: string, patch: Partial<Row<T>>, opts: { force?: boolean; /** The caller shows failures and conflicts itself. */ quiet?: boolean } = {}): Promise<Row<T> | null> {
        const id = `${table}:${key}`
        const apply = (rows: Row<T>[]) => rows.map(r => (keyOf(table, r) === key ? { ...r, ...patch } : r))
        let prev = get(table).find(r => keyOf(table, r) === key)
        set(table, apply(get(table)))
        const prior = rowChains.get(id) as Promise<Row<T> | null> | undefined
        let settle!: (row: Row<T> | null) => void
        const mine = new Promise<Row<T> | null>(r => { settle = r })
        rowChains.set(id, mine)
        let result: Row<T> | null = null
        try {
          if (prior) {
            const priorSaved = await prior
            if (priorSaved) prev = priorSaved
            set(table, apply(get(table))) // keep this edit visible over the previous save
          }
          const expected = opts.force ? undefined : (prev as { updated_at?: string } | undefined)?.updated_at
          result = await run(table, () => backend.update(table, key, patch, expected),
            () => set(table, get(table).map(r => (keyOf(table, r) === key && prev ? prev : r))),
            () => api.update(table, key, patch, opts), opts.quiet)
          if (result) { const saved = result; set(table, get(table).map(r => (keyOf(table, r) === key ? saved : r))) }
          return result
        } catch (e) {
          if (!(e instanceof ConflictError)) throw e
          const current = e.current as Row<T> | null
          if (current) set(table, get(table).map(r => (keyOf(table, r) === key ? current : r)))
          else set(table, get(table).filter(r => keyOf(table, r) !== key))
          if (!current || !opts.quiet) toast({
            tone: 'error', duration: 15000,
            message: current ? 'This item was changed on another device. Showing the latest version; your edit was not applied.'
              : 'This item was deleted on another device.',
            action: current ? { label: 'Apply my edit', run: () => void api.update(table, key, patch, { force: true }) } : undefined,
          })
          return null
        } finally {
          settle(result)
          if (rowChains.get(id) === mine) rowChains.delete(id)
        }
      },

      async remove<T extends TableName>(table: T, keys: string[]): Promise<boolean> {
        const before = get(table)
        set(table, before.filter(r => !keys.includes(keyOf(table, r))))
        const ok = await run(table, () => backend.remove(table, keys).then(() => true), () => set(table, before), () => api.remove(table, keys))
        if (ok) {
          set(table, get(table).filter(r => !keys.includes(keyOf(table, r)))) // a read during the delete may have brought rows back
          qc.invalidateQueries({ queryKey: ['table'] }) // cascades (subtasks, detail rows) and set-null links
        }
        return !!ok
      },

      /** Atomic completion (+ next occurrence for recurring tasks) through the complete_task RPC. */
      async complete(taskId: string, next: object | null): Promise<CompleteResult | null> {
        const prev = get('tasks').find(t => t.id === taskId)
        const ts = new Date().toISOString()
        set('tasks', get('tasks').map(t => (t.id === taskId ? { ...t, status: 'completed', completed_at: ts } : t)))
        const pending = run('tasks', () => backend.completeTask(taskId, next), () => set('tasks', get('tasks').map(t => (t.id === taskId && prev ? prev : t))), () => api.complete(taskId, next))
        track(`tasks:${taskId}`, pending.then(r => r?.task ?? null, () => null))
        const r = await pending
        if (r) {
          set('tasks', [...get('tasks').map(t => (t.id === r.task.id ? r.task : t)), ...(r.next && !get('tasks').some(t => t.id === r.next!.id) ? [r.next] : [])])
          if (!r.changed) qc.invalidateQueries({ queryKey: qk('tasks') })
        }
        return r
      },
    }
    return api
  }, [qc, backend])
}

// ---------------------------------------------------------------- settings
export const SETTINGS_DEFAULTS: UserSettings = {
  display_name: null, timezone: DEFAULT_TZ, week_start: 1, appearance: 'system', default_calendar_view: 'week', default_priority: 0,
  review_ladder: [1, 3, 7, 14, 30], reminders_enabled: true, plan_start: 480, plan_end: 1320, default_estimate: 45, today_layout: null,
  assistant_auto: [], currency: 'PHP', daily_limit: 300, brief: { on: true, at: 420, notify: false, quiet: null }, created_at: '', updated_at: '',
}
/** Saves preferences; the first save creates the row. */
export function useSaveSettings() {
  const { exists, user_id } = useSettings()
  const write = useWrite()
  return async (row: Partial<UserSettings>) => !!(exists ? await write.update('user_settings', user_id!, row) : await write.insert('user_settings', [row]))
}
export function useSettings(): UserSettings & { exists: boolean } {
  const { data } = useTable('user_settings')
  const row = data?.[0]
  return { ...SETTINGS_DEFAULTS, ...row, exists: !!row }
}
