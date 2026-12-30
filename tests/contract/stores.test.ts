import { describe, expect, it } from 'vitest'
import { claudeStore, type ClaudeDb } from '../../src/data/claudeStore'
import { canonical, docBackend, type Doc, type DocStore } from '../../src/data/docBackend'
import { ConflictError, type Backend } from '../../src/data/backend'
import type { TableName } from '../../src/domain/types'
import { CONTRACT } from './contract'

const auth = { accounts: false, getSession: async () => ({ userId: 'owner', email: null }), onAuthChange: () => () => {}, isOwner: async () => true, signIn: async () => {}, signOut: async () => {}, sendPasswordReset: async () => {}, updatePassword: async () => {} }

function plainStore(): DocStore {
  const m = new Map<TableName, Map<string, Doc>>()
  const of = (t: TableName) => m.get(t) ?? m.set(t, new Map()).get(t)!
  return { async read(t) { return of(t) }, async fresh(t, k) { return of(t).get(k) ?? null }, async put(t, k, r) { of(t).set(k, structuredClone(r)) }, async remove(t, k) { of(t).delete(k) } }
}
/** Behaves like the artifact database: async, nested keys returned sorted, frozen reads, snapshots after each write, and a first snapshot that is not confirmed yet. */
function fakeDb(limitAfter = Infinity) {
  const docs = new Map<string, Doc>(), subs = new Set<{ col: string; next: (s: never) => void; asleep: () => boolean }>()
  let recent = 0
  const tick = (ms = 1) => new Promise(r => setTimeout(r, ms))
  const store = (path: string, d: Doc) => { docs.set(path, Object.freeze(JSON.parse(canonical(d)))); emit(path) }
  const snap = (col: string) => ({ docs: [...docs].filter(([p]) => p.startsWith(`${col}/`)).map(([p, d]) => ({ id: p.slice(col.length + 1), exists: true, data: () => d })), metadata: { fromCache: false, hasPendingWrites: false } }) as never
  const emit = (path: string) => { const col = path.split('/')[0]; for (const s of subs) if (s.col === col) setTimeout(() => { if (!s.asleep()) s.next(snap(col)) }) }
  const self = {
    rateLimited: 0, docs, refuse: null as null | ((path: string, op: string) => boolean),
    /** One device's view of the database. `asleep` receives no snapshots; `slow` delays the answer to its writes. */
    device(o: { asleep?: boolean; slow?: number; offline?: boolean } = {}): ClaudeDb {
      const act = async (path: string, op: string) => {
        await tick()
        if (++recent > limitAfter) { recent = 0; self.rateLimited++; throw { code: 'resource_exhausted', message: '' } }
        if (self.refuse?.(path, op)) throw { code: 'revoked', message: '' }
      }
      return {
        doc: path => ({
          async get() { await tick(); return { id: '', exists: docs.has(path), data: () => docs.get(path), metadata: { fromCache: !!o.offline, hasPendingWrites: false } } },
          async set(d) { await act(path, 'set'); store(path, d); await tick(o.slow) },
          async update(d) { await act(path, 'update'); if (!docs.has(path)) throw { code: 'invalid_argument', message: '' }; store(path, { ...docs.get(path), ...d }); await tick(o.slow) },
          async delete() { await act(path, 'delete'); docs.delete(path); emit(path) },
          onSnapshot: () => () => {},
        }),
        collection: col => ({ onSnapshot(next) { const s = { col, next: next as never as (s: never) => void, asleep: () => !!o.asleep }; subs.add(s); setTimeout(() => { s.next({ docs: [], metadata: { fromCache: true, hasPendingWrites: false } } as never); setTimeout(() => s.next(snap(col)), 3) }); return () => { subs.delete(s) } } }),
      }
    },
  }
  return self
}
const open = (d: ClaudeDb) => docBackend('claude', claudeStore(d), 'owner', auth)

const stores: [string, () => Backend][] = [
  ['demo store', () => docBackend('memory', plainStore(), 'owner', auth)],
  ['Claude artifact store', () => open(fakeDb().device())],
]
describe.each(stores)('store contract: %s', (_n, make) => {
  const b = make()
  for (const c of CONTRACT) it(c.name, () => c.run(b))
})

describe('Claude artifact store', () => {
  it('waits out the rate limit during a bulk write instead of losing rows', async () => {
    const db = fakeDb(25), b = open(db.device())
    await b.insert('inbox_items', Array.from({ length: 60 }, (_, i) => ({ content: `n${i}` })))
    expect(await b.list('inbox_items')).toHaveLength(60)
    expect(db.rateLimited).toBeGreaterThan(0)
  }, 20_000)
  it('never shows an unconfirmed copy as the truth, and says so when storage does not answer', async () => {
    const silent: ClaudeDb = { ...fakeDb().device(), collection: () => ({ onSnapshot: next => { setTimeout(() => next({ docs: [], metadata: { fromCache: true, hasPendingWrites: false } })); return () => {} } }) }
    await expect(open(silent).list('tasks')).rejects.toThrow(/has not answered/)
  }, 20_000)
  it('passes on a full quota as a clear message', async () => {
    const db = fakeDb().device(), full: ClaudeDb = { ...db, doc: p => ({ ...db.doc(p), set: async () => { throw { code: 'quota_exceeded', message: '' } } }) }
    await expect(open(full).insert('tasks', [{ title: 'x' }])).rejects.toThrow(/storage for LifeOS is full/)
  })
})

describe('two devices on one artifact', () => {
  const id = '50000000-0000-4000-8000-000000000001'
  async function pair(laptop: Parameters<ReturnType<typeof fakeDb>['device']>[0] = {}) {
    const db = fakeDb(), phone = open(db.device()), b = open(db.device(laptop))
    const [t] = await b.insert('tasks', [{ id, title: 'Plates' }])
    await b.list('tasks'); await phone.list('tasks')
    return { db, phone, laptop: b, t, row: () => db.docs.get(`tasks/${id}`)! }
  }
  it('a laptop that slept through a change is told, instead of writing its old copy back', async () => {
    const state = { asleep: false }, d = await pair(state)
    state.asleep = true
    await d.phone.update('tasks', id, { notes: 'typed on the phone' })
    expect((await d.laptop.list('tasks'))[0].notes).toBeNull() // it does not know yet
    const e = await d.laptop.update('tasks', id, { priority: 4 }, d.t.updated_at).catch(x => x)
    expect(e).toBeInstanceOf(ConflictError)
    expect(e.current).toMatchObject({ notes: 'typed on the phone' })
    expect(d.row()).toMatchObject({ notes: 'typed on the phone', priority: 0 })
  })
  it('a slow answer to an older write does not hide a newer version', async () => {
    const d = await pair({ slow: 30 })
    const mine = d.laptop.update('tasks', id, { title: 'laptop' })
    await new Promise(r => setTimeout(r, 12))
    const theirs = await d.phone.update('tasks', id, { title: 'phone' })
    await mine
    expect((await d.laptop.list('tasks'))[0]).toMatchObject({ title: 'phone', updated_at: theirs.updated_at })
  })
  it('two edits in the same instant keep each other’s fields', async () => {
    const d = await pair()
    await Promise.all([d.laptop.update('tasks', id, { priority: 4 }), d.phone.update('tasks', id, { notes: 'kept' })])
    expect(d.row()).toMatchObject({ priority: 4, notes: 'kept' })
  })
  it('an edit never brings back a row deleted elsewhere', async () => {
    const state = { asleep: false }, d = await pair(state)
    state.asleep = true
    await d.phone.remove('tasks', [id])
    await expect(d.laptop.update('tasks', id, { priority: 4 }, d.t.updated_at)).rejects.toMatchObject({ current: null })
    expect(d.db.docs.size).toBe(0)
  })
  it('replaces a nested value as a whole', async () => {
    const d = await pair()
    await d.laptop.update('tasks', id, { due_date: '2026-12-25', recurrence: { freq: 'weekly', interval: 1, byWeekday: [5], until: '2027-03-01' } })
    await d.laptop.update('tasks', id, { recurrence: { freq: 'daily', interval: 1 } })
    expect(d.row().recurrence).toEqual({ freq: 'daily', interval: 1 })
  })
  it('tells a record that is too large from one that is gone', async () => {
    const d = await pair()
    d.db.refuse = (_p, op) => { if (op === 'update') throw { code: 'invalid_argument', message: 'too large' }; return false }
    await expect(d.laptop.update('tasks', id, { notes: 'x' })).rejects.toThrow(/too large for Claude storage/)
  })
  it('ignores fields without a value, as the website does', async () => {
    const d = await pair()
    await d.laptop.update('tasks', id, { title: undefined, priority: 2 })
    expect(d.row()).toMatchObject({ title: 'Plates', priority: 2 })
  })
  it('refuses to save on the strength of a copy kept on the device', async () => {
    const state = { offline: false }, d = await pair(state)
    state.offline = true
    await expect(d.laptop.update('tasks', id, { priority: 4 })).rejects.toThrow(/Your change was not saved/)
    expect(d.row()).toMatchObject({ priority: 0 })
  })
  it('a delete that is refused takes nothing with it', async () => {
    const d = await pair()
    await d.laptop.insert('tasks', [{ title: 'Subtask', parent_id: id }])
    d.db.refuse = (path, op) => op === 'delete' && path === `tasks/${id}`
    await expect(d.laptop.remove('tasks', [id])).rejects.toThrow()
    expect(d.db.docs.size).toBe(2)
  })
  it('stops writing for good once the records have moved', async () => {
    const db = fakeDb(), store = claudeStore(db.device()), b = docBackend('claude', store, 'owner', auth)
    store.close('LifeOS has moved.')
    await expect(b.insert('tasks', [{ title: 'x' }])).rejects.toThrow('LifeOS has moved.')
    expect(db.docs.size).toBe(0)
  })
})
