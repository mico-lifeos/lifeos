// Document store on the private database of a Claude artifact. One collection per table, one document per row.
// A live subscription per table keeps a mirror current, so reads are instant and changes from other devices arrive by themselves.
// The database has no transactions and the last write wins. So a changed row is read again first (docBackend), only the changed fields
// are sent, and a deleted row is never brought back. What remains: two devices changing the same field of the same row within the same
// half second, where the later one wins.
import { TABLE_ORDER, type TableName } from '../domain/types'
import { ConflictError } from './backend'
import type { Doc, DocStore } from './docBackend'

interface Meta { fromCache: boolean; hasPendingWrites: boolean }
interface Snap { exists: boolean; id: string; data(): Doc | undefined; metadata?: Meta }
interface QuerySnap { docs: Snap[]; metadata: Meta }
type OnError = (e: { code: string; message: string }) => void
export interface ClaudeDb {
  doc(path: string): { get(): Promise<Snap>; set(data: Doc): Promise<void>; update(data: Doc): Promise<void>; delete(): Promise<void>; onSnapshot(next: (s: Snap) => void, error?: OnError): () => void }
  collection(path: string): { onSnapshot(next: (s: QuerySnap) => void, error?: OnError): () => void }
}

const MESSAGE: Record<string, string> = {
  quota_exceeded: 'Claude storage for LifeOS is full. Export a backup, then delete old records.',
  resource_exhausted: 'Claude is limiting how fast LifeOS can save. Try again in a moment.',
  revoked: 'LifeOS lost access to its storage. Reopen the artifact.',
  not_granted: 'This view has no access to LifeOS storage.',
}
const describe = (e: unknown) => { const c = (e as { code?: string })?.code ?? 'unavailable'; return Object.assign(new Error(MESSAGE[c] ?? 'Claude storage did not answer. Your change was not saved.'), { code: c }) }
const refused = (e: unknown) => (e as { code?: string })?.code === 'invalid_argument', TOO_LARGE = 'This record is too large for Claude storage. Shorten its notes.'
const isObject = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v)
const newer = (a: Doc | undefined, b: Doc) => !!a && Date.parse(String(a.updated_at)) > Date.parse(String(b.updated_at))

const WAIT = 12_000
export function claudeStore(db: ClaudeDb, prefix = ''): DocStore & { /** Refuses every later write with this message. */ close(why: string): void } {
  const mirror = new Map<TableName, Map<string, Doc>>()
  const confirmed = new Set<TableName>()
  const failed = new Map<TableName, Error>()
  const waiting = new Map<TableName, (() => void)[]>()
  const listeners = new Set<(t: TableName) => void>()
  let closed = ''
  const path = (t: TableName, k: string) => `${prefix}${t}/${k}`
  const settle = (t: TableName) => { waiting.get(t)?.forEach(f => f()); waiting.delete(t) }

  for (const t of TABLE_ORDER) {
    mirror.set(t, new Map())
    db.collection(`${prefix}${t}`).onSnapshot(s => {
      if (s.metadata.fromCache && confirmed.has(t)) return // an unconfirmed copy never replaces rows that storage has confirmed
      mirror.set(t, new Map(s.docs.map(d => [d.id, d.data()!])))
      failed.delete(t)
      if (!s.metadata.fromCache) { confirmed.add(t); settle(t) }
      listeners.forEach(f => f(t))
    }, e => { failed.set(t, describe(e)); confirmed.delete(t); settle(t) })
  }

  // Bursts (imports, bulk edits) can hit the call-rate limit: wait and repeat a few times, then report it.
  async function send<T>(op: () => Promise<T>): Promise<T> {
    for (let n = 0; ; n++) {
      try { return await op() } catch (e) {
        const code = (e as { code?: string })?.code
        if (code === 'invalid_argument') throw e // the caller knows what it asked
        if (n >= (code === 'resource_exhausted' ? 6 : code === 'unavailable' ? 1 : 0)) throw describe(e)
        await new Promise(r => setTimeout(r, 400 * 2 ** n * (0.6 + Math.random() * 0.8)))
      }
    }
  }
  let active = 0
  const queue: (() => void)[] = []
  const slot = async () => { if (active >= 10) await new Promise<void>(r => queue.push(r)); active++ }
  const release = () => { active--; queue.shift()?.() }
  const run = async <T,>(op: () => Promise<T>): Promise<T> => { await slot(); try { return await send(op) } finally { release() } }
  const write = (op: () => Promise<void>) => { if (closed) throw new Error(closed); return run(op) }
  /** After a write: the live copy follows, unless a newer version from another device arrived meanwhile. */
  const keep = (t: TableName, k: string, row: Doc) => { if (!newer(mirror.get(t)!.get(k), row)) mirror.get(t)!.set(k, row) }

  const store: DocStore = {
    async read(t) {
      if (!confirmed.has(t) && !failed.has(t)) {
        await Promise.race([new Promise<void>(r => waiting.set(t, [...(waiting.get(t) ?? []), r])), new Promise<void>(r => setTimeout(r, WAIT))])
      }
      if (failed.has(t)) throw failed.get(t)!
      if (!confirmed.has(t)) throw new Error('Claude storage has not answered yet. Check your connection, then try again.')
      return mirror.get(t)!
    },
    fresh: (t, k) => run(async () => {
      const s = await db.doc(path(t, k)).get()
      if (s.metadata?.fromCache) throw { code: 'unavailable', message: '' } // a copy kept on this device is not an answer
      return s.exists ? s.data()! : null
    }),
    async put(t, k, row) { await write(() => db.doc(path(t, k)).set(row)).catch(e => { throw refused(e) ? new Error(TOO_LARGE) : e }); keep(t, k, row) },
    async patch(t, k, fields, row) {
      if (Object.values(fields).some(isObject)) return store.put(t, k, row) // update() merges nested objects; these must be replaced
      try { await write(() => db.doc(path(t, k)).update(fields)) } catch (e) {
        if (!refused(e)) throw e
        if (await store.fresh(t, k)) throw new Error(TOO_LARGE)
        throw new ConflictError(null) // deleted on another device a moment ago
      }
      keep(t, k, row)
    },
    async remove(t, k) { await write(() => db.doc(path(t, k)).delete()); mirror.get(t)!.delete(k) },
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb) },
  }
  return { ...store, close(why) { closed = why } }
}
