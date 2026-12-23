// A stand-in for the Claude artifact runtime (contract 0.2.x), written from its published types and the behaviour measured in a real artifact:
// database reads about 320 ms and writes about 350 ms there; confirm() answers false; outside requests are blocked.
// It runs inside the page before LifeOS starts. Storage lives in localStorage so a reload behaves like reopening the artifact.
export interface FakeOptions { owner?: boolean; without?: string[]; /** Capabilities that never answer. */ silent?: string[]; answers?: { text?: string; tools?: { name: string; input: unknown }[]; json?: unknown; error?: string; /** Keeps writing until it is stopped. */ hang?: boolean }[]; calendar?: 'ok' | 'denied'; latency?: number; /** Rows of the website's database behind the LifeOS connector. */ website?: Record<string, any[]> }

export function fakeRuntime(o: FakeOptions) {
  const w = window as any
  if (window === window.top && !w.__allowTop) return // only inside the artifact frame
  w.confirm = () => false
  w.prompt = () => null
  const KEY = 'fake-claude-db', wait = (ms = o.latency ?? 15) => new Promise(r => setTimeout(r, ms))
  const load = (): Record<string, any> => JSON.parse(localStorage.getItem(KEY) ?? '{}')
  const subs = new Set<{ col: string; next: (s: any) => void }>()
  const meta = { fromCache: false, hasPendingWrites: false }
  const freeze = (x: any): any => { if (x && typeof x === 'object') { Object.values(x).forEach(freeze); Object.freeze(x) } return x }
  const snap = (col: string) => { const db = load(); const docs = Object.keys(db).filter(p => p.startsWith(`${col}/`) && p.split('/').length === col.split('/').length + 1).sort().map(p => ({ id: p.split('/').pop(), exists: true, data: () => freeze(structuredClone(db[p])), metadata: meta })); return { docs, size: docs.length, empty: !docs.length, metadata: meta, docChanges: () => [] } }
  const one = (path: string) => { const d = load()[path]; return { id: path.split('/').pop(), exists: d !== undefined, data: () => freeze(d === undefined ? undefined : structuredClone(d)), metadata: meta } }
  const docSubs = new Set<{ path: string; next: (s: any) => void }>()
  addEventListener('storage', e => { if (e.key !== KEY) return; subs.forEach(s => s.next(snap(s.col))); docSubs.forEach(s => s.next(one(s.path))) }) // another window of the same artifact
  const emit = (path: string) => { docSubs.forEach(s => s.path === path && setTimeout(() => s.next(one(path)))); const col = path.split('/').slice(0, -1).join('/'); subs.forEach(s => s.col === col && setTimeout(() => s.next(snap(col)))) }
  const check = (path: string, even: boolean) => { const n = path.split('/').length; if ((n % 2 === 0) !== even || !/^[\w\-.~:@+/]+$/.test(path)) throw new TypeError(`bad path ${path}`) }
  const put = (path: string, data: any) => { const db = load(); if (data === undefined) delete db[path]; else db[path] = data; localStorage.setItem(KEY, JSON.stringify(db)); emit(path) }
  w.__fake = {
    writes: 0, calls: [] as string[], prompts: [] as string[], saved: [] as { filename: string; data: string }[], fail: '' as string,
    /** Another device writes. */
    remote: (path: string, data: any) => put(path, data), db: load,
  }
  const db = {
    doc(path: string) {
      check(path, true)
      return {
        async get() { await wait(); return one(path) },
        onSnapshot(next: (s: any) => void) { const s = { path, next }; docSubs.add(s); wait().then(() => docSubs.has(s) && next(one(path))); return () => docSubs.delete(s) },
        async update(data: any) {
          await wait(); w.__fake.writes++
          if (w.__fake.fail) throw { code: w.__fake.fail, message: 'simulated' }
          const was = load()[path]
          if (was === undefined) throw { code: 'invalid_argument', message: 'no document' }
          const merge = (a: any, b: any): any => (b && typeof b === 'object' && !Array.isArray(b) && a && typeof a === 'object' && !Array.isArray(a) ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].sort().map(k => [k, k in b ? merge(a[k], b[k]) : a[k]])) : b)
          put(path, merge(was, JSON.parse(JSON.stringify(data)))) // nested objects are merged, not replaced
        },
        async set(data: any) {
          await wait(); w.__fake.writes++
          if (w.__fake.fail) throw { code: w.__fake.fail, message: 'simulated' }
          const body = JSON.stringify(data)
          if (Array.isArray(data) || body.length > 256 * 1024 || /:undefined/.test(body)) throw { code: 'invalid_argument', message: 'bad body' }
          const sorted = (x: any): any => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map(k => [k, sorted(x[k])])) : x)
          put(path, sorted(JSON.parse(body))) // the real database returns keys sorted
        },
        async delete() { await wait(); if (w.__fake.fail) throw { code: w.__fake.fail, message: 'simulated' }; put(path, undefined) },
      }
    },
    collection(col: string) { check(col, false); return { onSnapshot(next: (s: any) => void) { const s = { col, next }; subs.add(s); wait().then(() => subs.has(s) && next(snap(col))); return () => subs.delete(s) } } },
  }
  const answers = [...(o.answers ?? [])]
  const sample: any = async (input: any, opts: any = {}) => {
    const prompt = typeof input === 'string' ? input : input.map((t: any) => `${t.role}: ${t.content}`).join('\n')
    w.__fake.prompts.push(prompt)
    if (opts.tools && opts.cache) throw { code: 'invalid_request', message: 'cache with tools' }
    const a = answers.shift() ?? { text: 'No scripted answer.' }
    await wait(30)
    if (a.error) throw { code: a.error, message: a.error }
    for (const t of a.tools ?? []) { const tool = (opts.tools ?? []).find((x: any) => x.name === t.name); w.__fake.calls.push(`${t.name}:${JSON.stringify(await tool.execute(t.input, { signal: new AbortController().signal }))}`) }
    if (a.hang) await new Promise<void>(r => { opts.onText?.({ text: a.text ?? '', delta: '' }); opts.signal.addEventListener('abort', () => r()) })
    if (opts.signal?.aborted) throw { code: 'cancelled', message: '' }
    opts.onText?.({ text: a.text ?? '', delta: a.text ?? '' })
    return { text: a.text ?? '', truncated: false, modelTierApplied: 'default' }
  }
  sample.json = async (input: string) => { w.__fake.prompts.push(input); await wait(); const a = answers.shift(); if (!a || a.error) throw { code: a?.error ?? 'invalid_json', message: '' }; return a.json }
  sample.limits = async () => ({ maxPromptBytes: 262144, tools: { maxCount: 16 } })
  const caps: Record<string, any> = {
    db, sample,
    user: { isOwner: async () => o.owner ?? true, id: async () => 'u_test' },
    downloads: { async save(r: any) { if (!/\.(json|csv|ics)$/.test(r.filename)) throw { code: 'rejected_extension', message: '' }; w.__fake.saved.push({ filename: r.filename, data: String(r.data) }); return { status: 'saved' } } },
    desktop: { install: { state: async () => 'available', request: async () => 'installed' } },
    mcp: {
      async listTools(server?: string) { return { servers: o.website && (!server || server === 'LifeOS') ? [{ server: 'LifeOS', authStatus: 'connected', tools: [] }] : [] } },
      async callTool(server: string, tool: string, input: any, opts: any = {}) { w.__fake.calls.push(`${server}/${tool}`)
        if (server === 'LifeOS') {
          await wait()
          if (opts.cache !== false) throw { code: 'bad_request', message: 'an answer from a cache could hide a change' }
          const refuse = (message: string, code: string) => { throw { code: 'tool_error', message: '', result: { content: [{ type: 'text', text: JSON.stringify({ error: { message, code } }) }] } } }
          if (tool.startsWith('app_') && input.code !== 'good-code') refuse('This tool needs the code of the LifeOS app.', 'app_only')
          if (tool === 'app_check') return { payload: { ok: true } }
          if (w.__fake.fail) throw { code: w.__fake.fail, message: '' }
          const site: Record<string, any[]> = JSON.parse(localStorage.getItem('fake-site') ?? JSON.stringify(o.website)), key = (t: string) => (t === 'user_settings' ? 'user_id' : t === 'academic_requirements' ? 'task_id' : 'id')
          const save = (payload: any) => { localStorage.setItem('fake-site', JSON.stringify(site)); return { payload } }, now = new Date().toISOString()
          if (tool === 'read_tables') return { payload: { tables: Object.fromEntries(input.tables.map((t: string) => [t, site[t] ?? []])), next: null } }
          if (tool === 'app_insert') { const D: any = { tasks: { kind: 'task', status: 'todo', priority: 0, links: [], sort_order: 0 }, events: { exdates: [], all_day: false } }, rows = input.rows.map((r: any) => ({ ...D[input.table], ...r, created_at: now, updated_at: now, user_id: 'the-real-account' })); /* as the server does: ownership is never the caller's */ site[input.table] = [...(site[input.table] ?? []), ...rows]; return save({ rows }) }
          if (tool === 'app_update') { const r = site[input.table].find(x => x[key(input.table)] === input.key); if (!r || (input.expected_updated_at && r.updated_at !== input.expected_updated_at)) return { payload: { conflict: r ?? null } }; Object.assign(r, input.patch, { updated_at: now }); return save({ row: r }) }
          if (tool === 'app_delete') { site[input.table] = site[input.table].filter(x => !input.keys.includes(x[key(input.table)])); return save({ deleted: 1 }) }
          refuse('refused by the database', '23514')
        }
        if (o.calendar === 'denied') throw { code: 'not_in_manifest', message: '' }; return { payload: { calendars: [{ id: 'primary', summary: 'Personal (test)' }] } } },
      watchTool(server: string, tool: string, input: any, cb: (e: any) => void) {
        w.__fake.calls.push(`${server}/${tool}`)
        const day = input.startTime.slice(0, 10)
        wait().then(() => cb({ type: 'data', result: { payload: { events: [
          { id: 'g1', status: 'confirmed', summary: '<img src=x onerror=alert(1)> Dentist', htmlLink: 'javascript:alert(1)', start: { dateTime: `${day}T14:00:00+08:00` }, end: { dateTime: `${day}T15:30:00+08:00` } },
          { id: 'g2', status: 'cancelled', summary: 'Cancelled thing', start: { date: day }, end: { date: day } }] } } }))
        return () => {}
      },
    },
  }
  Object.defineProperty(w, 'claude', { value: Object.freeze({ use: async (n: string) => { if (o.silent?.includes(n)) return new Promise(() => {}); return o.without?.includes(n) ? null : caps[n] ? Object.freeze(caps[n]) : null } }) })
}
