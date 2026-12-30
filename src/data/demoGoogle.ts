// Made-up answers of Google Calendar and Google Classroom, for the demo, the tests and the private preview. No account is behind them and no person is meant.
// They go through the same reading, comparing and saving as real answers, so “new”, “was Tuesday” and “late” on the screens were worked out, not typed in.
import { addDays, localDate, today, weekday, zoned } from '../domain/dates'
import { DEFAULTS } from '../domain/defaults'
import { makeBriefing } from '../domain/briefing'
import { applied, eventSeen, outcome, outside, stateId, workSeen, type From, type Seen } from '../domain/sources'
import { TABLE_ORDER, type ISODate, type SourceContainer, type SourceItem, type SourceState } from '../domain/types'
import { view, type WorldData } from '../domain/view'
import { session, type Platform } from '../platform'
import type { Backend } from './backend'
import { keepReading } from './keep'

const TZ = 'Asia/Manila', id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`
const CALENDAR = 'Claude', SCHOOL = 'School account', KEY = 'lifeos-demo-google'
const CALENDARS = [['personal', 'Personal'], ['society', 'Engineering society'], ['holidays', 'Public holidays']] as const
const CLASSES = [['ce101', 'Structural Analysis', id(101)], ['ce102', 'Fluid Mechanics', id(102)], ['ce103', 'Engineering Surveying', id(103)]] as const
/** 0: yesterday at 7 AM, the first reading. 1: this morning. 2: after “Check now”. */
type Stage = 0 | 1 | 2

const link = 'https://calendar.google.com/calendar/', course = 'https://classroom.google.com/'
const timed = (key: string, summary: string, day: ISODate, from: string, to: string, more: object = {}) => ({ id: key, summary, status: 'confirmed', htmlLink: link, start: { dateTime: zoned(day, from, TZ), timeZone: TZ }, end: { dateTime: zoned(day, to, TZ), timeZone: TZ }, ...more })
function events(stage: Stage, d0: ISODate, from: ISODate, to: ISODate): Seen[] {
  const own = (n: number) => addDays(d0, n), weekly = Array.from({ length: 60 }, (_, i) => addDays(from, i)).filter(d => d <= to && weekday(d) === 6)
  const personal = [
    timed('consultation', 'Consultation: bridge model', own(0), '16:30', '17:00', { location: 'Faculty room 3' }),
    timed('org', 'Org meeting', own(0), '15:00', '16:00'), // also typed into LifeOS: it must stand there once
    stage < 2 ? timed('dentist', 'Dentist', own(2), '14:00', '15:00', { location: 'Dental clinic, second floor' }) : timed('dentist', 'Dentist', own(2), '15:30', '16:30', { location: 'Dental clinic, second floor' }),
    ...weekly.map(d => timed(`badminton-${d}`, 'Badminton', d, '16:00', '18:00', { location: 'Covered court' })),
  ], society = [
    timed('assembly', 'General assembly', own(1), '17:30', '18:30', { location: 'Audio-visual room' }),
    stage < 1 ? timed('visit', 'Site visit: flyover works', own(4), '13:00', '16:00', { location: 'North gate' }) : timed('visit', 'Site visit: flyover works', own(4), '14:00', '17:00', { location: 'North gate' }),
    { id: 'foundation', summary: 'Foundation day', status: 'confirmed', transparency: 'transparent', htmlLink: link, start: { date: own(6) }, end: { date: own(7) } },
  ], made = zoned(own(-20), '08:00', TZ)
  const seen = (list: object[], [key, name]: readonly [string, string]) => list.flatMap(e => eventSeen({ created: made, updated: made, ...e }, { source: 'google_calendar', account: CALENDAR, id: key, name }, TZ) ?? [])
  const inside = (s: Seen) => (s.start_date ?? localDate(s.start_at!, TZ)) <= to && (s.end_date ?? localDate(s.end_at!, TZ)) >= from
  return [...seen(personal, CALENDARS[0]), ...seen(society, CALENDARS[1])].filter(inside)
}

const due = (day: ISODate, time: string) => { const t = new Date(zoned(day, time, TZ)); return { dueDate: { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1, day: t.getUTCDate() }, dueTime: { hours: t.getUTCHours(), minutes: t.getUTCMinutes() } } } // Classroom names deadlines in UTC
function work(stage: Stage, d0: ISODate): Seen[] {
  const own = (n: number) => addDays(d0, n), list: [string, number, string, object, string?, boolean?][] = [
    ['ps4', 0, 'Problem set 4: indeterminate beams', due(own(1), '23:59')],
    ['plate5', 0, 'Plate 5: shear and moment diagrams', due(own(stage ? 4 : 3), '23:59')],
    ['guide7', 0, 'Reading guide: chapter 7', {}],
    ['ps3', 0, 'Problem set 3', due(own(-12), '23:59'), 'TURNED_IN'],
    ['lab', 1, 'Lab report: Reynolds experiment', due(own(5), '17:00')],
    ...(stage ? [['quiz3', 1, 'Quiz 3: flow in pipes', due(own(2), '10:00')] as [string, number, string, object]] : []),
    ['notes2', 2, 'Field notes 2: closed traverse', due(own(-1), '23:59'), 'CREATED', stage > 0],
    ...(stage > 1 ? [['ps5', 0, 'Problem set 5: moment distribution', due(own(7), '23:59')] as [string, number, string, object]] : []),
  ]
  return list.flatMap(([key, n, title, when, state = 'CREATED', late = false]) => { const [c, name] = CLASSES[n], from: From = { source: 'google_classroom', account: SCHOOL, id: c, name }
    return workSeen({ id: key, title, state: 'PUBLISHED', alternateLink: course, updateTime: zoned(own(-2), '09:00', TZ), ...when }, { state, late }, from) ?? [] })
}

/** The rows a LifeOS would hold whose sources were read yesterday at 7 AM and again a few minutes ago, with yesterday’s briefing. */
export function googleRows(rows: Record<string, unknown[] | undefined>, now = new Date()): { source_items: SourceItem[]; source_state: Partial<SourceState>[]; briefings: object[] } {
  const d0 = today(TZ, now), first = zoned(addDays(d0, -1), '07:00', TZ), second = new Date(+now - 6 * 60_000).toISOString(), to = addDays(d0, 15), base = { user_id: String((rows.user_settings![0] as { user_id: string }).user_id), created_at: first, updated_at: second }
  const calendars: SourceContainer[] = CALENDARS.map(([key, name]) => ({ id: key, name, on: key !== 'holidays', subject_id: null })), classes: SourceContainer[] = CLASSES.map(([key, name, subject_id]) => ({ id: key, name, on: true, subject_id }))
  const read = (source: 'google_calendar' | 'google_classroom', account: string, containers: SourceContainer[], seen: (stage: Stage) => Seen[]) => {
    const complete = containers.filter(c => c.on).map(c => c.id), window = source === 'google_calendar' ? { from: addDays(d0, -1), to } : null, one = { at: first, tz: TZ, source, account, seen: seen(0), complete, window, before: {} }
    const s0 = { ...DEFAULTS.source_state, ...base, id: stateId(source, account), source, account, containers, ...outcome({ containers, cursors: {}, baseline_at: null }, { at: first, complete }) } as SourceState
    const was = applied([], one).map(r => (r.external_id === 'plate5' ? { ...r, task_id: id(23) } : r)), is = applied(was, { ...one, at: second, seen: seen(1), before: s0.cursors })
    return { was, is, s0, s1: { ...s0, ...outcome(s0, { at: second, complete }) } }
  }
  const cal = read('google_calendar', CALENDAR, calendars, s => events(s, d0, addDays(d0, -1), to)), school = read('google_classroom', SCHOOL, classes, s => work(s, d0))
  const data = Object.fromEntries(TABLE_ORDER.map(t => [t, (rows[t] ?? []).map(r => ({ ...DEFAULTS[t], ...(r as object) }))])) as unknown as WorldData & { user_settings: never[] }
  const items = [...cal.was, ...school.was].map(r => ({ ...r, user_id: base.user_id })), states = [cal.s0, school.s0], morning = new Date(+new Date(first) + 40_000)
  const v = view({ data, now: morning, tz: TZ, settings: data.user_settings[0], external: outside(items, states, data.tasks, TZ) }), { state, content } = makeBriefing(v, { items, states, past: [] }), made = morning.toISOString()
  return {
    source_items: [...cal.is, ...school.is].map(r => ({ ...r, user_id: base.user_id })), source_state: [cal.s1, school.s1],
    briefings: [{ ...base, id: id(700), day: addDays(d0, -1), state, made_by: 'open', tries: 1, tried_at: made, made_at: made, error: null, content, seen_at: new Date(+morning + 300_000).toISOString() }],
  }
}

const pause = () => new Promise(r => setTimeout(r, 350))
/** The made-up answers instead of any real connection. The first “Check now” brings one more assignment and one moved event. */
export function demoGoogle(db: Backend, remember: boolean): Partial<Platform> {
  let stage: Stage = remember && session.get(KEY) === '2' ? 2 : 1
  const next = () => { stage = 2; if (remember) session.set(KEY, '2') }
  return {
    calendar: {
      account: CALENDAR,
      async calendars() { await pause(); return CALENDARS.map(([key, name]) => ({ id: key, name })) },
      async read(which, from, to, _tz, fresh) { if (fresh) next(); await pause(); return { seen: events(stage, today(TZ), from, to).filter(s => which.some(c => c.id === s.container_id)), complete: which.map(c => c.id), at: new Date().toISOString() } },
    },
    google: {
      async refresh() { next(); await pause(); await keepReading(db, stateId('google_classroom', SCHOOL), { seen: work(stage, today(TZ)), complete: CLASSES.map(c => c[0]), at: new Date().toISOString(), window: null }, TZ) },
      /** Google's question is answered with yes at once. A new account has one empty calendar or class. */
      async connect(source, account) {
        await pause()
        const key = stateId(source, account), old = (await db.list('source_state')).find(s => s.id === key), containers = old?.containers ?? [{ id: 'primary', name: source === 'google_calendar' ? 'Main calendar' : 'Reading club (demo)', on: true, subject_id: null }], good = { status: 'ok' as const, error: null, enabled: true, tried_at: new Date().toISOString(), ok_at: new Date().toISOString() }
        if (old) await db.update('source_state', key, good)
        else await db.insert('source_state', [{ id: key, source, account, containers, baseline_at: good.ok_at, ...good }])
        location.hash = `/settings?part=connections&connected=${source}`
      },
      async disconnect() { await pause(); return { ended: true, shared: false } },
    },
  }
}
/** The browser tests ask for it with `?google`; everywhere else the made-up sources are there from the start. */
export const wantsGoogle = (sample: boolean) => sample || import.meta.env.MODE !== 'e2e' || !!session.get(KEY) || (new URLSearchParams(location.search).has('google') && (session.set(KEY, '1'), true))
