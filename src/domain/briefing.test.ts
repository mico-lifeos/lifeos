// "Now" is Monday 2026-12-28, 7:00 AM in Manila unless a test says otherwise. All data is made up; expected values are worked out by hand.
import { describe, expect, it } from 'vitest'
import { briefDue, makeBriefing, oldBriefs, type BriefContent } from './briefing'
import { DEFAULTS } from './defaults'
import { outside } from './sources'
import type { AcademicRequirement, BriefSettings, Briefing, CalendarEvent, SourceItem, SourceState, Subject, Task } from './types'
import { WORLD_TABLES, view, type WorldData } from './view'

const tz = 'Asia/Manila', D0 = '2026-12-28', at = (t: string, d = D0) => new Date(`${d}T${t}:00+08:00`), iso = (t: string, d = D0) => at(t, d).toISOString()
const settings = { default_calendar_view: 'week', plan_start: 480, plan_end: 1320, default_estimate: 45, daily_limit: 300, week_start: 1 } as const
const T = (id: string, x: Partial<Task> = {}) => ({ ...DEFAULTS.tasks, id, title: id, created_at: '2026-12-01T00:00:00Z', updated_at: '', ...x }) as Task
const E = (id: string, from: string, to: string, d = D0, x: Partial<CalendarEvent> = {}) => ({ ...DEFAULTS.events, id, title: id, created_at: '2026-12-01T00:00:00Z', start_at: iso(from, d), end_at: iso(to, d), ...x }) as CalendarEvent
const S = (id: string, name: string, code: string) => ({ ...DEFAULTS.subjects, id, name, code, created_at: '' }) as Subject
const item = (id: string, x: Partial<SourceItem>): SourceItem => ({ id, created_at: '2026-12-20T00:00:00.000Z', updated_at: '2026-12-20T00:00:00.000Z', source: 'google_classroom', account: 'School', container_id: 'c1', container_name: 'Structural Analysis', external_id: id, kind: 'work', title: id, start_at: null, end_at: null, start_date: null, end_date: null,
  due_at: null, due_date: null, free: false, status: 'assigned', location: null, url: `https://classroom.google.com/${id}`, version: null, source_updated_at: null, seen_at: '2026-12-20T00:00:00.000Z', baseline: true, changed_at: null, was: null, gone_at: null, hidden: false, task_id: null, event_id: null, subject_id: null, ...x })
const W = (id: string, x: Partial<SourceItem> = {}) => item(id, x)
const X = (id: string, from: string, to: string, d = D0, x: Partial<SourceItem> = {}) => item(id, { source: 'google_calendar', account: 'Personal', container_id: 'main', container_name: 'Main', kind: 'event', status: 'confirmed', start_at: iso(from, d), end_at: iso(to, d), url: `https://www.google.com/calendar/${id}`, ...x })
const NOW = at('07:00'), READ = iso('07:00')
const state = (source: SourceState['source'], x: Partial<SourceState> = {}): SourceState => ({ id: source, created_at: '', updated_at: '', source, account: source === 'google_calendar' ? 'Personal' : source === 'classroom_list' ? 'Pasted' : 'School', enabled: true, status: 'ok', ok_at: READ, tried_at: READ, error: null, baseline_at: '2026-12-20T00:00:00.000Z', containers: [{ id: source === 'google_calendar' ? 'main' : 'c1', name: 'x', on: true, subject_id: source === 'google_calendar' ? null : 'sa' }], cursors: {}, ...x })
const BOTH = [state('google_calendar'), state('google_classroom')], YESTERDAY = [{ day: '2026-12-27', made_at: iso('07:00', '2026-12-27') }]
const SUBJECTS = [S('sa', 'Structural Analysis', 'CE 321'), S('fm', 'Fluid Mechanics', 'CE 331')], FRESH = iso('20:00', '2026-12-27')
function make(data: Partial<WorldData>, items: SourceItem[] = [], states: SourceState[] = BOTH, { now = NOW, past = YESTERDAY }: { now?: Date; past?: { day: string; made_at: string }[] } = {}) {
  const db = { ...Object.fromEntries(WORLD_TABLES.map(t => [t, []])), subjects: SUBJECTS, ...data } as WorldData
  const { state: s, content } = makeBriefing(view({ data: db, now, tz, settings, external: outside(items, states, db.tasks, tz) }), { items, states, past })
  return { state: s, ...content } as BriefContent & { state: string }
}
const titles = (l: { title: string }[]) => l.map(x => x.title)

describe('when a briefing is made', () => {
  const brief: BriefSettings = { on: true, at: 420, notify: false, quiet: null }, row = (x: Partial<Briefing>) => ({ state: 'ready', tries: 1, tried_at: iso('07:00'), content: null, ...x }) as Briefing
  const due = (t: string, r: Briefing | null = null, b: Partial<BriefSettings> = {}) => briefDue({ ...brief, ...b }, r, at(t), tz)
  it('waits for its time, then catches up a missed one the same day', () => expect([due('06:59'), due('07:00'), due('15:10'), due('23:59')]).toEqual([false, true, true, true]))
  it('is made once a day', () => expect([due('07:15', row({})), due('20:00', row({ state: 'partial' }))]).toEqual([false, false]))
  it('follows a changed time', () => expect([due('08:00', null, { at: 540 }), due('09:00', null, { at: 540 }), due('09:00', row({}), { at: 540 })]).toEqual([false, true, false]))
  it('can be switched off', () => expect(due('08:00', null, { on: false })).toBe(false))
  it('leaves a running one alone and takes over a crashed one', () => expect([due('07:02', row({ state: 'making' })), due('07:04', row({ state: 'making' }))]).toEqual([false, true]))
  it('waits longer after each failure and stops after five', () => {
    expect([due('07:04', row({ state: 'failed' })), due('07:05', row({ state: 'failed' }))]).toEqual([false, true])
    expect([due('07:19', row({ state: 'failed', tries: 3 })), due('07:20', row({ state: 'failed', tries: 3 }))]).toEqual([false, true])
    expect([due('20:00', row({ state: 'failed', tries: 5 })), due('20:00', row({ state: 'making', tries: 5 }))]).toEqual([false, false])
  })
  it('tries a partial one again only where that can help', () => expect([due('07:10', row({ state: 'partial', content: { again: true } })), due('07:10', row({ state: 'partial', content: { again: false } }))]).toEqual([true, false]))
  it('lets go of briefings after thirty days', () => expect(oldBriefs([row({ id: 'a', day: '2026-11-27' }), row({ id: 'b', day: '2026-11-28' })], D0)).toEqual(['a']))
})

describe('the day', () => {
  it('lists what is fixed in order of time, whole days apart, with place and origin', () => {
    const b = make({ events: [E('Structural Analysis', '09:00', '10:30', D0, { kind: 'class', subject_id: 'sa', location: 'Room 204' })] }, [X('Dentist', '13:00', '14:00', D0, { location: 'Main Street' }), X('Fair', '00:00', '00:00', D0, { start_at: null, end_at: null, start_date: D0, end_date: '2026-12-30' })])
    expect(b.agenda).toMatchObject([{ title: 'Structural Analysis', when: '9:00 AM to 10:30 AM', why: 'Room 204', path: '/calendar?view=day' }, { title: 'Dentist', when: '1:00 PM to 2:00 PM', why: 'Main Street', from: 'Google Calendar', url: 'https://www.google.com/calendar/Dentist' }])
    expect(b.allDay).toMatchObject([{ title: 'Fair', when: 'until Wednesday', from: 'Google Calendar' }])
    expect(b.say).toEqual(['Your first commitment is at 9:00 AM: Structural Analysis.', 'Nothing is due in the next 24 hours.'])
    expect(b.state).toBe('ready')
  })
  it('carries an event of last night into the morning', () => expect(make({}, [X('Night shift', '22:00', '08:00', '2026-12-27', { end_at: iso('08:00') })])).toMatchObject({ agenda: [{ title: 'Night shift', when: 'until 8:00 AM' }], say: ['Night shift runs until 8:00 AM.', 'Nothing is due in the next 24 hours.'] }))
  it('speaks of what is still ahead when it is made late', () => {
    const b = make({ events: [E('Lab', '09:00', '12:00'), E('Seminar', '16:00', '17:00')] }, [], BOTH, { now: at('15:00') })
    expect(titles(b.agenda)).toEqual(['Seminar'])
    expect(b.say[0]).toBe('Your next commitment is at 4:00 PM: Seminar.')
  })
  it('names an empty day as empty', () => expect(make({})).toMatchObject({ agenda: [], due: [], late: [], news: [], changes: [], first: [], say: ['Today has no fixed times.', 'Nothing is due in the next 24 hours.'], week: { say: 'No deadline in the next seven days.' } }))
  it('is the same for the same records', () => { const go = () => make({ tasks: [T('a', { due_date: D0 }), T('b')] }, [W('w', { due_at: iso('23:59') })]); expect(go()).toEqual(go()) })
})

describe('deadlines', () => {
  it('counts the next 24 hours to the minute, and a day without a time to its end', () => {
    const b = make({ tasks: [T('edge', { due_at: iso('07:00', '2026-12-29') }), T('past the edge', { due_at: iso('07:01', '2026-12-29') }), T('today', { due_date: D0 }), T('tomorrow', { due_date: '2026-12-29' })] })
    expect(b.due.map(l => [l.title, l.when])).toEqual([['today', 'today'], ['edge', 'tomorrow, 7:00 AM']])
    expect(b.say[1]).toBe('Two deadlines fall in the next 24 hours.')
  })
  it('shows coursework once when a task stands for it, with both links', () => {
    const b = make({ tasks: [T('t1', { title: 'Problem Set 3', subject_id: 'sa', due_date: D0 })] }, [W('Problem Set 3', { due_at: iso('23:59') })])
    expect(b.due).toMatchObject([{ title: 'Problem Set 3', path: '/today?task=t1', url: 'https://classroom.google.com/Problem Set 3', from: 'Google Classroom' }])
    expect(b.due).toHaveLength(1)
    expect(b.week.days[0].due).toBe(1)
  })
  it('goes by the earlier deadline and names the other', () => {
    const b = make({ tasks: [T('t1', { title: 'Essay', due_date: '2027-01-02' })] }, [W('w', { title: 'Essay', task_id: 't1', due_at: iso('17:00') })])
    expect(b.due).toMatchObject([{ when: 'today, 5:00 PM', why: 'Google Classroom says Mon, Dec 28, 5:00 PM' }])
  })
  it('says “no time given” for a day without a time', () => expect(make({}, [W('Quiz', { due_date: D0 })]).due[0]).toMatchObject({ when: 'today, no time given', why: 'Structural Analysis' }))
  it('keeps late work apart and counts only what is known to be late', () => {
    const b = make({ tasks: [T('Reading', { due_date: '2026-12-26' })] }, [W('missing', { status: 'missing', due_at: iso('23:59', '2026-12-24') }), W('passed', { due_at: iso('23:59', '2026-12-27') }), W('unknown', { status: 'unknown', due_at: iso('12:00', '2026-12-27') }), W('long ago', { status: 'unknown', due_at: iso('12:00', '2026-12-01') }), W('done', { status: 'handed_in', due_at: iso('12:00', '2026-12-27') })])
    expect(b.late.map(l => [l.title, !!l.late])).toEqual([['missing', true], ['Reading', true], ['unknown', false], ['passed', true]])
    expect(b.late[2].why).toBe('Structural Analysis, not known whether it was handed in')
    expect(b.due).toEqual([])
    expect(b.say[1]).toBe('One task and two pieces of work in Google Classroom are late; nothing else is due in the next 24 hours.')
  })
  it('does not call work late that Classroom was not asked about since', () => {
    const b = make({}, [W('passed', { due_at: iso('23:59', '2026-12-27') })], [state('google_classroom', { ok_at: iso('18:00', '2026-12-27') })])
    expect(b.late).toMatchObject([{ title: 'passed', why: 'Structural Analysis, not known whether it was handed in' }])
    expect(b.late[0].late).toBeUndefined()
    expect(b.say[1]).not.toContain('late')
  })
  it('names work that is done here and not handed in, and the reverse', () => {
    const b = make({ tasks: [T('t1', { title: 'Essay', status: 'completed', completed_at: iso('06:00') }), T('t2', { title: 'Lab report', due_date: D0 })] }, [W('Essay', { task_id: 't1', due_at: iso('23:59') }), W('Lab report', { task_id: 't2', status: 'handed_in', due_at: iso('20:00') })])
    expect(b.due.map(l => [l.title, l.why])).toEqual([['Lab report', 'handed in, still open in LifeOS'], ['Essay', 'Structural Analysis, done in LifeOS, not handed in']])
    expect(b.say[1]).toBe('Essay is due today at 11:59 PM.')
  })
  it('puts an exam of today first and prepares for the next ones', () => {
    const exam = (task_id: string) => ({ ...DEFAULTS.academic_requirements, id: `r${task_id}`, task_id, requirement_type: 'quiz' }) as AcademicRequirement
    const b = make({ tasks: [T('q1', { title: 'Quiz 2', subject_id: 'fm', due_at: iso('13:00') }), T('q2', { title: 'Beams', subject_id: 'sa', due_at: iso('09:00', '2026-12-30') }), T('a', { due_date: D0 })], academic_requirements: [exam('q1'), exam('q2')], study_topics: [{ ...DEFAULTS.study_topics, id: 's', subject_id: 'sa', title: 'Shear', status: 'learning', next_review_on: D0, sort_order: 0, created_at: '' } as never] })
    expect(b.say).toEqual(['Your first commitment is at 1:00 PM: Quiz 2.', 'a is due today.'])
    expect(b.prepare).toMatchObject([{ title: 'Beams quiz', when: 'Wednesday, 9:00 AM', why: 'Structural Analysis, 1 topic to recall' }])
  })
})

describe('what is new', () => {
  it('knows nothing new on the first day', () => expect(make({}, [W('a', { due_at: iso('12:00', '2026-12-30') }), X('e', '10:00', '11:00', '2026-12-29')], BOTH, { past: [] })).toMatchObject({ news: [], changes: [], later: 0 }))
  it('lists new and moved deadlines of seven days, and counts the ones after', () => {
    const b = make({}, [W('new', { changed_at: FRESH, baseline: false, due_at: iso('23:59', '2027-01-04') }), W('beyond', { changed_at: FRESH, baseline: false, due_at: iso('00:00', '2027-01-05') }), W('moved', { changed_at: FRESH, due_at: iso('17:00', '2026-12-31'), was: { due_at: iso('17:00', '2026-12-30') } }),
      W('renamed', { changed_at: FRESH, due_date: '2026-12-30', was: { title: 'old name' } }), W('no date', { changed_at: FRESH, baseline: false }), W('handed', { changed_at: FRESH, baseline: false, status: 'handed_in', due_date: '2026-12-30' }), W('older', { changed_at: iso('06:00', '2026-12-27'), baseline: false, due_date: '2026-12-30' })])
    expect(b.news.map(l => [l.title, l.when, l.why])).toEqual([['moved', 'due Thursday, 5:00 PM', 'Structural Analysis, was due Wed, Dec 30, 5:00 PM'], ['new', 'due Mon, Jan 4, 11:59 PM', 'Structural Analysis, new'], ['no date', 'no deadline given', 'Structural Analysis, new']])
    expect(b.later).toBe(1)
  })
  it('marks news that is due at once in the list of deadlines, not twice', () => expect(make({}, [W('Quiz', { changed_at: FRESH, baseline: false, due_at: iso('23:59') })])).toMatchObject({ news: [], due: [{ title: 'Quiz', why: 'Structural Analysis, new' }] }))
  it('tells what was added, moved, cancelled or taken out of the calendar', () => {
    const b = make({}, [X('added', '15:00', '16:00', D0, { changed_at: FRESH, baseline: false }), X('moved away', '09:00', '10:00', '2027-01-20', { changed_at: FRESH, was: { start_at: iso('09:00'), end_at: iso('10:00') } }), X('off', '11:00', '12:00', D0, { changed_at: FRESH, status: 'cancelled', was: { status: 'confirmed' } }),
      X('gone', '10:00', '11:00', '2026-12-29', { gone_at: FRESH }), X('room', '08:00', '09:00', '2026-12-30', { changed_at: FRESH, location: 'Room 9', was: { location: 'Room 5' } }), X('far', '10:00', '11:00', '2027-01-15', { changed_at: FRESH, baseline: false }), X('back', '18:00', '19:00', D0, { changed_at: FRESH, was: { gone_at: iso('07:00', '2026-12-26') } })])
    expect(b.changes.map(l => [l.title, l.when, l.why])).toEqual([['added', 'today, 3:00 PM to 4:00 PM', 'added'], ['off', 'today, 11:00 AM to 12:00 PM', 'cancelled'], ['back', 'today, 6:00 PM to 7:00 PM', 'back on'], ['gone', 'tomorrow, 10:00 AM to 11:00 AM', 'no longer at this time'], ['room', 'Wednesday, 8:00 AM to 9:00 AM', 'now at Room 9'], ['moved away', 'Wed, Jan 20, 9:00 AM to 10:00 AM', 'was Mon, Dec 28, 9:00 AM']])
    expect(titles(b.agenda)).toEqual(['added', 'back'])
  })
  it('names a class whose times differ, and an overlap, each once', () => {
    const b = make({ events: [E('Structural Analysis', '09:00', '10:30', D0, { kind: 'class', subject_id: 'sa' }), E('Clinic', '13:00', '14:00')] }, [X('CE 321 lecture', '10:00', '11:30'), X('Call', '13:30', '14:30')])
    expect(b.changes.map(l => [l.title, l.when, l.why])).toEqual([['Structural Analysis', 'today, 9:00 AM to 10:30 AM', 'Google Calendar says 10:00 AM to 11:30 AM'], ['Clinic and Call', 'today, 1:30 PM to 2:00 PM', 'at the same time']])
  })
})

describe('what comes first, room and the week', () => {
  it('puts coursework without a task before a later task, three lines at most', () => {
    const b = make({ tasks: [T('later', { due_date: '2027-01-03', priority: 1 }), T('a', { due_date: '2026-12-29' }), T('b', { focus_date: D0 }), T('c', { focus_date: D0 })] }, [W('Quiz', { due_at: iso('12:00') })])
    expect(b.first).toHaveLength(3)
    expect(b.first[0]).toMatchObject({ title: 'Quiz', when: 'today, 12:00 PM' })
    expect(new Set(titles(b.first)).size).toBe(3)
  })
  it('counts work without an estimate as assumed, never as nothing', () => {
    const b = make({ tasks: [T('a', { focus_date: D0, estimate_min: 60 }), T('b', { focus_date: D0 })], events: [E('Class', '09:00', '12:00')] })
    expect(b.room).toEqual(['14 hours are free until midnight, the longest stretch from 12:00 PM to 12:00 AM.', 'Open work for today needs 1 h 45 min; 1 task has no estimate and counts as 45 min.'])
  })
  it('sums the week with its fullest day', () => {
    const b = make({ tasks: [T('a', { due_date: '2026-12-30' }), T('b', { due_date: '2026-12-30' }), T('c', { due_date: '2027-01-03' }), T('d', { due_date: '2027-01-04' })] })
    expect(b.week.say).toBe('Three deadlines in the next seven days, two of them on Wednesday.')
    expect(b.week.days.map(d => d.due)).toEqual([0, 0, 2, 0, 0, 0, 1])
  })
  it('cuts a long list and says how much is left', () => { const b = make({}, Array.from({ length: 30 }, (_, i) => W(`w${i}`, { due_at: iso('12:00') }))); expect(b.due).toHaveLength(12); expect(b.due[11].title).toBe('19 more'); expect(b.say[1]).toBe('30 deadlines fall in the next 24 hours.') })
})

describe('a source that could not be read', () => {
  it('never becomes “nothing is due”', () => {
    const b = make({}, [], [state('google_calendar'), state('google_classroom', { status: 'failed', ok_at: iso('07:00', '2026-12-26') })])
    expect(b).toMatchObject({ state: 'partial', sure: false, again: true, say: ['Today has no fixed times.', 'Nothing that LifeOS knows of is due in the next 24 hours.', 'Google Classroom is not up to date, so something may be missing here.'], week: { say: 'No deadline that LifeOS knows of in the next seven days.' } })
    expect(b.sources.map(s => s.text)).toEqual(['Google Calendar checked at 7:00 AM.', 'Google Classroom did not answer at 7:00 AM, last read on Dec 26 at 7:00 AM.'])
  })
  it('does not try again where only the owner can help', () => expect(make({}, [], [state('google_classroom', { status: 'signed_out' })])).toMatchObject({ state: 'partial', again: false }))
  it('is not asked for when it is paused or nothing is chosen in it', () => {
    expect(make({}, [], [state('google_calendar', { enabled: false })])).toMatchObject({ state: 'ready', sure: false, sources: [{ text: 'Google Calendar is paused, last read at 7:00 AM.' }] })
    expect(make({}, [], [state('google_calendar', { containers: [], status: 'never', ok_at: null })])).toMatchObject({ state: 'ready', sure: true, sources: [] })
  })
  it('uses a pasted list and says how old it is', () => {
    const list = state('classroom_list', { ok_at: iso('20:00', '2026-12-26') }), b = make({}, [W('Quiz', { source: 'classroom_list', account: 'Pasted', due_at: iso('12:00') })], [list])
    expect(b).toMatchObject({ state: 'ready', sure: false, due: [{ title: 'Quiz', from: 'Classroom list' }], sources: [{ text: 'Classroom list pasted on Dec 26 at 8:00 PM. It does not update itself.' }] })
    expect(make({}, [], [list, state('google_classroom')]).sources).toHaveLength(1)
  })
})
