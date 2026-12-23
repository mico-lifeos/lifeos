// Document store on the private database of a Claude artifact. One collection per table, one document per row.
// A live subscription per table keeps a mirror current, so reads are instant and changes from other devices arrive by themselves.
import { TABLE_ORDER, type TableName } from '../domain/types'
import type { Doc, DocStore } from './docBackend'

interface Snap { exists: boolean; id: string; data(): Doc | undefined }
interface QuerySnap { docs: Snap[]; metadata: { fromCache: boolean; hasPendingWrites: boolean } }
export interface ClaudeDb {
  doc(path: string): { get(): Promise<Snap>; set(data: Doc): Promise<void>; delete(): Promise<void> }
  collection(path: string): { onSnapshot(next: (s: QuerySnap) => void, error?: (e: { code: string; message: string }) => void): () => void }
}

const MESSAGE: Record<string, string> = {
  quota_exceeded: 'Claude storage for LifeOS is full. Export a backup, then delete old records.',
  resource_exhausted: 'Claude is limiting how fast LifeOS can save. Try again in a moment.',
  revoked: 'LifeOS lost access to its storage. Reopen the artifact.',
  not_granted: 'This view has no access to LifeOS storage.',
}
const describe = (e: unknown) => { const c = (e as { code?: string })?.code ?? 'unavailable'; return Object.assign(new Error(MESSAGE[c] ?? 'Claude storage did not answer. Your change was not saved.'), { code: c }) }

const WAIT = 12_000
export function claudeStore(db: ClaudeDb, prefix = ''): DocStore {
  const mirror = new Map<TableName, Map<string, Doc>>()
  const confirmed = new Set<TableName>()
  const failed = new Map<TableName, Error>()
  const waiting = new Map<TableName, (() => void)[]>()
  const listeners = new Set<(t: TableName) => void>()
  const path = (t: TableName, k: string) => `${prefix}${t}/${k}`
  const settle = (t: TableName) => { waiting.get(t)?.forEach(f => f()); waiting.delete(t) }

  for (const t of TABLE_ORDER) {
    mirror.set(t, new Map())
    db.collection(`${prefix}${t}`).onSnapshot(s => {
      mirror.set(t, new Map(s.docs.map(d => [d.id, d.data()!])))
      failed.delete(t)
      if (!s.metadata.fromCache) { confirmed.add(t); settle(t) }
      listeners.forEach(f => f(t))
    }, e => { failed.set(t, describe(e)); confirmed.delete(t); settle(t) })
  }

  // Bursts (imports, bulk edits) can hit the call-rate limit: wait and repeat a few times, then report it.
  async function send(op: () => Promise<void>) {
    for (let n = 0; ; n++) {
      try { return await op() } catch (e) {
        const code = (e as { code?: string })?.code
        if (n >= (code === 'resource_exhausted' ? 6 : code === 'unavailable' ? 1 : 0)) throw describe(e)
        await new Promise(r => setTimeout(r, 400 * 2 ** n * (0.6 + Math.random() * 0.8)))
      }
    }
  }
  let active = 0
  const queue: (() => void)[] = []
  const slot = async () => { if (active >= 10) await new Promise<void>(r => queue.push(r)); active++ }
  const release = () => { active--; queue.shift()?.() }
  const run = async (op: () => Promise<void>) => { await slot(); try { await send(op) } finally { release() } }

  return {
    async read(t) {
      if (!confirmed.has(t) && !failed.has(t)) {
        await Promise.race([new Promise<void>(r => waiting.set(t, [...(waiting.get(t) ?? []), r])), new Promise<void>(r => setTimeout(r, WAIT))])
      }
      if (failed.has(t)) throw failed.get(t)!
      if (!confirmed.has(t)) throw new Error('Claude storage has not answered yet. Check your connection, then try again.')
      return mirror.get(t)!
    },
    async put(t, k, row) { await run(() => db.doc(path(t, k)).set(row)); mirror.get(t)!.set(k, row) },
    async remove(t, k) { await run(() => db.doc(path(t, k)).delete()); mirror.get(t)!.delete(k) },
    onChange(cb) { listeners.add(cb); return () => listeners.delete(cb) },
  }
}
