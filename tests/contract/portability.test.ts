// Moving records between surfaces: nothing is lost without a word, and nothing is deleted before the new rows are known to fit.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { docBackend, type Doc, type DocStore } from '../../src/data/docBackend'
import { applyImport, backupMessage, differences, exportAll, orphans, planImport, rowProblem, toICS, type Rows } from '../../src/data/portability'
import { supabaseBackend } from '../../src/data/supabaseBackend'
import { DEFAULTS } from '../../src/domain/defaults'
import type { CalendarEvent, TableName } from '../../src/domain/types'

const auth = { accounts: false, getSession: async () => ({ userId: 'owner', email: null }), onAuthChange: () => () => {}, isOwner: async () => true, signIn: async () => {}, signOut: async () => {}, sendPasswordReset: async () => {}, updatePassword: async () => {} }
const store = (rows: Partial<Record<TableName, Record<string, Doc>>>): DocStore => {
  const m = new Map(Object.entries(rows).map(([t, r]) => [t, new Map(Object.entries(r))]))
  const of = (t: TableName) => m.get(t) ?? m.set(t, new Map()).get(t)!
  return { async read(t) { return of(t) }, async fresh(t, k) { return of(t).get(k) ?? null }, async put(t, k, r) { of(t).set(k, r) }, async remove(t, k) { of(t).delete(k) } }
}
const id = (n: number) => `60000000-0000-4000-8000-00000000000${n}`
const task = (n: number, r: object = {}) => ({ ...DEFAULTS.tasks, id: id(n), title: `T${n}`, created_at: '2026-12-20T00:00:00.000Z', updated_at: '2026-12-20T00:00:00.000Z', ...r })

describe('backups', () => {
  it('carry records that cannot be read, say so, and say so again on import', async () => {
    const b = docBackend('claude', store({ tasks: { [id(1)]: task(1), [id(2)]: { title: 'Lost?', due_date: 'someday' } } }), 'owner', auth)
    const s = await exportAll(b)
    expect(s.tables.tasks).toHaveLength(1)
    expect(s.damaged).toMatchObject([{ table: 'tasks', key: id(2), row: { title: 'Lost?', due_date: 'someday' } }])
    expect(backupMessage(s)).toMatch(/1 damaged record could not be read/)
    expect(planImport(JSON.stringify(s), {}, 'merge').errors[0]).toMatch(/1 damaged record in this file/)
    expect(backupMessage({ ...s, damaged: undefined })).toMatch(/^Backup saved\. /)
  })
  it('finds rows left behind by an interrupted delete', () => {
    expect(orphans({ tasks: [task(1), task(2, { parent_id: id(1) }), task(3, { parent_id: id(9) })], habits: [], habit_logs: [{ id: id(4), habit_id: id(5) }] }).map(o => o.key)).toEqual([id(3), id(4)])
  })
  it('a version 1 file gets the defaults of the new columns', () => {
    const v1 = { format: 'lifeos-export', version: 1, tables: { projects: [{ id: id(1), name: 'P', status: 'active', priority: 0, links: [] }], user_settings: [{ timezone: 'Asia/Manila', week_start: 1, appearance: 'dark', default_calendar_view: 'week', default_priority: 0, review_ladder: [1], reminders_enabled: true }] } }
    const p = planImport(JSON.stringify(v1), {}, 'replace')
    expect(p.errors).toEqual([])
    expect(p.rows.projects![0].goal_id).toBeNull()
    expect(p.rows.user_settings![0]).toMatchObject({ plan_start: 480, plan_end: 1320, default_estimate: 45, assistant_auto: [] })
  })
})

describe('comparing two sides', () => {
  it('lists rows with the same id that say something else, and only those', () => {
    const here: Rows = { tasks: [task(1, { due_at: '2026-12-25T01:00:00.000Z', recurrence: { freq: 'weekly', interval: 1 } }), task(2, { title: 'Edited here', due_date: '2026-12-26' }), task(3)], user_settings: [{ ...DEFAULTS.user_settings, user_id: 'owner', default_estimate: 60 }] }
    const there: Rows = { tasks: [task(1, { due_at: '2026-12-25T01:00:00+00:00', recurrence: { interval: 1, freq: 'weekly', until: null }, updated_at: '2026-12-22T00:00:00Z' }), task(2, { title: 'Older' })], user_settings: [{ ...DEFAULTS.user_settings, user_id: id(7) }] }
    expect(differences(here, there).map(d => [d.table, d.key, d.fields])).toEqual([['user_settings', id(7), ['default_estimate']], ['tasks', id(2), ['title', 'due_date']]])
  })
  it('asks about what you decided, not about what LifeOS made or read by itself', () => {
    const at = (h: number) => `2026-12-23T0${h}:00:00.000Z`
    const base: Partial<Record<TableName, object>> = { briefings: { day: '2026-12-23', state: 'ready', made_by: 'open', tried_at: at(1), made_at: at(1), content: { v: 1 } }, source_state: { source: 'google_calendar', account: 'Claude' },
      source_items: { source: 'google_calendar', account: 'Claude', container_id: 'c', external_id: 'e', kind: 'event', title: 'Quiz', status: 'confirmed', seen_at: at(1), start_date: '2026-12-24', end_date: '2026-12-24' } }
    const both = (t: TableName, x: object, y: object) => { const row = (r: object) => ({ ...DEFAULTS[t], ...base[t], id: id(1), created_at: at(0), updated_at: at(0), ...r }); expect(rowProblem(t, row(x))).toBeNull(); return differences({ [t]: [row(x)] }, { [t]: [row(y)] }).map(d => d.fields) }
    expect(both('briefings', { made_at: at(1), tries: 1 }, { made_at: at(2), tries: 3 })).toEqual([])
    expect(both('source_state', { ok_at: at(1), cursors: { a: '1' } }, { ok_at: at(2), cursors: {} })).toEqual([])
    expect(both('source_state', { enabled: true }, { enabled: false })).toEqual([['enabled']])
    expect(both('source_items', { seen_at: at(1), title: 'Quiz' }, { seen_at: at(2), title: 'Quiz 3' })).toEqual([])
    expect(both('source_items', { hidden: true, task_id: id(4) }, { hidden: false, task_id: null })).toEqual([['hidden', 'task_id']])
  })
})

describe('merging a file', () => {
  it('lists a money limit that is not the same, although each side gave it its own id', () => {
    const limit = (n: number, amount: number) => ({ ...DEFAULTS.money_budgets, id: id(n), category: 'Food', monthly_limit: amount })
    const plan = planImport(JSON.stringify({ format: 'lifeos-export', version: 2, tables: { money_budgets: [limit(1, 4000)] } }), { money_budgets: [limit(2, 5000)] } as unknown as Rows, 'merge')
    expect(plan.rows.money_budgets).toEqual([])
    expect(plan.differ!.map(d => [d.table, d.key, d.fields])).toEqual([['money_budgets', id(2), ['monthly_limit']]])
  })
  it('points out records it would skip although they differ, and takes the file’s version only when asked', async () => {
    const b = docBackend('claude', store({ tasks: { [id(1)]: task(1, { notes: 'here' }), [id(2)]: task(2) } }), 'owner', auth), cur = { tasks: await b.list('tasks') } as unknown as Rows
    const file = JSON.stringify({ format: 'lifeos-export', version: 2, tables: { tasks: [task(1, { notes: 'file', due_date: '2026-12-30' }), task(2), task(3)] } }), plan = planImport(file, cur, 'merge')
    expect(plan.differ!.map(d => [d.title, d.fields])).toEqual([['T1', ['notes', 'due_date']]])
    expect(await applyImport(b, plan, 'merge', cur)).toBe(1)
    expect((await b.list('tasks')).find(t => t.id === id(1))!.notes).toBe('here')
    expect(await applyImport(b, { ...plan, rows: {} }, 'merge', cur, plan.differ)).toBe(1)
    expect((await b.list('tasks')).find(t => t.id === id(1))).toMatchObject({ notes: 'file', due_date: '2026-12-30' })
    await expect(applyImport(b, { ...plan, rows: {} }, 'merge', cur, plan.differ)).rejects.toThrow(/changed on another device/) // it is not the version that was compared any more
    expect(planImport(file, cur, 'replace').differ).toBeUndefined()
  })
})

describe('the website on a database without the newer tables', () => {
  afterEach(() => vi.unstubAllGlobals())
  /** Answers like PostgREST on the old schema: unknown tables and columns are refused. */
  function old() {
    const sent: { method: string; path: string; body: any }[] = []
    vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit = {}) => {
      const u = new URL(String(url)), table = u.pathname.split('/').pop()!, body = init.body ? JSON.parse(String(init.body)) : null
      const json = (status: number, x: unknown) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } })
      sent.push({ method: init.method ?? 'GET', path: table, body })
      if (['goals', 'habits', 'habit_logs', 'focus_sessions', 'activity', 'notes', 'money_entries', 'money_budgets', 'syllabi', 'source_items', 'source_state', 'briefings'].includes(table)) return json(404, { code: 'PGRST205', message: `Could not find the table 'public.${table}'` })
      if ([body].flat().some(r => r && ('goal_id' in r || 'plan_start' in r || 'objectives' in r)) || /goal_id|plan_start|objectives/.test(u.search)) return json(400, { code: 'PGRST204', message: 'Could not find the column in the schema cache' })
      return json(200, [body].flat().filter(Boolean))
    })
    return sent
  }
  it('keeps saving projects and preferences, and refuses only what would be lost', async () => {
    old()
    const b = supabaseBackend('https://ref.supabase.co', 'sb_publishable_test')
    expect(await b.insert('projects', [{ id: id(1), name: 'P', goal_id: null }])).toEqual([{ id: id(1), name: 'P' }])
    expect(await b.update('user_settings', id(1), { plan_start: 480, default_estimate: 45, display_name: 'M' })).toEqual({ display_name: 'M' })
    await expect(b.update('projects', id(1), { goal_id: id(2) })).rejects.toThrow(/needs its latest update/)
    await expect(b.update('user_settings', id(1), { plan_start: 540 })).rejects.toThrow(/needs its latest update/)
    await expect(b.insert('goals', [{ title: 'G' }])).rejects.toThrow(/needs its latest update/)
    expect(await b.list('goals')).toEqual([])
    expect(await b.insert('subjects', [{ id: id(3), name: 'S', objectives: null }])).toEqual([{ id: id(3), name: 'S' }])
    await expect(b.update('subjects', id(3), { objectives: 'Analyse a frame' })).rejects.toThrow(/needs its latest update/)
    expect(await b.list('briefings')).toEqual([])
  })
  it('a full replacement is refused before the first delete when it could not be finished', async () => {
    const sent = old(), b = supabaseBackend('https://ref.supabase.co', 'sb_publishable_test')
    const plan = { rows: { goals: [{ id: id(1), title: 'G' }] }, summary: [], errors: [] }
    await expect(applyImport(b, plan, 'replace', { tasks: [task(1)] })).rejects.toMatchObject({ untouched: true })
    expect(sent.filter(s => s.method === 'DELETE')).toEqual([])
    await applyImport(b, { ...plan, rows: { projects: [{ id: id(1), name: 'P', goal_id: null }] } }, 'replace', { tasks: [task(1)] }) // nothing new in it: works
    expect(sent.filter(s => s.method === 'DELETE').map(s => s.path)).toEqual(['tasks'])
  })
})

describe('the calendar file', () => {
  const event = (x: object) => ({ ...DEFAULTS.events, id: id(1), title: 'Class', kind: 'class', exdates: [], ...x }) as unknown as CalendarEvent
  const lines = (e: CalendarEvent, tz: string) => toICS([e], [], tz).split('\r\n')
  const weekday = (line: string) => new Date(`${line.replace(/^.*:(\d{4})(\d\d)(\d\d).*$/, '$1-$2-$3')}T00:00:00Z`).getUTCDay()
  it('keeps a class of Monday 7:00 AM in Manila on Monday at 7:00 AM', () => {
    const f = lines(event({ start_at: '2027-01-03T23:00:00.000Z', end_at: '2027-01-04T00:30:00.000Z', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1], until: '2027-05-31' }, exdates: ['2027-01-11'] }), 'Asia/Manila')
    expect(f).toEqual(expect.arrayContaining(['DTSTART;TZID=Asia/Manila:20270104T070000', 'DTEND;TZID=Asia/Manila:20270104T083000', 'EXDATE;TZID=Asia/Manila:20270111T070000', 'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO;UNTIL=20270531T155900Z']))
    expect(weekday(f.find(l => l.startsWith('DTSTART;'))!)).toBe(1)
    expect(f.slice(f.indexOf('BEGIN:VTIMEZONE'), f.indexOf('END:VTIMEZONE') + 1)).toEqual(['BEGIN:VTIMEZONE', 'TZID:Asia/Manila', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'END:STANDARD', 'END:VTIMEZONE'])
  })
  it('knows the changes of the clock where there are any', () => {
    const f = lines(event({ start_at: '2026-01-05T12:00:00.000Z', end_at: '2026-01-05T13:00:00.000Z', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1], until: '2027-04-30' } }), 'America/New_York').join('\n')
    expect(f).toContain('DTSTART;TZID=America/New_York:20260105T070000')
    expect(f).toContain('BEGIN:DAYLIGHT\nDTSTART:20260308T020000\nTZOFFSETFROM:-0500\nTZOFFSETTO:-0400\nEND:DAYLIGHT')
    expect(f).toContain('BEGIN:STANDARD\nDTSTART:20261101T020000\nTZOFFSETFROM:-0400\nTZOFFSETTO:-0500\nEND:STANDARD')
    expect(f).toContain('BEGIN:DAYLIGHT\nDTSTART:20270314T020000')
  })
  it('starts a series on the first day that fits it, and leaves single events as they were', () => {
    const late = lines(event({ start_at: '2027-01-06T01:00:00.000Z', end_at: '2027-01-06T02:00:00.000Z', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1, 5] } }), 'Asia/Manila') // a Wednesday
    expect(late).toEqual(expect.arrayContaining(['DTSTART;TZID=Asia/Manila:20270108T090000', 'DTEND;TZID=Asia/Manila:20270108T100000']))
    const days = lines(event({ all_day: true, start_date: '2027-01-06', end_date: '2027-01-07', start_at: null, end_at: null, recurrence: { freq: 'weekly', interval: 1, byWeekday: [5] } }), 'Asia/Manila')
    expect(days).toEqual(expect.arrayContaining(['DTSTART;VALUE=DATE:20270108', 'DTEND;VALUE=DATE:20270110']))
    const one = lines(event({ start_at: '2027-01-03T23:00:00.000Z', end_at: '2027-01-04T00:30:00.000Z', recurrence: null }), 'Asia/Manila')
    expect(one).toContain('DTSTART:20270103T230000Z')
    expect(one.join()).not.toContain('VTIMEZONE')
  })
})
