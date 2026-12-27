// Expected values are worked out by hand. "Now" is Wednesday 2026-12-23, 10:00 in Manila. All data is synthetic.
import { describe, expect, it } from 'vitest'
import { captureRows, describeCapture, parseCapture, type CaptureContext } from './capture'
import { busySlots, dayLoad, nextAction, planDay, windowFor } from './plan'
import { moveCard, resolveLayout } from './layout'
import { search } from './search'
import { calItem, eventSeen } from './sources'
import { estimateAccuracy, habitAdherence, onTime, workload } from './insights'
import { expected } from './habits'
import { clashes, parseDays, parseSchedule, parseTimes } from './schedule'
import { checkActions, mayApply, undoFor, writeFor } from './assistant'
import { nextTaskOccurrence } from './recurrence'
import { stableId } from './ids'
import { itemsInRange } from './calendar'
import { DEFAULTS } from './defaults'
import { brief, tools } from '../features/claude'
import type { CalendarEvent, Habit, Task, UserSettings } from './types'
/** Events as Google Calendar sends them, as LifeOS shows them. */
const toItems = (events: unknown[], tz: string) => events.flatMap(e => { const s = eventSeen(e, { source: 'google_calendar', account: 'Claude', id: 'primary', name: 'Personal' }, tz); return (s && s.status !== 'cancelled' && calItem(s as never, tz)) || [] })

const tz = 'Asia/Manila', now = new Date('2026-12-23T02:00:00Z'), d0 = '2026-12-23'
const ctx: CaptureContext = { tz, now, categories: [], subjects: [{ id: 's1', code: 'CE 411', name: 'Structural Theory', archived: false }], projects: [{ id: 'p1', name: 'Truss bridge model', status: 'active' }] }
const P = (s: string) => parseCapture(s, ctx)
const T = (id: string, x: Partial<Task> = {}) => ({ ...DEFAULTS.tasks, id, title: id, created_at: '2026-12-01T00:00:00Z', updated_at: '', ...x }) as Task
const settings = { plan_start: 480, plan_end: 1320, default_estimate: 45 }

describe('capture', () => {
  it('reads subject, day, time and priority', () => expect(P('Quiz 3 #CE411 fri 9am p1')).toMatchObject({ kind: 'requirement', title: 'Quiz 3', date: '2026-12-25', time: '09:00', priority: 4, subject_id: 's1', requirement_type: 'quiz' }))
  it('reads a time range as an event', () => expect(P('Group meeting tomorrow 1-3pm')).toMatchObject({ kind: 'event', title: 'Group meeting', date: '2026-12-24', time: '13:00', endTime: '15:00' }))
  it('reads effort and keeps numbers in the title', () => expect(P('Read chapter 4 for 45m')).toMatchObject({ kind: 'task', title: 'Read chapter 4', estimate: 45, date: null }))
  it.each([ // text that looks like a mark but means something else stays in the title
    ['Design 3m beam', {}], ['Survey 100 m line', {}], ['Design footing for 6m span', {}], ['Stake out 100m', {}], ['Call Tom about notes', {}], ['Finish 1/2 of plate 3', {}], ['Print sheet 1/4', {}], ['read p1', {}], ['read chapter p1-3', {}],
    ['gym mon-fri 6am', { title: 'gym mon-fri', time: '06:00' }], ['site visit dec 26-28', {}], ['site visit 26-28 dec', {}], ['trip dec 30 - jan 2', {}],
  ])('leaves “%s” as written', (text, x) => expect(P(text)).toMatchObject({ title: text, estimate: null, priority: null, recurrence: null, ...(!Object.keys(x).length && { date: null, spans: [] }), ...x }))
  it('says what it did with several days', () => { expect(P('site visit dec 26-28').notes[0]).toMatch(/choose Event/); expect(P('gym mon-fri 6am').notes[0]).toMatch(/“every mon-fri”/) })
  it.each([
    ['Consultation every monday until mar 5', { title: 'Consultation', date: '2026-12-28', recurrence: { freq: 'weekly', interval: 1, byWeekday: [1], until: '2027-03-05', anchor: '2026-12-28' }, notes: [] }],
    ['gym every mon-fri 6am', { title: 'gym', recurrence: { byWeekday: [1, 2, 3, 4, 5] }, time: '06:00', date: '2026-12-24' }], ['stretch daily until jan 31', { title: 'stretch', date: d0, recurrence: { freq: 'daily', until: '2027-01-31' } }],
    ['quiz tom 9am', { title: 'quiz', date: '2026-12-24', time: '09:00' }], ['pass plate tom', { date: '2026-12-24' }], ['essay 45min', { estimate: 45 }], ['essay fri for 90m #x', { estimate: 90, title: 'essay #x' }], ['essay fri for 45m', { estimate: 45, date: '2026-12-25' }],
    ['pay dues 1/15', { date: '2027-01-15' }], ['study p2', { priority: 3, title: 'study' }], ['jan 5 - 2 plates', { date: '2027-01-05' }], ['wait until friday', { date: '2026-12-25', recurrence: null }],
  ])('reads “%s”', (text, x) => expect(P(text)).toMatchObject(x))
  it('takes quoted text literally', () => expect(P('"Friday report" tomorrow')).toMatchObject({ title: 'Friday report', date: '2026-12-24' }))
  it.each([
    ['study group tomorrow 1:00-2:30', '13:00', '14:30', '1:00 to 2:30 is read as 1:00 PM to 2:30 PM.'], ['meet Ana tomorrow 3:00', '15:00', null, '3:00 is read as 3:00 PM.'], ['plates tomorrow 5:00-6:30', '17:00', '18:30', '5:00 to 6:30 is read as 5:00 PM to 6:30 PM.'],
    ['site work tomorrow 8:00-5:00', '08:00', '17:00', '8:00 to 5:00 is read as 8:00 AM to 5:00 PM.'], ['review tomorrow 11:00-1:00', '11:00', '13:00', '11:00 to 1:00 is read as 11:00 AM to 1:00 PM.'],
    ['class tomorrow 7:00-8:30', '07:00', '08:30', null], ['run tomorrow 6:15', '06:15', null, null], ['flight tomorrow 02:00', '02:00', null, null], ['call tomorrow 14:00', '14:00', null, null], ['night shift tomorrow 22:00-6:00', '22:00', '06:00', null], ['group tomorrow 11-1pm', '11:00', '13:00', null],
  ])('reads a time without AM or PM as a waking hour, and says so: %s', (text, time, endTime, note) => { const c = P(text); expect([c.time, c.endTime, c.notes[0] ?? null]).toEqual([time, endTime, note]) })
  it('starts a weekly repeat today when the time is still ahead', () => expect(P('Gym every mon wed fri 5:30pm')).toMatchObject({ title: 'Gym', date: d0, time: '17:30', recurrence: { freq: 'weekly', byWeekday: [1, 3, 5], anchor: d0 } }))
  it('moves a past date to next year and says so', () => { const c = P('Pay rent Jan 5'); expect(c.date).toBe('2027-01-05'); expect(c.notes).toHaveLength(1) })
  it('keeps plain text whole', () => expect(P('call the registrar about units')).toMatchObject({ kind: 'inbox', title: 'call the registrar about units', spans: [] }))
  it('says how it reads the line', () => {
    const say = (s: string, k: 'task' | 'requirement' | 'event') => describeCapture(P(s), k, d0).replace(/\u00a0/g, ' ')
    expect(say('study tomorrow 7pm for 1h', 'task')).toBe('Planned tomorrow, 7:00 PM, for 1 h')
    expect(say('Quiz 3 fri 9am 45min', 'requirement')).toBe('Due Fri, Dec 25, 9:00 AM')
    expect(say('meeting tomorrow 1-3pm', 'event')).toBe('Event tomorrow, 1:00 PM to 3:00 PM')
  })
  it('separates a deadline from a planned block', () => {
    const rows = (s: string) => { const c = P(s); return (captureRows(c, 'task', s, tz, 0, () => null) as { row: Partial<Task> }).row }
    expect(rows('submit plate by 11:59pm tomorrow')).toMatchObject({ due_at: '2026-12-24T15:59:00.000Z' })
    expect(rows('study fluids tomorrow 7pm for 1h')).toMatchObject({ scheduled_start: '2026-12-24T11:00:00.000Z', scheduled_end: '2026-12-24T12:00:00.000Z', estimate_min: 60 })
    expect(rows('lab report fri 5pm 2h')).toMatchObject({ due_at: '2026-12-25T09:00:00.000Z', estimate_min: 120 })
    const quiz = 'Quiz 3 #CE411 fri 9am 45min', r = captureRows(P(quiz), 'requirement', quiz, tz, 0, () => null) as { row: Partial<Task> }
    expect(r.row).toMatchObject({ due_at: '2026-12-25T01:00:00.000Z', estimate_min: 45 }); expect(r.row.scheduled_start).toBeUndefined()
  })
})

describe('planning', () => {
  const cls = { ...DEFAULTS.events, id: 'c', kind: 'class', title: 'Class', start_at: '2026-12-23T05:00:00Z', end_at: '2026-12-23T06:30:00Z', created_at: '', updated_at: '' } as CalendarEvent // 13:00-14:30
  const tasks = [T('a', { focus_date: d0, estimate_min: 60 }), T('b', { due_date: d0, estimate_min: 120 })]
  const items = itemsInRange([cls], tasks, d0, d0, tz)
  it('measures the day', () => expect(dayLoad(tasks, items, d0, now, tz, settings)).toEqual({ free: 750, committed: 90, planned: 0, demand: 180, assumed: 0, over: 0 }))
  it('never overlaps a commitment', () => expect(planDay({ tasks, items, day: d0, now, tz, settings }).blocks.map(b => [b.task.id, b.start, b.end])).toEqual([
    ['a', '2026-12-23T02:00:00.000Z', '2026-12-23T03:00:00.000Z'], ['b', '2026-12-23T06:30:00.000Z', '2026-12-23T08:30:00.000Z']]))
  it('counts what is left of something that began the day before', () => {
    const night = { ...cls, id: 'n', start_at: '2026-12-22T15:00:00Z', end_at: '2026-12-22T18:00:00Z' } // 23:00 to 02:00
    expect(busySlots(itemsInRange([night], [], d0, d0, tz), d0, { start: 0, end: 1440 })).toEqual([{ start: 0, end: 120 }])
  })
  it('ends the day at midnight, and the planning hours where they are asked for', () => {
    expect(windowFor('2026-12-22', now, tz)).toEqual({ start: 1440, end: 1440 })
    expect(windowFor('2026-12-24', now, tz)).toEqual({ start: 0, end: 1440 })
    expect(windowFor(d0, new Date('2026-12-23T15:58:00Z'), tz)).toEqual({ start: 1440, end: 1440 }) // 23:58
    expect(windowFor(d0, new Date('2026-12-22T16:00:00Z'), tz)).toEqual({ start: 0, end: 1440 }) // 00:00
  })
  it('has no window left for a past day or after planning hours', () => {
    expect(windowFor('2026-12-22', now, tz, settings)).toEqual({ start: 1320, end: 1320 })
    expect(windowFor(d0, new Date('2026-12-23T15:00:00Z'), tz, settings)).toEqual({ start: 1320, end: 1320 }) // 23:00
    expect(planDay({ tasks, items, day: d0, now: new Date('2026-12-23T15:00:00Z'), tz, settings })).toMatchObject({ blocks: [], unplaced: [{ why: 'No free time left in your planning hours' }, {}] })
  })
  it('finishes before a timed deadline, or says why it cannot', () => {
    const due = [T('x', { due_at: '2026-12-23T03:00:00Z', estimate_min: 90 })] // due 11:00, now 10:00
    expect(planDay({ tasks: due, items: [], day: d0, now, tz, settings }).blocks).toMatchObject([{ minutes: 60, partial: 90, end: '2026-12-23T03:00:00.000Z' }])
  })
  it('leaves work alone that is planned for a later day', () => {
    const t = T('l', { focus_date: d0, scheduled_start: '2026-12-24T01:00:00Z', scheduled_end: '2026-12-24T02:00:00Z' })
    expect(planDay({ tasks: [t], items: [], day: d0, now, tz, settings })).toMatchObject({ blocks: [], unplaced: [{ why: 'Already planned for Thu, Dec 24' }] })
    expect(dayLoad([t], [], d0, now, tz, settings).demand).toBe(0)
  })
  it('lets a deadline later today go first only when it has to', () => {
    const long = T('long', { due_date: '2026-12-20', estimate_min: 240 })
    const order = (due_at: string) => planDay({ tasks: [long, T('soon', { due_at, estimate_min: 45 })], items: [], day: d0, now, tz, settings }).blocks.map(b => b.task.id)
    expect(order('2026-12-23T03:00:00Z')).toEqual(['soon', 'long']) // due 11:00: the long task would take its only time
    expect(order('2026-12-23T12:00:00Z')).toEqual(['long', 'soon']) // due 20:00: there is time for both
  })
  it('explains the next action', () => expect(nextAction(tasks, items, now, tz)).toMatchObject({ task: { id: 'a' }, gap: 180, why: ['One of your priorities', 'Fits the 3 h before what comes next'] }))
})

describe('measurements', () => {
  it('counts unfinished deadlines as late', () => expect(onTime([T('x', { due_date: '2026-12-21', status: 'completed', completed_at: '2026-12-21T10:00:00Z' }),
    T('y', { due_date: '2026-12-21', status: 'completed', completed_at: '2026-12-22T10:00:00Z' }), T('z', { due_date: '2026-12-22' })], '2026-12-21', d0, now, tz)).toEqual({ met: 1, total: 3, rate: 1 / 3 }))
  it('withholds accuracy below five samples', () => expect(estimateAccuracy([T('q', { status: 'completed', estimate_min: 30 })], [{ id: 'f', task_id: 'q', subject_id: null, started_at: '2026-12-22T01:00:00Z', ended_at: '2026-12-22T01:45:00Z', created_at: '', updated_at: '' }])).toMatchObject({ n: 1, ratio: null, rows: [{ actual: 45, ratio: 1.5 }] }))
  it('counts what is left of today, backlog included', () => {
    const load = workload([T('late', { due_date: '2026-12-01', estimate_min: 90 }), T('new', { due_date: d0, estimate_min: 30 })], [], d0, 2, tz, settings, now)
    expect(load.map(d => [d.demand, d.free, d.tasks])).toEqual([[120, 840, 2], [0, 1440, 0]]) // 10:00 to midnight are left
  })
  it('does not let a log on another day make up for a planned one', () => {
    const h = { ...DEFAULTS.habits, id: 'h', name: 'Run', start_date: '2026-12-01', weekdays: [1, 3, 5] } as Habit, log = (d: string) => ({ id: d, habit_id: 'h', log_date: d, amount: null, created_at: '', updated_at: '' })
    expect(habitAdherence([h], ['2026-12-15', '2026-12-17', '2026-12-19'].map(log), '2026-12-14', '2026-12-20', d0)).toEqual({ done: 0, planned: 3, rate: 0 })
    expect(habitAdherence([h], ['2026-12-14', '2026-12-17'].map(log), '2026-12-14', '2026-12-20', d0)).toMatchObject({ done: 1, planned: 3 })
    expect(habitAdherence([{ ...h, weekdays: [], times_per_week: 3 }], ['2026-12-15', '2026-12-17'].map(log), '2026-12-14', '2026-12-20', d0)).toMatchObject({ done: 2, planned: 3 })
  })
  it('counts planned habit days', () => {
    const h = { ...DEFAULTS.habits, id: 'h', name: 'Run', start_date: '2026-12-01', weekdays: [1, 3, 5] } as Habit
    expect(expected(h, '2026-12-21', '2026-12-23')).toBe(2)
    expect(expected({ ...h, weekdays: [], times_per_week: 3 }, '2026-12-21', '2026-12-27')).toBe(3)
  })
})

describe('Today cards, search and connected calendars', () => {
  it('keeps an old arrangement working when cards are added or removed', () => {
    const l = resolveLayout({ order: ['habits', 'retired-card', 'work', 'habits'], hidden: ['done', 'nope'] })
    expect(l.order).toEqual(['habits', 'inbox', 'projects', 'work', 'reviews', 'done', 'upcoming']); expect([...l.hidden]).toEqual(['done'])
    expect(moveCard(resolveLayout(null).order, 'reviews', -1).slice(0, 2)).toEqual(['reviews', 'work'])
    expect(moveCard(resolveLayout(null).order, 'work', -1)).toEqual(resolveLayout(null).order)
  })
  it('needs every word, ignores accents, and puts open work first', () => {
    const data = { tasks: [T('1', { title: 'Beam sketch', status: 'completed', completed_at: '2026-12-01T00:00:00Z' }), T('2', { title: 'Señal beam report' })], events: [], projects: [], subjects: [], goals: [], study_topics: [], inbox_items: [], notes: [] }
    expect(search('beam', data, [], tz, d0).map(h => h.id)).toEqual(['2', '1']); expect(search('senal beam', data, [], tz, d0).map(h => h.id)).toEqual(['2']); expect(search('beam zzz', data, [], tz, d0)).toEqual([])
  })
  it('reads Google events: exclusive all-day ends, free time, and nothing unusable', () => {
    const r = toItems([{ id: 'a', summary: 'Trip', start: { date: '2026-12-23' }, end: { date: '2026-12-25' }, htmlLink: 'https://calendar.google.com/x' }, { id: 'b', transparency: 'transparent', start: { dateTime: '2026-12-23T09:00:00+08:00' }, end: { dateTime: '2026-12-23T10:00:00+08:00' }, htmlLink: 'javascript:x' },
      { id: 'c', status: 'cancelled', start: { date: d0 }, end: { date: d0 } }, { id: 'd', start: { dateTime: 'x' }, end: { dateTime: 'y' } }, null], tz)
    expect(r).toMatchObject([{ allDay: true, date: '2026-12-23', endDate: '2026-12-24', url: 'https://calendar.google.com/x' }, { title: '(no title)', free: true, startMin: 540, endMin: 600, url: undefined }])
    expect(busySlots(r, d0, { start: 480, end: 1320 })).toEqual([])
  })
})

describe('schedule import', () => {
  it('reads registrar day codes', () => { expect(parseDays('TTH')).toEqual([2, 4]); expect(parseDays('MTH')).toEqual([1, 4]); expect(parseDays('MWF')).toEqual([1, 3, 5]); expect(parseDays('XYZ')).toBeNull(); expect(parseDays('M-F')).toEqual([1, 2, 3, 4, 5]); expect(parseDays('Mon-Sat')).toEqual([1, 2, 3, 4, 5, 6]); expect(parseDays('M-W-F')).toEqual([1, 3, 5]); expect(parseDays('T-TH')).toEqual([2, 4]) })
  it('reads times, and never puts a class at night by accident', () => {
    expect(parseTimes('7:00-8:30AM')).toEqual({ start: '07:00', end: '08:30' }); expect(parseTimes('11:00-1:00 PM')).toEqual({ start: '11:00', end: '13:00' }); expect(parseTimes('13:00-14:30')).toEqual({ start: '13:00', end: '14:30' })
    expect(parseTimes('1:00-2:30')).toEqual({ start: '13:00', end: '14:30', guessed: true }); expect(parseTimes('11:30-1:00')).toEqual({ start: '11:30', end: '13:00', guessed: true }); expect(parseTimes('9:00-8:00')).toEqual({ start: '09:00', end: '20:00', guessed: true })
  })
  it('reads tab and pipe tables and reports what it cannot read', () => {
    const r = parseSchedule('Code\tTitle\tUnits\tSchedule\nCE 411\tStructural Theory\t3\tMWF 7:00AM-8:00AM\tRM 301\tEngr. Sample Person\nMATH 101 | Calculus | 4 | TTH 1:00-2:30 PM | LB 204\nPE 104 Swimming')
    expect(r.subjects).toEqual([
      { code: 'CE 411', name: 'Structural Theory', units: 3, professor: 'Engr. Sample Person', meetings: [{ days: [1, 3, 5], start: '07:00', end: '08:00', room: 'RM 301' }] },
      { code: 'MATH 101', name: 'Calculus', units: 4, professor: null, meetings: [{ days: [2, 4], start: '13:00', end: '14:30', room: 'LB 204' }] }])
    expect(r.issues).toHaveLength(1)
    expect(clashes(r.subjects)).toEqual([])
  })
})

describe('schedule import, layouts that were read wrongly before', () => {
  const m = (text: string) => { const r = parseSchedule(text); return { list: r.subjects.map(s => `${s.code ?? '-'} | ${s.name} | ${s.meetings.map(x => `${x.days.join('')} ${x.start}-${x.end}${x.room ? ` ${x.room}` : ''}`).join('; ')}`), issues: r.issues } }
  it('a range of days', () => expect(m('CE 411 Theory 3 M-F 8:00-9:00AM')).toEqual({ list: ['CE 411 | Theory | 12345 08:00-09:00'], issues: [] }))
  it('days after the times', () => expect(m('CE 411 Theory 7:00-8:00AM MWF 9:00-10:30AM TTH')).toEqual({ list: ['CE 411 | Theory | 135 07:00-08:00; 24 09:00-10:30'], issues: [] }))
  it('days before the times', () => expect(m('CE 411 Theory MWF 7:00-8:00AM TTH 9:00-10:30AM RM 5')).toEqual({ list: ['CE 411 | Theory | 135 07:00-08:00; 24 09:00-10:30 RM 5'], issues: [] }))
  it('no AM or PM: assumed, and listed', () => { const r = m('CE 411 Theory MWF 1:00-2:30'); expect(r.list).toEqual(['CE 411 | Theory | 135 13:00-14:30']); expect(r.issues).toEqual([expect.stringMatching(/no AM or PM/)]) })
  it('two days with a dash: listed for checking', () => expect(m('CE 411 Theory T-TH 8:00-9:00AM').issues).toEqual([expect.stringMatching(/Tuesday and Thursday, not the days between/)]))
  it('numbers that are not times', () => expect(m('CE 411 Theory 2-3 MWF 8:00-9:00AM')).toEqual({ list: ['CE 411 | Theory 2-3 | 135 08:00-09:00'], issues: [] }))
  it('lecture and laboratory on their own lines', () => expect(m('CE 411 Theory\nLEC MWF 7:00-8:00AM RM 1\nLAB F 1:00-4:00PM RM 2\nMATH 2 TTH 8:00-9:00AM\nCE 9 Statics')).toEqual({
    list: ['CE 411 | Theory | 135 07:00-08:00 RM 1; 5 13:00-16:00 RM 2', '- | MATH 2 | 24 08:00-09:00'], issues: [expect.stringMatching(/Line 5: not recognised/)] }))
  it('one cell per line', () => expect(m('CE 411\nStructural Theory\nMWF 7:00-8:00AM\nCE 412\nHydraulics\nTTH 7:00-8:30AM')).toEqual({ list: ['CE 411 | Structural Theory | 135 07:00-08:00', 'CE 412 | Hydraulics | 24 07:00-08:30'], issues: [] }))
  it('titles that contain a room word, and a room before the time', () => expect(m('CE 411 Structural Lab F 1:00-4:00PM\nCE 412 | Structural Theory (Lab) | 1 | RM 301 | TH 1:00-4:00PM')).toEqual({ list: ['CE 411 | Structural Lab | 5 13:00-16:00', 'CE 412 | Structural Theory (Lab) | 4 13:00-16:00 RM 301'], issues: [] }))
  it('a code without any time is reported', () => expect(m('CE 411 Theory\nCE 412 Hydraulics MWF 7:00-8:00AM')).toEqual({ list: ['CE 412 | Hydraulics | 135 07:00-08:00'], issues: [expect.stringMatching(/Line 1: no day and time/)] }))
})

describe('repeats', () => {
  const next = (t: Task, others: Task[] = [], at = now) => nextTaskOccurrence(t, tz, at, others)
  const weekly = { recurrence: { freq: 'weekly' as const, interval: 1, byWeekday: [5], anchor: '2026-12-18' }, series_id: 's' }
  it('goes on after the copy that was done early', () => {
    const copy = next(T('s', { ...weekly, due_date: '2026-12-18' }))!
    expect(copy.due_date).toBe('2026-12-25')
    expect(next(T(copy.id, { ...weekly, due_date: '2026-12-23' }))!.due_date).toBe('2027-01-01')
  })
  it('passes over dates that are finished, also when their copy was moved', () => {
    const done = next(T('s', { ...weekly, due_date: '2026-12-18' }))!, other = T(done.id, { ...weekly, due_date: '2026-12-22', status: 'completed', completed_at: '2026-12-22T00:00:00Z' })
    expect(next(T('x', { ...weekly, due_date: '2026-12-23' }), [other])!.due_date).toBe('2027-01-01')
    expect(next(T('x', { ...weekly, due_date: '2026-12-23' }), [T('y', { ...weekly, due_date: '2027-01-01', status: 'completed' }), other])!.due_date).toBe('2027-01-08')
  })
  it('ends when the rule ends', () => expect(next(T('x', { ...weekly, recurrence: { ...weekly.recurrence, until: '2026-12-25' }, due_date: '2026-12-25' }))).toBeNull())
})

describe('Claude actions', () => {
  const cls = { ...DEFAULTS.events, id: 'c', kind: 'class', title: 'CE 411 class', start_at: '2026-12-24T01:00:00Z', end_at: '2026-12-24T02:30:00Z', created_at: '', updated_at: '' } as CalendarEvent // Thu 9:00 to 10:30
  const c = { tasks: [T('t1', { title: 'Problem set 4' })], subjects: [], projects: [], events: [cls], now, tz, hours: settings }
  const plan = (x: object, tasks = c.tasks) => checkActions([{ type: 'schedule_task', task_id: 't1', date: '2026-12-24', start: '14:00', minutes: 60, ...x }], { ...c, tasks }).ok[0].warnings
  it('warns about a planned time that is wrong, and is silent about a good one', () => {
    expect(plan({})).toEqual([])
    expect(plan({ start: '10:00' })).toEqual(['Overlaps “CE 411 class”.'])
    expect(plan({ start: '03:00' })).toEqual(['Outside your planning hours.'])
    expect(plan({ date: d0, start: '08:00' })).toEqual(['This time has passed.'])
    expect(plan({}, [T('t1', { scheduled_start: '2026-12-25T01:00:00Z', scheduled_end: '2026-12-25T02:00:00Z' })])).toEqual(['Replaces its planned time, Fri, Dec 25, 9:00 AM.'])
  })
  it('compares suggestions with each other, also across calls', () => {
    const twice = [{ type: 'create_task', title: 'Buy ink' }, { type: 'create_task', title: 'buy ink' }], a = checkActions(twice, c).ok
    expect(a.map(x => x.warnings)).toEqual([[], ['Suggested twice.']])
    expect(checkActions([twice[0]], c, a).ok[0].warnings).toEqual(['Suggested twice.'])
    expect(checkActions([{ type: 'create_event', title: 'A', date: '2026-12-24', start: '14:00', end: '15:00' }, { type: 'schedule_task', task_id: 't1', date: '2026-12-24', start: '14:30', minutes: 30 }], c).ok[1].warnings).toEqual([expect.stringMatching(/^Overlaps “A/)])
  })
  it('counts events of connected calendars as busy', () => {
    const external = toItems([{ id: 'g', summary: 'Dentist', start: { dateTime: '2026-12-24T14:00:00+08:00' }, end: { dateTime: '2026-12-24T15:00:00+08:00' } }], tz)
    expect(checkActions([{ type: 'schedule_task', task_id: 't1', date: '2026-12-24', start: '14:30', minutes: 60 }], { ...c, external }).ok[0].warnings).toEqual(['Overlaps “Dentist”.'])
  })
  it('is told the free time that connected calendars leave, and where they were not read', () => {
    const external = toItems([{ id: 'g', summary: 'Site work', start: { dateTime: '2026-12-24T08:00:00+08:00' }, end: { dateTime: '2026-12-24T16:00:00+08:00' } }], tz)
    const data = { tasks: c.tasks, events: [], projects: [], subjects: [], milestones: [], goals: [], study_topics: [], academic_requirements: [] }
    const facts = { data, settings: { ...DEFAULTS.user_settings, ...settings, timezone: tz } as UserSettings, now, external, externalTo: '2026-12-25' }
    const day = (date: string, f = facts) => String(tools(f, c, () => {}).find(t => t.name === 'day_schedule')!.execute({ date }))
    expect(day('2026-12-24')).toBe('- 08:00-16:00 event: "Site work"\nFree: 960 min') // 24 hours less 8
    expect(day('2026-12-26')).toMatch(/Free: 1440 min\nGoogle Calendar was not read for 2026-12-26/)
    expect(day('2026-12-24', { ...facts, external: [], externalTo: '' })).toMatch(/was not read/) // connected, but it did not answer
    expect(day('2026-12-24', { ...facts, external: [], externalTo: null as never })).toBe('- nothing scheduled\nFree: 1440 min') // none connected
    expect(brief(facts)).toMatch(/Tomorrow:\n- 08:00-16:00 event: "Site work"/)
    const held = { ...facts, data: { ...facts.data, tasks: [T('mid', { title: 'Midterm', due_at: '2026-12-24T14:00:00+08:00' })], academic_requirements: [{ id: 'r', task_id: 'mid', requirement_type: 'exam' } as never] } }
    expect(brief(held)).toMatch(/Tomorrow:\n(?:.*\n)*- 14:00-end not known exam: "Midterm"/)
    expect(brief(held)).toMatch(/"Midterm", exam on 2026-12-24 14:00/)
    expect(brief(held)).toContain('own next action: none')
    expect(String(tools(facts, c, () => {}).find(t => t.name === 'workload')!.execute({ days: 2 }))).toContain('2026-12-24: 0 min due (0 tasks, 0 assumed), 960 min free')
  })
  it('knows the way back, with the version it left behind', () => {
    const x = checkActions([{ type: 'update_task', task_id: 't1', priority: 4, due_date: '2026-12-26' }], c).ok[0], w = writeFor(x, c)
    expect(undoFor(w, [{ id: 't1', updated_at: 'v2' }])).toEqual([{ op: 'update', table: 'tasks', key: 't1', at: 'v2', patch: { priority: 0, due_date: null, due_at: null } }])
  })
  it('rejects unknown actions, unknown tasks and impossible times', () => {
    const r = checkActions([{ type: 'delete_task', task_id: 't1' }, { type: 'complete_task', task_id: 'nope' }, { type: 'create_event', title: 'x', date: d0, start: '10:00', end: '09:00' }, { type: 'constructor' }], c)
    expect(r.ok).toEqual([]); expect(r.rejected).toHaveLength(4)
  })
  it('flags duplicates', () => expect(checkActions([{ type: 'create_task', title: 'problem set 4!' }], c).ok[0].warnings).toHaveLength(1))
  it('never applies consequential changes without asking', () => { expect(mayApply('complete_task', ['complete_task'])).toBe(false); expect(mayApply('create_task', [])).toBe(false); expect(mayApply('create_task', ['create_task'])).toBe(true) })
})

it('derives stable, valid ids', () => { expect(stableId('a', 'b')).toBe(stableId('a', 'b')); expect(stableId('a', 'b')).not.toBe(stableId('ab')); expect(stableId('x')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/) })
