// "Now" is Friday 2026-12-25, 9:28 AM in Manila unless a test says otherwise. All data is synthetic; expected values are worked out by hand.
import { describe, expect, it } from 'vitest'
import { answer, asks } from './ask'
import { nameOf, turn, viewOf } from './calendar'
import { clock, clockMark, clockRange, daysText, glue, long, parseClock } from './dates'
import { DEFAULTS } from './defaults'
import type { AcademicRequirement, CalendarEvent, Subject, Task } from './types'
import { WORLD_TABLES, view, type World, type WorldData } from './view'
import { many, pc, words } from './words'

const tz = 'Asia/Manila', D0 = '2026-12-25', at = (t: string, d = D0) => new Date(`${d}T${t}:00+08:00`)
const settings = { default_calendar_view: 'week', plan_start: 480, plan_end: 1320, default_estimate: 45, daily_limit: 300, week_start: 1 } as const
const T = (id: string, x: Partial<Task> = {}) => ({ ...DEFAULTS.tasks, id, title: id, created_at: '2026-12-01T00:00:00Z', updated_at: '', ...x }) as Task
const E = (id: string, from: string, to: string, d = D0, x: Partial<CalendarEvent> = {}) => ({ ...DEFAULTS.events, id, title: id, created_at: '2026-12-01T00:00:00Z', start_at: at(from, d).toISOString(), end_at: at(to, d).toISOString(), ...x }) as CalendarEvent
const see = (data: Partial<WorldData>, x: Partial<World> = {}) => view({ data: { ...Object.fromEntries(WORLD_TABLES.map(t => [t, []])), ...data } as WorldData, now: at('09:28'), tz, settings, ...x })

describe('times on a 12-hour clock', () => {
  it('names the half of the day at both ends', () => {
    expect([0, 480, 720, 779, 1320, 1500].map(clock)).toEqual(['12:00 AM', '8:00 AM', '12:00 PM', '12:59 PM', '10:00 PM', '1:00 AM'])
    expect(clockRange(690, 780)).toBe('11:30 AM to 1:00 PM')
  })
  it('marks the hours of a time line as 8 AM, 10 AM, 12 PM, 2 PM, 4 PM', () => expect([480, 600, 720, 840, 960, 510].map(clockMark)).toEqual(['8 AM', '10 AM', '12 PM', '2 PM', '4 PM', '8:30 AM']))
  it('reads what people type', () => {
    const said: [string, number | null][] = [['9:30 am', 570], ['9:30AM', 570], ['930', 570], ['9a', 540], ['12 am', 0], ['12pm', 720], ['noon', 720], ['midnight', 0], ['14:00', 840], ['2', 840], ['02:00', 120], ['7', 420], ['25:00', null], ['9:75', null], ['13pm', null], ['soon', null], ['', null]]
    for (const [text, m] of said) expect(parseClock(text), text).toBe(m)
  })
  it('keeps a time and a length on one line', () => { expect(glue('9:30 AM')).toBe('9:30\u00a0AM'); expect(glue('6 h 30 min')).toBe('6\u00a0h\u00a030\u00a0min') })
  it('says a length in words', () => expect([1, 45, 60, 120, 165].map(long)).toEqual(['1 minute', '45 minutes', '1 hour', '2 hours', '2 h 45 min']))
})

describe('spans of days', () => {
  const say = (a: string, b: string) => daysText(a, b, D0).replace(/\u00a0/g, ' ')
  it('names the month once, and the year only when it is far away', () => {
    expect(say('2026-12-21', '2026-12-27')).toBe('December 21 to 27')
    expect(say('2026-12-28', '2027-01-03')).toBe('December 28 to January 3')
    expect(say('2028-03-06', '2028-03-12')).toBe('March 6 to 12, 2028')
    expect(say('2025-12-29', '2026-01-04')).toBe('December 29 to January 4, 2026')
  })
  it('turns the page by a day, a week, thirty days or a month', () => {
    expect([turn('day', D0, 1), turn('week', D0, -1), turn('agenda', D0, 1), turn('month', '2027-01-31', 1)]).toEqual(['2026-12-26', '2026-12-18', '2027-01-24', '2027-02-01'])
    expect(viewOf(new URLSearchParams('view=month'), 'week')).toBe('month')
    expect(viewOf(new URLSearchParams('view=nonsense'), 'week')).toBe('week')
  })
})

describe('an exam says that it is one', () => it('unless its title already does', () => {
  const n = (title: string, kind: 'exam' | 'class' = 'exam') => nameOf({ title, kind })
  expect([n('Fluid Mechanics'), n('Midterm in Fluids'), n('Quiz 3'), n('Thesis defense'), n('Fluid Mechanics', 'class')]).toEqual(['Fluid Mechanics exam', 'Midterm in Fluids', 'Quiz 3', 'Thesis defense', 'Fluid Mechanics'])
  expect(see({ events: [E('Hydrology', '13:00', '15:00', D0, { kind: 'exam' })] }).day().items[0].title).toBe('Hydrology exam')
}))

describe('small words', () => it('counts in words up to twelve', () => { expect([words(0), words(1), words(12), words(13)]).toEqual(['No', 'One', 'Twelve', '13']); expect([many(1, 'task'), many(2, 'task')]).toEqual(['1 task', '2 tasks']); expect([pc(87.46), pc(90)]).toEqual(['87.5', '90']) }))

describe('one reading of all records', () => {
  it('puts each task into exactly one group', () => {
    const v = see({ tasks: [T('late', { due_date: '2026-12-24' }), T('now', { due_date: D0 }), T('next', { due_date: '2026-12-26' }), T('soon', { due_date: '2026-12-30' }), T('later', { due_date: '2027-01-20' }), T('loose'), T('wait', { status: 'waiting', due_date: D0 }), T('done', { status: 'completed', completed_at: '2026-12-25T00:00:00Z' })] })
    expect(v.db.tasks.map(t => v.taskView(t).group)).toEqual(['Late', 'Today', 'Tomorrow', 'Next 7 days', 'Later', 'No day yet', 'Waiting', 'Done'])
    expect(v.counts()).toEqual({ late: 1, open: 6, today: 2, waiting: 1 })
    expect(v.doneToday().map(t => t.id)).toEqual(['done'])
  })
  it('writes a deadline as people say it', () => {
    const v = see({ tasks: [T('a', { due_date: '2026-12-23' }), T('b', { due_at: at('17:00').toISOString() }), T('c', { due_at: at('08:00').toISOString() }), T('d', { due_at: at('23:59', '2026-12-26').toISOString() }), T('e')] })
    expect(v.db.tasks.map(t => v.taskView(t).dueText)).toEqual(['2 days late', 'due today, 5:00 PM', 'was due at 8:00 AM', 'due tomorrow', 'no deadline'])
  })
  it('gives the free stretches between what is fixed, from now on', () => {
    const d = see({ events: [E('Lecture', '10:00', '11:30'), E('Lab', '13:00', '16:00')] }).day()
    expect(d.gaps).toEqual([{ start: 568, end: 600 }, { start: 690, end: 780 }, { start: 960, end: 1440 }])
    expect(d.open[0]).toEqual({ start: 0, end: 600 })
  })
  it('keeps the true times of what began yesterday or ends tomorrow, counts only the part inside the day', () => {
    const night = [E('Overnight', '22:00', '23:00', '2026-12-24', { end_at: at('06:00').toISOString() }), E('Tonight', '21:00', '23:30', D0, { end_at: at('02:00', '2026-12-26').toISOString() })]
    const d = see({ events: night }).day(), spans = (x: typeof d) => x.items.map(i => [i.start, i.end])
    expect(spans(d)).toEqual([[-120, 360], [1260, 1560]]); expect(d.open).toEqual([{ start: 360, end: 1260 }])
    expect(spans(see({ tasks: [T('late work', { scheduled_start: at('23:00', '2026-12-24').toISOString(), scheduled_end: at('01:00').toISOString() })] }).day())).toEqual([[-60, 60]])
  })
  it('holds events at every hour, and gives each side of midnight its own part', () => {
    const next = '2026-12-26', after = '2026-12-27'
    const v = see({ events: [E('zero', '00:00', '00:30', next), E('early', '04:30', '05:00', next), E('eight', '08:00', '09:00', next), E('noon', '12:00', '13:00', next), E('ten', '22:00', '22:45', next),
      E('last', '23:59', '23:59', next, { end_at: at('00:29', after).toISOString() }), E('to midnight', '23:00', '23:00', next, { end_at: at('00:00', after).toISOString() })] })
    expect(v.day(next).items.map(i => [i.title, i.start, i.end])).toEqual([['zero', 0, 30], ['early', 270, 300], ['eight', 480, 540], ['noon', 720, 780], ['ten', 1320, 1365], ['to midnight', 1380, 1440], ['last', 1439, 1469]])
    expect(v.day(next).gaps).toEqual([{ start: 30, end: 270 }, { start: 300, end: 480 }, { start: 540, end: 720 }, { start: 780, end: 1320 }, { start: 1365, end: 1380 }])
    expect(v.day(next).load.free).toBe(240 + 180 + 180 + 540 + 15)
    expect(v.day(after).items.map(i => [i.title, i.start, i.end])).toEqual([['last', -1, 29]]) // what ends at midnight does not reach the next day
    expect(v.day(after).gaps).toEqual([{ start: 29, end: 1440 }])
    expect(v.at(next, 1440)).toBe(v.at(after, 0))
  })
  it('repeats an event over midnight on each of its days', () => {
    const v = see({ events: [E('Night shift', '23:00', '23:00', '2026-12-26', { end_at: at('02:00', '2026-12-27').toISOString(), recurrence: { freq: 'daily', interval: 1 } })] }), spans = (d: string) => v.day(d).items.map(i => [i.start, i.end])
    expect([spans('2026-12-26'), spans('2026-12-27'), spans('2026-12-28')]).toEqual([[[1380, 1560]], [[-60, 120], [1380, 1560]], [[-60, 120], [1380, 1560]]])
    expect(v.day('2026-12-27').load.free).toBe(1440 - 120 - 60)
  })
  it('counts what is left of today until midnight', () => expect([see({ tasks: [T('a')] }).moment().minutes, see({ tasks: [T('a')] }).day().gaps]).toEqual([872, [{ start: 568, end: 1440 }]])) // from 9:28 AM
  it('does not list a task as loose once it has a time ahead', () => {
    const v = see({ tasks: [T('placed', { due_date: D0, scheduled_start: at('14:00').toISOString(), scheduled_end: at('15:00').toISOString() }), T('open', { due_date: D0 })] })
    expect(v.day().loose.map(t => t.id)).toEqual(['open'])
    expect(v.day().items.map(i => [i.title, i.start, i.end])).toEqual([['placed', 840, 900]])
  })
  it('knows the minute: before a class, in it, after planning hours, and with nothing recorded', () => {
    const data = { events: [E('Lecture', '10:00', '11:30')], tasks: [T('Read', { due_date: D0, estimate_min: 30 })] }
    expect(see(data).moment()).toMatchObject({ kind: 'gap', minutes: 32, fits: true, next: { title: 'Lecture' }, task: { id: 'Read' } })
    expect(see(data, { now: at('10:30') }).moment()).toMatchObject({ kind: 'in', minutes: 60 })
    expect(see(data, { now: at('22:30') }).moment().kind).toBe('over')
    expect(see({}).moment().kind).toBe('empty')
  })
  it('looks two weeks ahead, and the evened preview says and shows the same thing without changing a record', () => {
    const due = (id: string, minutes: number) => T(id, { due_date: '2026-12-28', estimate_min: minutes }), v = see({ tasks: [due('a', 180), due('b', 120), due('c', 90)] })
    const day = (o: ReturnType<typeof v.outlook>, iso: string) => o.days.find(d => d.iso === iso)!
    const now = v.outlook(), even = v.outlook(14, true)
    expect(now.say.join('')).toBe('Monday is 1 h 30 min too full.')
    expect([now.days.length, day(now, '2026-12-28').total, day(now, '2026-12-28').over]).toEqual([14, 390, 90])
    expect(even.say.join('')).toBe('Every day fits now.')
    expect(even.moves.every(m => m.from === '2026-12-28' && m.to < m.from)).toBe(true)
    expect(even.days.reduce((n, d) => n + d.total, 0)).toBe(390)
    expect(v.db.tasks.map(t => [t.due_date, t.scheduled_start, t.focus_date])).toEqual(Array(3).fill(['2026-12-28', null, null]))
    const later = v.outlook(14, false, '2027-01-08')
    expect([later.days[0].iso, later.days[13].iso, later.say.join('')]).toEqual(['2027-01-08', '2027-01-21', 'These two weeks are open.'])
  })
  it('does not suggest what was put aside, but still lists it', () => {
    const v = see({ tasks: [T('first', { due_date: D0 }), T('second', { due_date: '2026-12-26' })] }, { skip: new Set(['first']) })
    expect(v.moment().task?.id).toBe('second')
    expect(v.open().map(t => t.id)).toEqual(['first', 'second'])
  })
  it('offers only work that fits and has no moment of its own', () => {
    const tasks = [T('short', { estimate_min: 20 }), T('long', { estimate_min: 90 }), T('exam', { estimate_min: 20 })]
    expect(see({ tasks, academic_requirements: [{ task_id: 'exam', requirement_type: 'exam' } as AcademicRequirement] }).fitting(30).map(t => t.id)).toEqual(['short'])
  })
  it('joins a subject with its classes and work', () => {
    const subjects = [{ ...DEFAULTS.subjects, id: 's', name: 'Fluid Mechanics', created_at: '' } as Subject]
    const s = see({ subjects, events: [E('Fluids', '10:00', '11:30', D0, { kind: 'class', subject_id: 's' })], tasks: [T('lab', { subject_id: 's', due_date: '2026-12-28' }), T('old', { subject_id: 's', status: 'completed' })] }).subject('s')!
    expect(s.meets).toEqual(['Fri 10:00 AM'])
    expect([s.work.map(t => t.id), s.handed.map(t => t.id)]).toEqual([['lab'], ['old']])
  })
})

describe('questions answered from the records', () => {
  it('knows a question from something to add', () => {
    expect(asks('What is late?')?.id).toBe('missing')
    expect(asks('when am i free this week')?.id).toBe('free')
    expect(asks('what should I do now')?.id).toBe('now')
    expect(asks('do I have anything tomorrow')?.id).toBe('tomorrow')
    expect(asks('will there be time today')?.id).toBe('today')
    for (const thing of ['Do the laundry tomorrow', 'Will not fit today', 'Can opener for the trip', 'Explain quiz results to group']) expect(asks(thing), thing).toBeNull()
    expect(asks('How do I prepare for tomorrow?')?.id).toBe('tomorrow')
    expect(asks('What is the capital of Peru?')?.id).toBeNull()
    for (const text of ['Quiz 3 fri 9am', 'buy milk', 'due', 'Do laundry']) expect(asks(text), text).toBeNull()
  })
  it('names the source and never says more than the records hold', () => {
    const v = see({ tasks: [T('Essay', { due_date: '2026-12-24' }), T('Lab', { due_date: '2026-12-26', estimate_min: 60 })], events: [E('Lecture', '10:00', '11:30')] })
    expect(answer('missing', v)).toMatchObject({ head: '1 task is late.', lines: [{ title: 'Essay', when: '1 day late', late: true }], source: 'From your tasks, classes and calendar in LifeOS, read at 9:28 AM.' })
    expect(answer('week', v)).toMatchObject({ head: '1 deadline in the next seven days.', lines: [{ title: 'Lab' }] })
    expect(answer('tomorrow', v).head).toBe('Nothing has a time tomorrow.')
    expect(answer('missing', see({})).head).toBe('Nothing is late.')
    expect(answer('now', v).lines[0].title).toBe('Essay')
  })
})
