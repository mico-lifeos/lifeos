// The artifact using the website's database: every read and write goes through the LifeOS connector to Supabase, the single authority.
// Nothing is copied into the artifact's own storage. Reads that happen together travel as one call.
import { ConflictError, type Backend, type CompleteResult, type Row } from './backend'
import type { TableName } from '../domain/types'

/** Calls a connector tool and returns its JSON answer; throws the tool's own error. */
export type CallTool = (tool: string, input: object) => Promise<any> // eslint-disable-line @typescript-eslint/no-explicit-any
const quiet = { log: false } // edits by hand are not logged as Claude's

export function linkedBackend(call: CallTool, auth: Omit<Backend, 'kind' | 'list' | 'insert' | 'update' | 'remove' | 'completeTask' | 'onChange' | 'damaged'>): Backend {
  type Batch = { tables: Set<TableName>; done: Promise<Record<string, unknown[]>> }
  let batch: Batch | null = null
  async function readAll(tables: TableName[]) {
    const out: Record<string, unknown[]> = {}
    for (let next: unknown = null; ;) {
      const r = await call('read_tables', { tables, next })
      for (const [t, rows] of Object.entries(r.tables as Record<string, unknown[]>)) out[t] = [...(out[t] ?? []), ...rows]
      if (!r.next) return out
      next = r.next
    }
  }
  return {
    kind: 'linked',
    ...auth,
    async list<T extends TableName>(table: T) {
      if (!batch) {
        const tables = new Set<TableName>()
        batch = { tables, done: new Promise(r => setTimeout(r, 25)).then(() => { batch = null; return readAll([...tables]) }) }
      }
      const mine = batch
      mine.tables.add(table)
      return ((await mine.done)[table] ?? []) as Row<T>[]
    },
    async insert<T extends TableName>(table: T, rows: Partial<Row<T>>[]) {
      const out: Row<T>[] = []
      for (let i = 0; i < rows.length; i += 200) out.push(...(await call('insert_rows', { table, rows: rows.slice(i, i + 200), ...quiet })).rows)
      return out
    },
    async update<T extends TableName>(table: T, key: string, patch: Partial<Row<T>>, expected?: string) {
      const r = await call('update_row', { table, key, patch, expected_updated_at: expected ?? null, ...quiet })
      if ('conflict' in r) throw new ConflictError(r.conflict)
      return r.row as Row<T>
    },
    async remove(table, keys) { for (let i = 0; i < keys.length; i += 200) await call('delete_rows', { table, keys: keys.slice(i, i + 200), ...quiet }) },
    async completeTask(id, next) { return await call('complete_task', { task_id: id, next, ...quiet }) as CompleteResult },
  }
}
