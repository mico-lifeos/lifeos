// Expected values are worked out by hand. "Now" is Wednesday 2026-12-23, 10:00 in Manila. All data is synthetic.
import { describe, expect, it } from 'vitest'
import { captureRows, describeCapture, parseCapture, type CaptureContext } from './capture'
import { dayLoad, nextAction, planDay } from './plan'
import { estimateAccuracy, onTime } from './insights'
import { expected } from './habits'
import { clashes, parseDays, parseSchedule } from './schedule'
import { checkActions, mayApply } from './assistant'
import { stableId } from './ids'
import { itemsInRange } from './calendar'
import { DEFAULTS } from './defaults'
import type { CalendarEvent, Habit, Task } from './types'

const tz = 'Asia/Manila', now = new Date('2026-12-23T02:00:00Z'), d0 = '2026-12-23'
const ctx: CaptureContext = { tz, now, categories: [], subjects: [{ id: 's1', code: 'CE 411', name: 'Structural Theory', archived: false }], projects: [{ id: 'p1', name: 'Truss bridge model', status: 'active' }] }
const P = (s: string) => parseCapture(s, ctx)
const T = (id: string, x: Partial<Task> = {}) => ({ ...DEFAULTS.tasks, id, title: id, created_at: '2026-12-01T00:00:00Z', updated_at: '', ...x }) as Task
const settings = { plan_start: 480, plan_end: 1320, default_estimate: 45 }

describe('capture', () => {
  it('reads subject, day, time and priority', () => expect(P('Quiz 3 #CE411 fri 9am p1')).toMatchObject({ kind: 'requirement', title: 'Quiz 3', date: '2026-12-25', time: '09:00', priority: 4, subject_id: 's1', requirement_type: 'quiz' }))
  it('reads a time range as an event', () => expect(P('Group meeting tomorrow 1-3pm')).toMatchObject({ kind: 'event', title: 'Group meeting', date: '2026-12-24', time: '13:00', endTime: '15:00' }))
  it('reads effort and keeps numbers in the title', () => expect(P('Read chapter 4 for 45m')).toMatchObject({ kind: 'task', title: 'Read chapter 4', estimate: 45, date: null }))
  it('takes quoted text literally', () => expect(P('"Friday report" tomorrow')).toMatchObject({ title: 'Friday report', date: '2026-12-24' }))
  it('starts a weekly repeat today when the time is still ahead', () => expect(P('Gym every mon wed fri 5:30pm')).toMatchObject({ title: 'Gym', date: d0, time: '17:30', recurrence: { freq: 'weekly', byWeekday: [1, 3, 5], anchor: d0 } }))
  it('moves a past date to next year and says so', () => { const c = P('Pay rent Jan 5'); expect(c.date).toBe('2027-01-05'); expect(c.notes).toHaveLength(1) })
  it('keeps plain text whole', () => expect(P('call the registrar about units')).toMatchObject({ kind: 'inbox', title: 'call the registrar about units', spans: [] }))
  it('says how it reads the line', () => {
    const say = (s: string, k: 'task' | 'requirement' | 'event') => describeCapture(P(s), k, d0)
    expect(say('study tomorrow 7pm for 1h', 'task')).toBe('Planned Tomorrow, 7:00 PM, for 1 h')
    expect(say('Quiz 3 fri 9am 45m', 'requirement')).toBe('Due Fri, Dec 25, 9:00 AM')
    expect(say('meeting tomorrow 1-3pm', 'event')).toBe('Event Tomorrow, 1:00 PM to 3:00 PM')
  })
  it('separates a deadline from a planned block', () => {
    const rows = (s: string) => { const c = P(s); return (captureRows(c, 'task', s, tz, 0, () => null) as { row: Partial<Task> }).row }
    expect(rows('submit plate by 11:59pm tomorrow')).toMatchObject({ due_at: '2026-12-24T15:59:00.000Z' })
    expect(rows('study fluids tomorrow 7pm for 1h')).toMatchObject({ scheduled_start: '2026-12-24T11:00:00.000Z', scheduled_end: '2026-12-24T12:00:00.000Z', estimate_min: 60 })
    expect(rows('lab report fri 5pm 2h')).toMatchObject({ due_at: '2026-12-25T09:00:00.000Z', estimate_min: 120 })
    const quiz = 'Quiz 3 #CE411 fri 9am 45m', r = captureRows(P(quiz), 'requirement', quiz, tz, 0, () => null) as { row: Partial<Task> }
    expect(r.row).toMatchObject({ due_at: '2026-12-25T01:00:00.000Z', estimate_min: 45 }); expect(r.row.scheduled_start).toBeUndefined()
  })
})

describe('planning', () => {
  const cls = { ...DEFAULTS.events, id: 'c', kind: 'class', title: 'Class', start_at: '2026-12-23T05:00:00Z', end_at: '2026-12-23T06:30:00Z', created_at: '', updated_at: '' } as CalendarEvent // 13:00-14:30
  const tasks = [T('a', { focus_date: d0, estimate_min: 60 }), T('b', { due_date: d0, estimate_min: 120 })]
  const items = itemsInRange([cls], tasks, d0, d0, tz)
  it('measures the day', () => expect(dayLoad(tasks, items, d0, now, tz, settings)).toEqual({ free: 630, committed: 90, planned: 0, demand: 180, assumed: 0, over: 0 }))
  it('never overlaps a commitment', () => expect(planDay({ tasks, items, day: d0, now, tz, settings }).blocks.map(b => [b.task.id, b.start, b.end])).toEqual([
    ['a', '2026-12-23T02:00:00.000Z', '2026-12-23T03:00:00.000Z'], ['b', '2026-12-23T06:30:00.000Z', '2026-12-23T08:30:00.000Z']]))
  it('explains the next action', () => expect(nextAction(tasks, items, now, tz)).toMatchObject({ task: { id: 'a' }, gap: 180, why: ['One of your priorities', 'Fits the 180 min before your next commitment'] }))
})

describe('measurements', () => {
  it('counts unfinished deadlines as late', () => expect(onTime([T('x', { due_date: '2026-12-21', status: 'completed', completed_at: '2026-12-21T10:00:00Z' }),
    T('y', { due_date: '2026-12-21', status: 'completed', completed_at: '2026-12-22T10:00:00Z' }), T('z', { due_date: '2026-12-22' })], '2026-12-21', d0, now, tz)).toEqual({ met: 1, total: 3, rate: 1 / 3 }))
  it('withholds accuracy below five samples', () => expect(estimateAccuracy([T('q', { status: 'completed', estimate_min: 30 })], [{ id: 'f', task_id: 'q', subject_id: null, started_at: '2026-12-22T01:00:00Z', ended_at: '2026-12-22T01:45:00Z', created_at: '', updated_at: '' }])).toMatchObject({ n: 1, ratio: null, rows: [{ actual: 45, ratio: 1.5 }] }))
  it('counts planned habit days', () => {
    const h = { ...DEFAULTS.habits, id: 'h', name: 'Run', start_date: '2026-12-01', weekdays: [1, 3, 5] } as Habit
    expect(expected(h, '2026-12-21', '2026-12-23')).toBe(2)
    expect(expected({ ...h, weekdays: [], times_per_week: 3 }, '2026-12-21', '2026-12-27')).toBe(3)
  })
})

describe('schedule import', () => {
  it('reads registrar day codes', () => { expect(parseDays('TTH')).toEqual([2, 4]); expect(parseDays('MTH')).toEqual([1, 4]); expect(parseDays('MWF')).toEqual([1, 3, 5]); expect(parseDays('XYZ')).toBeNull() })
  it('reads tab and pipe tables and reports what it cannot read', () => {
    const r = parseSchedule('Code\tTitle\tUnits\tSchedule\nCE 411\tStructural Theory\t3\tMWF 7:00AM-8:00AM\tRM 301\tEngr. Sample Person\nMATH 101 | Calculus | 4 | TTH 1:00-2:30 PM | LB 204\nPE 104 Swimming')
    expect(r.subjects).toEqual([
      { code: 'CE 411', name: 'Structural Theory', units: 3, professor: 'Engr. Sample Person', meetings: [{ days: [1, 3, 5], start: '07:00', end: '08:00', room: 'RM 301' }] },
      { code: 'MATH 101', name: 'Calculus', units: 4, professor: null, meetings: [{ days: [2, 4], start: '13:00', end: '14:30', room: 'LB 204' }] }])
    expect(r.issues).toHaveLength(1)
    expect(clashes(r.subjects)).toEqual([])
  })
})

describe('Claude actions', () => {
  const c = { tasks: [T('t1', { title: 'Problem set 4' })], subjects: [], projects: [], now, tz }
  it('rejects unknown actions, unknown tasks and impossible times', () => {
    const r = checkActions([{ type: 'delete_task', task_id: 't1' }, { type: 'complete_task', task_id: 'nope' }, { type: 'create_event', title: 'x', date: d0, start: '10:00', end: '09:00' }, { type: 'constructor' }], c)
    expect(r.ok).toEqual([]); expect(r.rejected).toHaveLength(4)
  })
  it('flags duplicates', () => expect(checkActions([{ type: 'create_task', title: 'problem set 4!' }], c).ok[0].warnings).toHaveLength(1))
  it('never applies consequential changes without asking', () => { expect(mayApply('complete_task', ['complete_task'])).toBe(false); expect(mayApply('create_task', [])).toBe(false); expect(mayApply('create_task', ['create_task'])).toBe(true) })
})

it('derives stable, valid ids', () => { expect(stableId('a', 'b')).toBe(stableId('a', 'b')); expect(stableId('a', 'b')).not.toBe(stableId('ab')); expect(stableId('x')).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/) })
