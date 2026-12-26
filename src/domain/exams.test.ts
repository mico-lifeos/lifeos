// Exams, quizzes and recitations: kept as school work, in the calendar, or both. An exam is a fixed part of its day, is never offered as work, and is announced before it comes.
// "Now" is Monday 2026-12-28, 7:00 AM in Manila unless a test says otherwise. All data is made up; expected values are worked out by hand.
import { describe, expect, it } from 'vitest'
import { answer, asks } from './ask'
import { makeBriefing } from './briefing'
import { examWords, inClass, nameOf } from './calendar'
import { DEFAULTS } from './defaults'
import type { AcademicRequirement, CalendarEvent, SourceItem, SourceState, Subject, Task } from './types'
import { outside } from './sources'
import { WORLD_TABLES, view, type WorldData } from './view'

const tz = 'Asia/Manila', D0 = '2026-12-28', TOM = '2026-12-29', iso = (t: string, d = D0) => new Date(`${d}T${t}:00+08:00`).toISOString()
const settings = { default_calendar_view: 'week', plan_start: 480, plan_end: 1320, default_estimate: 45, daily_limit: 300, week_start: 1 } as const
const T = (id: string, x: Partial<Task> = {}) => ({ ...DEFAULTS.tasks, id, title: id, created_at: '2026-12-01T00:00:00Z', updated_at: '', ...x }) as Task
const E = (id: string, from: string, to: string, d = D0, x: Partial<CalendarEvent> = {}) => ({ ...DEFAULTS.events, id, title: id, created_at: '2026-12-01T00:00:00Z', start_at: iso(from, d), end_at: iso(to, d), ...x }) as CalendarEvent
/** An exam in the calendar for a whole day, as a syllabus gives it. */
const A = (id: string, d: string, x: Partial<CalendarEvent> = {}) => E(id, '00:00', '00:00', d, { kind: 'exam', all_day: true, start_at: null, end_at: null, start_date: d, end_date: d, ...x })
const SUBJECTS = [['sa', 'Structural Analysis', 'CE 321'], ['fm', 'Fluid Mechanics', 'CE 331']].map(([id, name, code]) => ({ ...DEFAULTS.subjects, id, name, code, created_at: '' }) as Subject)
const R = (task_id: string, requirement_type: AcademicRequirement['requirement_type'] = 'exam') => ({ ...DEFAULTS.academic_requirements, id: `r${task_id}`, task_id, requirement_type }) as AcademicRequirement
const X = (id: string, from: string, to: string, d = D0) => ({ id, created_at: iso('07:00'), updated_at: '', source: 'google_calendar', account: 'Personal', container_id: 'main', container_name: 'Main', external_id: id, kind: 'event', title: id, start_at: iso(from, d), end_at: iso(to, d), due_at: null, due_date: null, free: false, status: 'confirmed', location: null, url: 'https://www.google.com/calendar/x',
  version: null, source_updated_at: null, seen_at: iso('07:00'), baseline: true, changed_at: null, was: null, gone_at: null, hidden: false, task_id: null, event_id: null, subject_id: null }) as SourceItem
const READ = [{ id: 's', created_at: '', updated_at: '', source: 'google_calendar', account: 'Personal', enabled: true, status: 'ok', ok_at: iso('07:00'), tried_at: iso('07:00'), error: null, baseline_at: iso('07:00', '2026-12-20'), containers: [{ id: 'main', name: 'Main', on: true, subject_id: null }], cursors: {} } as SourceState]
const see = (data: Partial<WorldData>, now = iso('07:00'), items: SourceItem[] = []) => view({ data: { ...Object.fromEntries(WORLD_TABLES.map(t => [t, []])), subjects: SUBJECTS, ...data } as WorldData, now: new Date(now), tz, settings, external: outside(items, items.length ? READ : [], data.tasks ?? [], tz) })
const exam = (x: Partial<Task> = {}, id = 'x') => T(id, { title: 'Midterm', subject_id: 'fm', due_at: iso('14:00'), ...x })
const names = (l: { title: string }[]) => l.map(x => x.title)

describe('an exam in its day', () => {
  it('stands at its hour with an open end, and is no work', () => {
    const v = see({ tasks: [exam(), T('Plate', { due_date: D0, estimate_min: 90 })], academic_requirements: [R('x')] }), d = v.day()
    expect(d.items).toMatchObject([{ kind: 'exam', id: 'x', start: 840, openEnd: true, conflict: false }])
    expect([names(d.due), names(d.loose), d.exams]).toEqual([['Plate'], ['Plate'], []])
    expect(d.load.demand).toBe(90)
    expect(names(v.proposals().blocks.map(b => b.task))).toEqual(['Plate'])
    expect([v.moment().task?.title, names(v.fitting(600))]).toEqual(['Plate', ['Plate']])
  })
  it('keeps two hours without a length, and its length when it is known', () => {
    expect(see({ tasks: [exam()], academic_requirements: [R('x')] }).day().gaps).toEqual([{ start: 480, end: 840 }, { start: 960, end: 1320 }])
    const v = see({ tasks: [exam({ estimate_min: 90 })], academic_requirements: [R('x')] })
    expect(v.day().items).toMatchObject([{ start: 840, end: 930, openEnd: false }])
    expect(v.day().load).toMatchObject({ demand: 0, free: 750 }) // 14 hours of planning time less 90 minutes, counted once
    expect(v.outlook().days[0]).toMatchObject({ exams: [{ title: 'Midterm' }] })
  })
  it('is named for the day when nobody gave its time', () => {
    const d = see({ tasks: [exam({ due_at: null, due_date: D0, title: 'Beams' })], academic_requirements: [R('x', 'quiz')] }).day()
    expect([d.items, d.exams.map(t => t.name), names(d.due), names(d.loose)]).toEqual([[], ['Beams quiz'], [], []])
  })
  it('keeps the time planned to study for it as work, and takes a plan over its own hour as the exam', () => {
    const plan = (from: string, to: string) => see({ tasks: [exam({ estimate_min: 120, scheduled_start: iso(from), scheduled_end: iso(to) })], academic_requirements: [R('x')] }).day().items.map(i => [i.kind, i.start, i.end])
    expect(plan('09:00', '11:00')).toEqual([['block', 540, 660], ['exam', 840, 960]])
    expect(plan('14:00', '16:00')).toEqual([['exam', 840, 960]])
  })
  it('is never moved to another day to even out the work', () => {
    const v = see({ tasks: [exam({ due_at: iso('14:00', TOM), estimate_min: 180 }), ...['a', 'b', 'c'].map(id => T(id, { due_date: TOM, estimate_min: 120 }))], academic_requirements: [R('x')] })
    expect(v.outlook().moves.map(m => m.task.id)).not.toContain('x')
  })
  it('is what happens now while it runs, and is over afterwards, not late', () => {
    const at = (t: string) => see({ tasks: [exam()], academic_requirements: [R('x')], events: [E('Lab', '13:00', '17:00')] }, iso(t)).moment()
    expect(at('14:30')).toMatchObject({ kind: 'in', current: { id: 'x', openEnd: true } })
    const after = see({ tasks: [exam()], academic_requirements: [R('x')] }, iso('17:00'))
    expect([after.taskView(after.db.tasks[0]).dueText, names(after.exams())]).toEqual(['was at 2:00 PM', []])
  })
})

describe('what overlaps an exam', () => {
  const clash = (e: CalendarEvent, x: Partial<Task> = {}) => see({ tasks: [exam(x)], academic_requirements: [R('x')], events: [e] }).day().items.filter(i => i.conflict).length
  it('is not the class it is held in', () => {
    expect(clash(E('FM lecture', '13:00', '15:00', D0, { kind: 'class', subject_id: 'fm' }))).toBe(0)
    expect(clash(E('SA lecture', '13:00', '15:00', D0, { kind: 'class', subject_id: 'sa' }))).toBe(2)
    expect([inClass({ kind: 'exam', subjectId: 'fm' } as never, { kind: 'class', subjectId: 'fm' } as never), inClass({ kind: 'exam', subjectId: null } as never, { kind: 'class', subjectId: null } as never)]).toEqual([true, false])
  })
  it('is only what stands at its start while its end is open', () => {
    expect(clash(E('Dentist', '15:00', '16:00'))).toBe(0)
    expect(clash(E('Dentist', '13:30', '14:30'))).toBe(2)
    expect(clash(E('Dentist', '15:00', '16:00'), { estimate_min: 120 })).toBe(2)
  })
  it('does not count two things that touch, however their times are written', () => {
    const v = see({ events: [E('A', '09:00', '10:00', D0, { end_at: '2026-12-28T02:00:00+00:00' }), E('B', '10:00', '11:00')] })
    expect(v.day().items.map(i => i.conflict)).toEqual([false, false])
  })
})

describe('every exam once', () => {
  const list = (data: Partial<WorldData>, items: SourceItem[] = []) => see(data, iso('07:00'), items).exams().map(x => [x.title, x.day, x.at])
  it('finds the ones that stand only in the calendar, also for a whole day', () => expect(list({ events: [A('Final Examination', '2027-01-15'), E('Quiz 1', '09:00', '10:00', TOM, { kind: 'exam' })] })).toEqual([['Quiz 1', TOM, 540], ['Final Examination', '2027-01-15', null]]))
  it('counts school work and its event as one, with the time that either knows', () => {
    const event = E('Midterm Examination in Fluid Mechanics', '14:00', '16:00', TOM, { kind: 'exam', subject_id: 'fm' })
    const v = see({ tasks: [exam({ due_at: iso('14:00', TOM) })], academic_requirements: [R('x')], events: [event] })
    expect([v.exams().length, v.day(TOM).items.length]).toEqual([1, 1])
    expect(list({ tasks: [exam({ due_at: null, due_date: TOM })], academic_requirements: [R('x')], events: [event] })).toEqual([['Midterm', TOM, 840]])
  })
  it('shows one line, not two, when only the school work knows the hour', () => {
    const d = see({ tasks: [exam({ due_at: iso('14:00', TOM) })], academic_requirements: [R('x')], events: [A('Midterm Exam', TOM, { subject_id: 'fm' })] }).day(TOM)
    expect([d.items.length, d.allDay.length, d.exams.length]).toEqual([1, 0, 0])
  })
  it('keeps two exams that only look alike', () => {
    expect(list({ tasks: [exam({ due_date: TOM, due_at: null })], academic_requirements: [R('x')], events: [A('Laboratory midterm', TOM, { subject_id: 'fm' })] })).toHaveLength(2)
    expect(list({ tasks: [exam({ due_at: iso('09:00', TOM) })], academic_requirements: [R('x')], events: [E('Midterm', '14:00', '16:00', TOM, { kind: 'exam', subject_id: 'fm' })] })).toHaveLength(2)
    expect([examWords('Midterm Examination in Fluid Mechanics', SUBJECTS[1]), examWords('Laboratory midterm', SUBJECTS[1])].map(w => w === examWords('Midterm exam', SUBJECTS[1]))).toEqual([true, false])
  })
  it('reads the title of an event from outside', () => expect(list({}, [X('CE 331 Final Exam', '09:00', '11:00', TOM), X('Final project meeting', '13:00', '14:00', TOM)])).toEqual([['CE 331 Final Exam', TOM, 540]]))
  it('lets go of an exam that is ticked off here', () => expect(list({ tasks: [exam({ due_at: null, due_date: TOM, status: 'completed', completed_at: iso('06:00') })], academic_requirements: [R('x')], events: [A('Midterm Exam', TOM, { subject_id: 'fm' })] })).toEqual([]))
  it('says that it is one, unless its title does', () => expect([['Removal Examination', 'exam'], ['Beams', 'quiz'], ['Beams', 'exam'], ['Oral recitation', 'recitation']].map(([title, what]) => nameOf({ kind: 'exam', title, what }))).toEqual(['Removal Examination', 'Beams quiz', 'Beams exam', 'Oral recitation']))
})

describe('the briefing', () => {
  const brief = (data: Partial<WorldData>) => makeBriefing(see(data), { items: [], states: [], past: [] }).content!
  it('names an exam of today that has no time before anything else', () => {
    const b = brief({ tasks: [exam({ due_at: null, due_date: D0 })], academic_requirements: [R('x')], events: [E('SA lecture', '09:00', '10:30')] })
    expect(b.say).toEqual(['Midterm is today, with no time given.', 'Your first commitment is at 9:00 AM: SA lecture.'])
    expect([b.allDay.map(l => [l.title, l.when]), b.due]).toEqual([[['Midterm', 'no time given']], []])
  })
  it('announces the exam of tomorrow, from school work or from the calendar alone', () => {
    for (const data of [{ tasks: [exam({ due_at: iso('14:00', TOM) })], academic_requirements: [R('x')] }, { events: [E('Midterm', '14:00', '16:00', TOM, { kind: 'exam', subject_id: 'fm' })] }]) {
      const b = brief(data)
      expect(b.say).toEqual(['Today has no fixed times.', 'Midterm is tomorrow at 2:00 PM.'])
      expect(b.prepare).toMatchObject([{ title: 'Midterm', when: 'tomorrow, 2:00 PM' }])
      expect(b.week.say).toBe('One exam, and no deadline in the next seven days.')
    }
  })
  it('counts exams beside the deadlines of the week', () => expect(brief({ tasks: [exam({ due_at: iso('14:00', TOM) }), T('q', { title: 'Quiz 3', due_date: '2026-12-30' }), T('a', { due_date: TOM }), T('b', { due_date: TOM }), T('c', { due_date: '2027-01-01' })], academic_requirements: [R('x'), R('q', 'quiz')] }).week.say).toBe('Three deadlines, one exam and one quiz in the next seven days, two of the deadlines tomorrow.'))
})

describe('questions about classes and exams', () => {
  const v = see({ tasks: [exam({ due_at: iso('14:00', TOM) }), T('q', { title: 'Quiz 3', subject_id: 'sa', due_date: D0 }), T('Plate 4', { due_date: D0, estimate_min: 90 }), T('Essay', { due_date: '2027-01-01' })], academic_requirements: [R('x'), R('q', 'quiz')],
    events: [E('SA lecture', '09:00', '10:30', D0, { kind: 'class', subject_id: 'sa', location: 'Room 201' }), E('FM lecture', '13:00', '15:00', TOM, { kind: 'class', subject_id: 'fm', location: 'Room 305' }), A('Final Examination', '2027-01-15', { subject_id: 'sa' })] })
  const ask = (q: string) => { const id = asks(q)!.id; return id && answer(id, v, undefined, q) }
  it.each([
    ['When is my next class?', 'SA lecture is today at 9:00 AM.'],
    ['Where is my next class?', 'SA lecture is today at 9:00 AM, Room 201.'],
    ['What is my next exam?', 'Midterm is tomorrow at 2:00 PM.'],
    ['When is my exam in structural analysis?', 'Final Examination is on Fri, Jan 15, with no time given.'],
    ['When is the chemistry exam?', 'LifeOS found no exam by that name in the next 60 days. The next one it knows: Midterm is tomorrow at 2:00 PM.'],
    ['What is due today?', '1 deadline and 1 quiz today.'],
    ['What is due tomorrow?', 'No deadlines and 1 exam tomorrow.'],
    ['What is due by Friday?', '2 deadlines, 1 exam and 1 quiz until Friday.'],
    ['What is due this week?', '2 deadlines, 1 exam and 1 quiz in the next seven days.'],
    ['What do I have on Friday?', 'Nothing has a time on Friday.'],
    ['What do I have tomorrow?', 'Midterm is tomorrow at 2:00 PM. Tomorrow starts with FM lecture, 1:00 PM to 3:00 PM.'],
    ['Am I free on Friday?', '14 hours free on Friday.'],
    ['When am I free tomorrow?', '11 hours free tomorrow.'],
  ])('%s', (q, head) => expect(ask(q)).toMatchObject({ head }))
  it('lists what a named day holds, with its deadlines', () => expect(names((ask('What do I have on Friday?') as { lines: { title: string }[] }).lines)).toEqual(['Essay']))
  it('knows that it does not know', () => expect(asks('What is the capital of Peru?')).toMatchObject({ id: null }))
})
