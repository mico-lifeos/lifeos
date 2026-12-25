import { describe, expect, it } from 'vitest'
import { addDays, addMonths, diffDays, isISODate, localDate, localTime, startOfWeek, weekday, zoned } from './dates'
import { between, describe as describeRule, matches, nextAfter, nextTaskOccurrence, toRRule } from './recurrence'
import { compareTasks, filterTasks, isOverdue, safeUrl, sortTasks } from './tasks'
import { aim, computeGrades, shares, tenths, weightedAverage } from './grades'
import { review, isDue } from './study'
import { itemsInRange, layoutDay, markConflicts, type CalItem } from './calendar'
import type { CalendarEvent, Recurrence, Task } from './types'

const TZ = 'Asia/Manila'
const at = (s: string) => new Date(s)

describe('dates', () => {
  it('converts instants to Manila calendar days across midnight', () => {
    expect(localDate('2026-12-11T15:59:00Z', TZ)).toBe('2026-12-11')
    expect(localDate('2026-12-11T16:00:00Z', TZ)).toBe('2026-12-12') // 00:00 Manila
    expect(localTime('2026-12-11T01:30:00Z', TZ)).toBe('09:30')
  })
  it('builds an instant from a local date and time', () => {
    expect(zoned('2026-12-12', '00:00', TZ)).toBe('2026-12-11T16:00:00.000Z')
    expect(zoned('2026-03-08', '09:00', 'America/New_York')).toBe('2026-03-08T13:00:00.000Z') // DST start day
  })
  it('does date arithmetic without zones', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(diffDays('2026-12-01', '2027-01-01')).toBe(31)
    expect(weekday('2026-12-11')).toBe(5) // Friday
    expect(startOfWeek('2026-12-11', 1)).toBe('2026-12-07')
    expect(startOfWeek('2026-12-11', 0)).toBe('2026-12-06')
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
  })
  it('validates ISO dates', () => {
    expect(isISODate('2026-02-29')).toBe(false)
    expect(isISODate('2028-02-29')).toBe(true)
    expect(isISODate('2026-1-1')).toBe(false)
  })
})

describe('recurrence', () => {
  const r = (x: Partial<Recurrence>): Recurrence => ({ freq: 'daily', interval: 1, ...x })
  it('daily with interval', () => {
    expect(nextAfter(r({ interval: 2 }), '2026-12-01', '2026-12-01')).toBe('2026-12-03')
    expect(between(r({ interval: 3 }), '2026-12-01', '2026-12-01', '2026-12-10')).toEqual(['2026-12-01', '2026-12-04', '2026-12-07', '2026-12-10'])
  })
  it('weekly on several weekdays, every other week', () => {
    const rule = r({ freq: 'weekly', interval: 2, byWeekday: [1, 3] }) // Mon, Wed
    expect(between(rule, '2026-12-07', '2026-12-07', '2026-12-27')).toEqual(['2026-12-07', '2026-12-09', '2026-12-21', '2026-12-23'])
  })
  it('weekly defaults to the anchor weekday', () => {
    expect(nextAfter(r({ freq: 'weekly' }), '2026-12-11', '2026-12-11')).toBe('2026-12-18')
  })
  it('monthly clamps month ends and returns to the 31st', () => {
    const rule = r({ freq: 'monthly' })
    expect(nextAfter(rule, '2026-01-31', '2026-01-31')).toBe('2026-02-28')
    expect(nextAfter(rule, '2026-01-31', '2026-02-28')).toBe('2026-03-31')
    expect(nextAfter(rule, '2026-01-31', '2026-03-31')).toBe('2026-04-30')
  })
  it('yearly on Feb 29 falls on Feb 28 in common years', () => {
    expect(nextAfter(r({ freq: 'yearly' }), '2028-02-29', '2028-02-29')).toBe('2029-02-28')
  })
  it('respects until (inclusive) and exdates', () => {
    const rule = r({ until: '2026-12-03' })
    expect(nextAfter(rule, '2026-12-01', '2026-12-03')).toBeNull()
    expect(between(rule, '2026-12-01', '2026-11-25', '2026-12-31', ['2026-12-02'])).toEqual(['2026-12-01', '2026-12-03'])
  })
  it('never matches before the anchor', () => {
    expect(matches(r({}), '2026-12-10', '2026-12-09')).toBe(false)
  })
  it('describes and exports rules', () => {
    expect(describeRule(r({ freq: 'weekly', byWeekday: [3, 1] }))).toBe('Every week on Mon, Wed')
    expect(toRRule(r({ freq: 'weekly', interval: 2, byWeekday: [1], until: '2027-03-31' }))).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;UNTIL=20270331')
  })
})

describe('next task occurrence', () => {
  const now = at('2026-12-11T02:00:00Z') // 10:00 Manila, Fri 11 Dec
  it('advances a date-only deadline', () => {
    const n = nextTaskOccurrence({ recurrence: { freq: 'weekly', interval: 1 }, due_date: '2026-12-11', due_at: null, scheduled_start: null, scheduled_end: null }, TZ, now)
    expect(n).toMatchObject({ due_date: '2026-12-18' })
  })
  it('keeps the local time of a timed deadline', () => {
    const n = nextTaskOccurrence({ recurrence: { freq: 'daily', interval: 1 }, due_date: null, due_at: '2026-12-11T15:00:00Z', scheduled_start: null, scheduled_end: null }, TZ, now)
    expect(n?.due_at).toBe('2026-12-12T15:00:00.000Z') // 23:00 Manila next day
  })
  it('moves a scheduled block by whole days and keeps its length', () => {
    const n = nextTaskOccurrence({ recurrence: { freq: 'daily', interval: 1 }, due_date: '2026-12-11', due_at: null,
      scheduled_start: '2026-12-11T00:00:00Z', scheduled_end: '2026-12-11T01:30:00Z' }, TZ, now)
    expect(n).toMatchObject({ due_date: '2026-12-12', scheduled_start: '2026-12-12T00:00:00.000Z', scheduled_end: '2026-12-12T01:30:00.000Z' })
  })
  it('skips missed occurrences when completed late', () => {
    const n = nextTaskOccurrence({ recurrence: { freq: 'daily', interval: 1 }, due_date: '2026-12-01', due_at: null, scheduled_start: null, scheduled_end: null }, TZ, now)
    expect(n?.due_date).toBe('2026-12-11')
  })
  it('stops at the end of the series', () => {
    expect(nextTaskOccurrence({ recurrence: { freq: 'daily', interval: 1, until: '2026-12-11' }, due_date: '2026-12-11', due_at: null, scheduled_start: null, scheduled_end: null }, TZ, now)).toBeNull()
  })
  it('gives the same id on every device for the same series and date', () => {
    const t = { id: 'a', series_id: null, recurrence: { freq: 'weekly' as const, interval: 1 }, due_date: '2026-12-11', due_at: null, scheduled_start: null, scheduled_end: null }
    expect(nextTaskOccurrence(t, TZ, now)!.id).toBe(nextTaskOccurrence({ ...t, id: 'later-copy', series_id: 'a' }, TZ, now)!.id)
    expect(nextTaskOccurrence(t, TZ, now)!.id).not.toBe(nextTaskOccurrence({ ...t, id: 'b' }, TZ, now)!.id)
  })
  it('returns null for non-recurring tasks', () => {
    expect(nextTaskOccurrence({ recurrence: null, due_date: '2026-12-11', due_at: null, scheduled_start: null, scheduled_end: null }, TZ, now)).toBeNull()
  })
})

const task = (x: Partial<Task>): Task => ({
  id: x.id ?? Math.random().toString(36), kind: 'task', title: 'T', notes: null, status: 'todo', priority: 0,
  category_id: null, project_id: null, subject_id: null, topic_id: null, parent_id: null, due_date: null, due_at: null,
  scheduled_start: null, scheduled_end: null, estimate_min: null, focus_date: null, recurrence: null, series_id: null,
  links: [], sort_order: 0, completed_at: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...x,
})

describe('tasks', () => {
  const now = at('2026-12-11T02:00:00Z')
  it('detects overdue date-only and timed deadlines', () => {
    expect(isOverdue(task({ due_date: '2026-12-10' }), now, TZ)).toBe(true)
    expect(isOverdue(task({ due_date: '2026-12-11' }), now, TZ)).toBe(false) // due today is not overdue
    expect(isOverdue(task({ due_at: '2026-12-11T01:00:00Z' }), now, TZ)).toBe(true)
    expect(isOverdue(task({ due_date: '2026-12-10', status: 'completed', completed_at: 'x' }), now, TZ)).toBe(false)
  })
  it('orders overdue, today, near requirements, then priority', () => {
    const list = [
      task({ id: 'high-later', priority: 3, due_date: '2026-12-20' }),
      task({ id: 'req-soon', kind: 'requirement', due_date: '2026-12-13' }),
      task({ id: 'today', due_date: '2026-12-11' }),
      task({ id: 'overdue', due_date: '2026-12-09' }),
      task({ id: 'urgent-none', priority: 4 }),
    ]
    expect(list.sort(compareTasks(now, TZ)).map(t => t.id)).toEqual(['overdue', 'today', 'req-soon', 'urgent-none', 'high-later'])
  })
  it('filters by status, due window and text; hides subtasks', () => {
    const list = [task({ id: 'a', title: 'Read chapter', due_date: '2026-12-12' }), task({ id: 'b', status: 'completed', completed_at: 'x' }),
      task({ id: 'c', parent_id: 'a' }), task({ id: 'd', notes: 'bring calculator' })]
    expect(filterTasks(list, {}, now, TZ).map(t => t.id)).toEqual(['a', 'd'])
    expect(filterTasks(list, { status: 'completed' }, now, TZ).map(t => t.id)).toEqual(['b'])
    expect(filterTasks(list, { due: 'week' }, now, TZ).map(t => t.id)).toEqual(['a'])
    expect(filterTasks(list, { query: 'CALC' }, now, TZ).map(t => t.id)).toEqual(['d'])
  })
  it('sorts by title and due', () => {
    const list = [task({ id: 'b', title: 'b', due_date: '2026-12-01' }), task({ id: 'a', title: 'a' })]
    expect(sortTasks(list, 'title', now, TZ).map(t => t.id)).toEqual(['a', 'b'])
    expect(sortTasks(list, 'due', now, TZ).map(t => t.id)).toEqual(['b', 'a'])
  })
  it('accepts only safe link protocols', () => {
    expect(safeUrl('https://classroom.google.com/c/1')).toBe('https://classroom.google.com/c/1')
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl('data:text/html,x')).toBeNull()
    expect(safeUrl('not a url')).toBeNull()
  })
})

describe('grades', () => {
  const cats = [{ id: 'q', name: 'Quizzes', weight: 30 }, { id: 'e', name: 'Exams', weight: 50 }, { id: 'p', name: 'Project', weight: 20 }]
  it('computes points-based standing from graded categories only', () => {
    const g = computeGrades(cats, [
      { category_id: 'q', score: 8, max_score: 10 }, { category_id: 'q', score: 45, max_score: 50 }, // 53/60
      { category_id: 'e', score: 70, max_score: 100 },
    ], 'points', null)
    expect(g.weightsValid).toBe(true)
    expect(g.categories[0].average).toBeCloseTo(88.33, 2)
    // (0.3*0.8833 + 0.5*0.7) / 0.8
    expect(g.current).toBeCloseTo(((0.3 * 53 / 60 + 0.5 * 0.7) / 0.8) * 100, 1)
    expect(g.gradedWeight).toBe(80)
  })
  it('differs between points and average methods when item totals differ', () => {
    const items = [{ category_id: 'q', score: 1, max_score: 10 }, { category_id: 'q', score: 90, max_score: 100 }]
    expect(computeGrades([cats[0]], items, 'points', null).categories[0].average).toBeCloseTo(82.73, 2)
    expect(computeGrades([cats[0]], items, 'average', null).categories[0].average).toBe(50)
  })
  it('counts a zero as graded, not missing', () => {
    const g = computeGrades([cats[0]], [{ category_id: 'q', score: 0, max_score: 10 }], 'points', null)
    expect(g.current).toBe(0)
  })
  it('solves the required score on remaining work', () => {
    // Quizzes 30% all done at 80%; exams 50% nothing yet; project 20% done at 90%.
    const items = [{ category_id: 'q', score: 80, max_score: 100 }, { category_id: 'p', score: 90, max_score: 100 }]
    const g = computeGrades(cats, items, 'points', 85)
    // 0.24 + 0.18 + 0.5p = 0.85  ->  p = 0.86
    expect(g.required).toEqual({ kind: 'needed', percent: 86 })
  })
  it('includes ungraded items inside partially graded categories', () => {
    const items = [{ category_id: 'e', score: 60, max_score: 100 }, { category_id: 'e', score: null, max_score: 100 }]
    const g = computeGrades([{ id: 'e', name: 'Exams', weight: 100 }], items, 'points', 75)
    expect(g.required).toEqual({ kind: 'needed', percent: 90 })
  })
  it('reports unreachable and secured targets', () => {
    const items = [{ category_id: 'e', score: 20, max_score: 100 }, { category_id: 'e', score: null, max_score: 100 }]
    const one = [{ id: 'e', name: 'Exams', weight: 100 }]
    expect(computeGrades(one, items, 'points', 75).required).toEqual({ kind: 'unreachable', best: 60 })
    const strong = [{ category_id: 'e', score: 100, max_score: 100 }, { category_id: 'e', score: null, max_score: 100 }]
    expect(computeGrades(one, strong, 'points', 50).required).toEqual({ kind: 'secured' })
  })
  it('reports the final grade when everything is graded', () => {
    const g = computeGrades([{ id: 'e', name: 'Exams', weight: 100 }], [{ category_id: 'e', score: 74, max_score: 100 }], 'points', 75)
    expect(g.complete).toBe(true)
    expect(g.required).toEqual({ kind: 'final', final: 74, met: false })
  })
  it('flags invalid weight totals and still normalises', () => {
    const g = computeGrades([{ id: 'a', name: 'A', weight: 30 }, { id: 'b', name: 'B', weight: 30 }],
      [{ category_id: 'a', score: 50, max_score: 100 }, { category_id: 'b', score: 100, max_score: 100 }], 'points', null)
    expect(g.weightsValid).toBe(false)
    expect(g.weightTotal).toBe(60)
    expect(g.current).toBe(75)
  })
  it('handles no categories and uncategorised items', () => {
    const g = computeGrades([], [{ category_id: null, score: 5, max_score: 10 }], 'points', 80)
    expect(g).toMatchObject({ weightsValid: false, current: null, required: null, uncategorised: 1 })
  })
  it('splits the hundred points exactly as the estimate does, for any setup', () => {
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let n = 0; n < 400; n++) {
      const some = Array.from({ length: 1 + Math.floor(rnd() * 5) }, (_, i) => ({ id: `c${i}`, name: `C${i}`, weight: Math.round(rnd() * 80) / 2 + 1 }))
      const items = Array.from({ length: Math.floor(rnd() * 12) }, () => { const max_score = 5 + Math.floor(rnd() * 95); return { category_id: some[Math.floor(rnd() * some.length)].id, max_score, score: rnd() < .45 ? null : Math.floor(rnd() * (max_score + 1)) } })
      const method = rnd() < .5 ? 'points' as const : 'average' as const, target = Math.floor(rnd() * 101)
      const g = computeGrades(some, items, method, target), s = shares(some, items, method), a = aim(s, target), r = g.required!
      expect(s.got + s.open + s.lost).toBeCloseTo(100, 6); expect(s.lost).toBeGreaterThanOrEqual(-1e-9)
      expect(a.need + a.spare).toBeCloseTo(s.open, 6)
      if (r.kind === 'needed') { expect(a.percent).toBeCloseTo(r.percent, 1); expect(a.beyond).toBeCloseTo(0, 6) }
      if (r.kind === 'secured') expect(a.need).toBeCloseTo(0, 6)
      if (r.kind === 'unreachable') { expect(s.got + s.open).toBeCloseTo(r.best, 1); expect(a.beyond).toBeGreaterThan(0) }
      if (r.kind === 'final') { expect(s.got).toBeCloseTo(r.final, 1); expect(s.open).toBeCloseTo(0, 6) }
    }
  })
  it('rounds the parts to tenths that still add up to the whole', () => {
    expect(tenths([42.5, 42.5, 2.5, 12.5])).toEqual([42.5, 42.5, 2.5, 12.5])
    expect(tenths([100 / 3, 100 / 3, 100 / 3])).toEqual([33.4, 33.3, 33.3])
    for (let n = 1; n < 200; n++) { const parts = [n * 7.77 % 40, n * 3.33 % 30, n * 1.11 % 20], all = [...parts, 100 - parts.reduce((a, b) => a + b, 0)], got = tenths(all); expect(Math.round(got.reduce((a, b) => a + b, 0) * 10)).toBe(1000); got.forEach((v, i) => expect(Math.abs(v - all[i])).toBeLessThan(.1)) }
  })
  it('keeps bonus marks and calls nothing lost for them', () => {
    const s = shares([{ id: 'a', name: 'A', weight: 100 }], [{ category_id: 'a', score: 55, max_score: 50 }, { category_id: 'a', score: null, max_score: 50 }], 'points')
    expect(s.got).toBeCloseTo(55, 6); expect(s.open).toBeCloseTo(50, 6); expect(s.lost).toBeCloseTo(-5, 6)
  })
  it('computes a units-weighted average and skips non-numeric grades', () => {
    expect(weightedAverage([{ units: 3, grade: '1.25' }, { units: 2, grade: '2.00' }, { units: 3, grade: 'INC' }, { units: 1, grade: null }])).toBe(1.55)
    expect(weightedAverage([])).toBeNull()
  })
})

describe('study review ladder', () => {
  it('climbs, resets and masters', () => {
    const s1 = review({ step: 0 }, 'good', '2026-12-11')
    expect(s1).toMatchObject({ step: 1, next_review_on: '2026-12-12', status: 'reviewing' })
    expect(review({ step: 2 }, 'good', '2026-12-11').next_review_on).toBe('2026-12-18')
    expect(review({ step: 4 }, 'again', '2026-12-11')).toMatchObject({ step: 0, next_review_on: '2026-12-12', status: 'learning' })
    expect(review({ step: 5 }, 'good', '2026-12-11')).toMatchObject({ status: 'mastered', next_review_on: null })
    expect(isDue({ next_review_on: '2026-12-11', status: 'reviewing' }, '2026-12-11')).toBe(true)
    expect(isDue({ next_review_on: '2026-12-11', status: 'mastered' }, '2026-12-11')).toBe(false)
  })
})

describe('calendar', () => {
  const ev = (x: Partial<CalendarEvent>): CalendarEvent => ({
    id: 'e1', kind: 'event', title: 'E', notes: null, location: null, category_id: null, subject_id: null, all_day: false,
    start_at: null, end_at: null, start_date: null, end_date: null, recurrence: null, exdates: [], external_source: null,
    external_id: null, external_etag: null, created_at: '', updated_at: '', ...x,
  })
  it('expands a weekly class at the same local time and skips exdates', () => {
    const cls = ev({ kind: 'class', start_at: '2026-12-07T00:30:00Z', end_at: '2026-12-07T02:00:00Z', // Mon 08:30–10:00
      recurrence: { freq: 'weekly', interval: 1, byWeekday: [1, 3] }, exdates: ['2026-12-09'] })
    const items = itemsInRange([cls], [], '2026-12-07', '2026-12-20', TZ)
    expect(items.map(i => i.date)).toEqual(['2026-12-07', '2026-12-14', '2026-12-16'])
    expect(items[1]).toMatchObject({ startMin: 510, endMin: 600, start: '2026-12-14T00:30:00.000Z' })
  })
  it('keeps deadlines, blocks and events distinct and flags only real overlaps', () => {
    const items = itemsInRange(
      [ev({ start_at: '2026-12-11T01:00:00Z', end_at: '2026-12-11T03:00:00Z' })],
      [task({ id: 't', due_date: '2026-12-11', scheduled_start: '2026-12-11T02:00:00Z', scheduled_end: '2026-12-11T04:00:00Z' }),
        task({ id: 'u', due_at: '2026-12-11T02:30:00Z' })],
      '2026-12-11', '2026-12-11', TZ)
    const kinds = items.map(i => `${i.kind}:${!!i.conflict}`).sort()
    expect(kinds).toEqual(['block:true', 'deadline:false', 'deadline:false', 'event:true'])
  })
  it('shows a multi-day all-day event on every covered day', () => {
    const items = itemsInRange([ev({ all_day: true, start_date: '2026-12-10', end_date: '2026-12-12' })], [], '2026-12-11', '2026-12-31', TZ)
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ date: '2026-12-10', endDate: '2026-12-12', allDay: true })
  })
  it('does not flag back-to-back items as conflicts', () => {
    const a = { key: 'a', kind: 'event', allDay: false, start: '2026-12-11T01:00:00Z', end: '2026-12-11T02:00:00Z' }
    const b = { key: 'b', kind: 'event', allDay: false, start: '2026-12-11T02:00:00Z', end: '2026-12-11T03:00:00Z' }
    expect(markConflicts([a, b] as CalItem[]).some(i => i.conflict)).toBe(false)
  })
  it('lays overlapping items into lanes', () => {
    const mk = (key: string, s: number, e: number) => ({ key, kind: 'event', allDay: false, startMin: s, endMin: e }) as CalItem
    const out = layoutDay([mk('a', 60, 180), mk('b', 120, 240), mk('c', 300, 360)])
    expect(out.map(o => [o.key, o.lane, o.lanes])).toEqual([['a', 0, 2], ['b', 1, 2], ['c', 0, 1]])
  })
})
