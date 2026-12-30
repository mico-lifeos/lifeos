// The part of supabase-js the connector uses, answered by the real migrations in PGlite with row-level security on.
// Rows go in and out as JSON, the way PostgREST does it.
import { as, type createDb } from '../db/harness'
import type { Db } from '../../src/connector/server'

const ident = (s: string) => { if (!/^[a-z_]+$/.test(s)) throw new Error(`bad identifier ${s}`); return `"${s}"` }
export function pgClient(db: Awaited<ReturnType<typeof createDb>>, user: string, client?: string): Db {
  const run = async (sql: string, params: unknown[]) => {
    try { return { data: (await as<{ j: unknown }>(db, user, sql, params, client))[0]?.j ?? null, error: null } }
    catch (e) { const x = e as { message: string; code?: string }; return { data: null, error: { message: x.message, code: x.code } } }
  }
  const from = (t: string) => {
    const q = { op: 'select', body: null as unknown, where: [] as string[], params: [] as unknown[], order: '', page: '', single: false }
    const build = () => {
      const tb = `public.${ident(t)}`, w = q.where.length ? ` where ${q.where.join(' and ')}` : ''
      if (q.op === 'select') return [`select coalesce(json_agg(r), '[]') j from (select * from ${tb}${w}${q.order}${q.page}) r`, q.params] as const
      if (q.op === 'delete') return [`with r as (delete from ${tb}${w} returning *) select coalesce(json_agg(r), '[]') j from r`, q.params] as const
      const rows = q.op === 'insert' ? (Array.isArray(q.body) ? q.body : [q.body]) as object[] : [q.body as object]
      const cols = [...new Set(rows.flatMap(r => Object.keys(r)))].map(ident).join(', '), n = `$${q.params.length + 1}`
      return q.op === 'insert'
        ? [`with r as (insert into ${tb} (${cols}) select ${cols} from json_populate_recordset(null::${tb}, ${n}::json) returning *) select coalesce(json_agg(r), '[]') j from r`, [...q.params, JSON.stringify(rows)]] as const
        : [`with r as (update ${tb} set (${cols}) = (select ${cols} from json_populate_record(null::${tb}, ${n}::json))${w} returning *) select coalesce(json_agg(r), '[]') j from r`, [...q.params, JSON.stringify(q.body)]] as const
    }
    const b: any = {
      select: () => b, insert: (x: unknown) => { q.op = 'insert'; q.body = x; return b }, update: (x: unknown) => { q.op = 'update'; q.body = x; return b }, delete: () => { q.op = 'delete'; return b },
      eq: (c: string, v: unknown) => { q.params.push(v); q.where.push(`${ident(c)} = $${q.params.length}`); return b },
      in: (c: string, v: unknown[]) => { q.params.push(v); q.where.push(`${ident(c)} = any($${q.params.length}::uuid[])`); return b },
      order: (c: string) => { q.order = ` order by ${ident(c)}`; return b }, range: (a: number, z: number) => { q.page = ` limit ${z - a + 1} offset ${a}`; return b },
      maybeSingle: () => { q.single = true; return b },
      then: (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => { const [sql, params] = build(); return run(sql, [...params]).then(r => (q.single && r.data ? { ...r, data: (r.data as unknown[])[0] ?? null } : r)).then(ok, no) },
    }
    return b
  }
  const TYPE: Record<string, string> = { p_id: 'uuid', p_next: 'jsonb', p_owner: 'uuid' }
  const rpc = (fn: string, a: Record<string, unknown> = {}) => run(`select to_jsonb(public.${ident(fn)}(${Object.keys(a).map((k, i) => `${ident(k)} => $${i + 1}::${TYPE[k] ?? 'text'}`).join(', ')})) j`, Object.values(a).map(v => (v && typeof v === 'object' ? JSON.stringify(v) : v)))
  return { from, rpc } as unknown as Db
}
