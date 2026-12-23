import { describe, expect, it } from 'vitest'
import { claudeStore, type ClaudeDb } from '../../src/data/claudeStore'
import { canonical, docBackend, type Doc, type DocStore } from '../../src/data/docBackend'
import type { Backend } from '../../src/data/backend'
import type { TableName } from '../../src/domain/types'
import { CONTRACT } from './contract'

const auth = { accounts: false, getSession: async () => ({ userId: 'owner', email: null }), onAuthChange: () => () => {}, isOwner: async () => true, signIn: async () => {}, signOut: async () => {}, sendPasswordReset: async () => {}, updatePassword: async () => {} }

function plainStore(): DocStore {
  const m = new Map<TableName, Map<string, Doc>>()
  const of = (t: TableName) => m.get(t) ?? m.set(t, new Map()).get(t)!
  return { async read(t) { return of(t) }, async put(t, k, r) { of(t).set(k, structuredClone(r)) }, async remove(t, k) { of(t).delete(k) } }
}
/** Behaves like the artifact database: async, nested keys returned sorted, frozen reads, snapshots after each write, and a first snapshot that is not confirmed yet. */
function fakeDb(limitAfter = Infinity): ClaudeDb & { rateLimited: number } {
  const docs = new Map<string, Doc>(), subs = new Set<{ col: string; next: (s: never) => void }>()
  let recent = 0
  const self = {
    rateLimited: 0,
    doc: (path: string) => ({
      async get() { return { id: '', exists: docs.has(path), data: () => docs.get(path) } },
      async set(d: Doc) { await tick(); if (++recent > limitAfter) { recent = 0; self.rateLimited++; throw { code: 'resource_exhausted', message: '' } } docs.set(path, Object.freeze(JSON.parse(canonical(d)))); emit(path) },
      async delete() { await tick(); docs.delete(path); emit(path) },
    }),
    collection: (col: string) => ({ onSnapshot(next: (s: never) => void) { const s = { col, next }; subs.add(s); setTimeout(() => { next({ docs: [], metadata: { fromCache: true, hasPendingWrites: false } } as never); setTimeout(() => next(snap(col)), 3) }); return () => { subs.delete(s) } } }),
  }
  const tick = () => new Promise(r => setTimeout(r, 1))
  const snap = (col: string) => ({ docs: [...docs].filter(([p]) => p.startsWith(`${col}/`)).map(([p, d]) => ({ id: p.slice(col.length + 1), exists: true, data: () => d })), metadata: { fromCache: false, hasPendingWrites: false } }) as never
  const emit = (path: string) => { const col = path.split('/')[0]; for (const s of subs) if (s.col === col) setTimeout(() => s.next(snap(col))) }
  return self
}

const stores: [string, () => Backend][] = [
  ['demo store', () => docBackend('memory', plainStore(), 'owner', auth)],
  ['Claude artifact store', () => docBackend('claude', claudeStore(fakeDb()), 'owner', auth)],
]
describe.each(stores)('store contract: %s', (_n, make) => {
  const b = make()
  for (const c of CONTRACT) it(c.name, () => c.run(b))
})

describe('Claude artifact store', () => {
  it('waits out the rate limit during a bulk write instead of losing rows', async () => {
    const db = fakeDb(25), b = docBackend('claude', claudeStore(db), 'owner', auth)
    await b.insert('inbox_items', Array.from({ length: 60 }, (_, i) => ({ content: `n${i}` })))
    expect(await b.list('inbox_items')).toHaveLength(60)
    expect(db.rateLimited).toBeGreaterThan(0)
  }, 20_000)
  it('never shows an unconfirmed copy as the truth, and says so when storage does not answer', async () => {
    const silent: ClaudeDb = { ...fakeDb(), collection: () => ({ onSnapshot: (next: (s: never) => void) => { setTimeout(() => next({ docs: [], metadata: { fromCache: true, hasPendingWrites: false } } as never)); return () => {} } }) }
    await expect(docBackend('claude', claudeStore(silent), 'owner', auth).list('tasks')).rejects.toThrow(/has not answered/)
  }, 20_000)
  it('passes on a full quota as a clear message', async () => {
    const db = fakeDb(); const full: ClaudeDb = { ...db, doc: () => ({ get: async () => ({ id: '', exists: false, data: () => undefined }), set: async () => { throw { code: 'quota_exceeded', message: '' } }, delete: async () => {} }) }
    await expect(docBackend('claude', claudeStore(full), 'owner', auth).insert('tasks', [{ title: 'x' }])).rejects.toThrow(/storage for LifeOS is full/)
  })
})
