// Expected values are worked out by hand. "Now" is Wednesday 2026-12-23, 10:00 in Manila. All data is synthetic.
import { describe, expect, it } from 'vitest'
import { applyMoves, ahead, level, workDay } from './level'
import { brief, loadSentence } from './brief'
import { road } from './road'
import { formatMoney, monthSummary, parseMoney, sameCategory } from './money'
import { captureRows, parseCapture } from './capture'
import { itemsInRange } from './calendar'
import { dayLoad, nextAction, planDay } from './plan'
import { safeUrl } from './tasks'
import { DEFAULTS } from './defaults'
import type { AcademicRequirement, CalendarEvent, MoneyBudget, MoneyEntry, Task } from './types'

const tz = 'Asia/Manila', now = new Date('2026-12-23T02:00:00Z'), d0 = '2026-12-23'
const settings = { plan_start: 480, plan_end: 1320, default_estimate: 45, daily_limit: 300 }
const T = (id: string, x: Partial<Task> = {}) => ({ ...DEFAULTS.tasks, id, title: id, created_at: '2026-12-01T00:00:00Z', updated_at: '', ...x }) as Task
const E = (id: string, from: string, to: string, day = d0) => ({ ...DEFAULTS.events, id, title: id, start_at: new Date(`${day}T${from}:00+08:00`).toISOString(), end_at: new Date(`${day}T${to}:00+08:00`).toISOString() }) as CalendarEvent
const lines = (tasks: Task[], events: CalendarEvent[] = [], reqs: Partial<AcademicRequirement>[] = [], days = 7) =>
  ahead({ tasks, items: itemsInRange(events, tasks, d0, '2027-01-10', tz), reqs: reqs as AcademicRequirement[], from: d0, days, now, tz, settings })

describe('load per day', () => {
  it('puts work on its own time, then the chosen day, then the deadline; late work on today', () => {
    expect(workDay(T('a', { due_date: '2026-12-28', focus_date: '2026-12-26' }), d0, tz)).toBe('2026-12-26')
    expect(workDay(T('b', { due_date: '2026-12-28', focus_date: '2026-12-26', scheduled_start: '2026-12-25T02:00:00Z', scheduled_end: '2026-12-25T03:00:00Z' }), d0, tz)).toBe('2026-12-25')
    expect(workDay(T('c', { due_date: '2026-12-20' }), d0, tz)).toBe(d0)
    expect(workDay(T('d', { focus_date: '2026-12-20' }), d0, tz)).toBeNull()
  })
  it('counts classes against the day and marks exams instead of counting them', () => {
    const [today, thu] = lines([T('a', { due_date: d0, estimate_min: 120 }), T('exam', { due_at: '2026-12-24T00:00:00Z' })], [E('Class', '13:00', '16:00')], [{ task_id: 'exam', requirement_type: 'exam' }])
    expect(today).toMatchObject({ committed: 180, capacity: 300, total: 120, over: 0 }) // 10:00 to 22:00 is 720; minus 180 = 540; limit 300
    expect(thu.moments.map(t => t.id)).toEqual(['exam'])
    expect(thu.total).toBe(0)
  })
  it('gives a day full of classes less room', () => expect(lines([], [E('Field work', '08:00', '20:00', '2026-12-24')])[1].capacity).toBe(120))
})

describe('levelling', () => {
  const over = [T('big', { due_date: '2026-12-25', estimate_min: 240 }), T('small', { due_date: '2026-12-25', estimate_min: 90 }), T('tiny', { due_date: '2026-12-25', estimate_min: 60 })] // 390 on Friday
  it('moves the fewest pieces to the nearest earlier day with room', () => {
    const before = lines(over), moves = level(before, d0, tz)
    expect(moves.map(m => [m.task.id, m.from, m.to])).toEqual([['big', '2026-12-25', '2026-12-24']])
    const after = applyMoves(before, moves)
    expect(after.map(l => l.total).slice(0, 3)).toEqual([0, 240, 150])
    expect(after.every(l => l.over === 0)).toBe(true)
  })
  it('never moves late work, work with its own time, exams, or anything past its deadline', () => {
    const tasks = [T('late', { due_date: '2026-12-20', estimate_min: 200 }), T('fixed', { due_date: d0, estimate_min: 200, scheduled_start: '2026-12-23T05:00:00Z', scheduled_end: '2026-12-23T08:20:00Z' }), T('due', { due_date: d0, estimate_min: 200 })]
    expect(lines(tasks)[0].over).toBe(300)
    expect(level(lines(tasks), d0, tz)).toEqual([])
  })
  it('moves work without a deadline later, but not onto a full day', () => {
    const tasks = [T('a', { focus_date: d0, estimate_min: 200 }), T('b', { focus_date: d0, estimate_min: 150 }), T('c', { due_date: '2026-12-24', estimate_min: 250 })]
    expect(level(lines(tasks), d0, tz).map(m => [m.task.id, m.to])).toEqual([['a', '2026-12-25']])
  })
  it('leaves an exam with a length on its day', () => {
    const l = lines([T('exam', { due_date: '2026-12-25', estimate_min: 400 }), T('read', { due_date: '2026-12-25', estimate_min: 60 })], [], [{ task_id: 'exam', requirement_type: 'exam' }])
    expect(l[2]).toMatchObject({ total: 460, over: 160 })
    expect(level(l, d0, tz).map(m => m.task.id)).toEqual(['read'])
  })
  it('does not put work after its hour on the day it is due', () => {
    const work = (hour: string) => [T('a', { focus_date: '2026-12-25', due_at: `2026-12-26T${hour}:00Z`, estimate_min: 120 }), T('b', { due_date: '2026-12-25', estimate_min: 240 }), T('c', { due_date: '2026-12-24', estimate_min: 290 }), T('d', { due_date: d0, estimate_min: 290 })]
    expect(level(lines(work('01:00')), d0, tz)).toEqual([]) // 9:00 AM: one hour after the day starts
    expect(level(lines(work('07:00')), d0, tz).map(m => [m.task.id, m.to])).toEqual([['a', '2026-12-26']]) // 3:00 PM
    expect(level(ahead({ tasks: work('07:00'), items: itemsInRange([E('Class', '08:00', '14:00', '2026-12-26')], [], d0, '2027-01-10', tz), reqs: [], from: d0, days: 7, now, tz, settings }), d0, tz)).toEqual([]) // only an hour is free before then
  })
  it('says what it could not fix', () => {
    const huge = lines([T('huge', { due_date: '2026-12-25', estimate_min: 540 }), T('small', { due_date: '2026-12-25', estimate_min: 60 })])
    const moves = level(huge, d0, tz)
    expect(moves.map(m => m.task.id)).toEqual(['small'])
    const say = (l: typeof huge, moved: number | null) => loadSentence(l, d0, moved).join('')
    expect(say(applyMoves(huge, moves), moves.length)).toBe('Friday would still be 4 h too full.')
    expect(say(huge, 0)).toBe('Friday is 5 h too full.')
    expect(loadSentence(huge, d0, null)).toEqual(['Friday is ', '5 h', ' too full.'])
    expect(say(lines([]), null)).toBe('The next two weeks are open.')
    expect(say(lines([T('a', { due_date: d0, estimate_min: 30 })]), null)).toBe('Every day in the next two weeks fits.')
    expect(say(lines([T('a', { due_date: d0, estimate_min: 30 })]), 2)).toBe('Every day fits now.')
    expect(say(lines([]).slice(1), null)).toBe('These two weeks are open.')
  })
})

describe('the sentence on Now', () => {
  const say = (tasks: Task[], events: CalendarEvent[], at = now, tomorrow?: ReturnType<typeof itemsInRange>[0]) => {
    const items = itemsInRange(events, tasks, d0, d0, tz)
    const b = brief({ tasks, items, now: at, tz, settings, load: dayLoad(tasks, items, d0, at, tz, settings), tomorrow })
    return `${b.mark}${b.rest} ${b.line}`
  }
  const bill = T('Pay bill', { due_date: '2026-12-22', estimate_min: 15 })
  it('names the next fixed item and what fits before it', () => expect(say([bill], [E('Lecture', '10:50', '12:00')])).toBe('50 min until Lecture. “Pay bill” fits before it: overdue by 1 day, 15 min.'))
  it('does not claim that something fits when it does not', () => expect(say([T('Essay', { due_date: d0, estimate_min: 90 })], [E('Lecture', '10:50', '12:00')])).toBe('50 min until Lecture. “Essay” is first on your list. It needs 1 h 30 min, so start it after Lecture: due today.'))
  it('counts with your usual pace when the suggested times do', () => {
    const items = itemsInRange([E('Lecture', '10:50', '12:00')], [], d0, d0, tz), b = brief({ tasks: [T('Essay', { due_date: d0, estimate_min: 45 })], items, now, tz, settings, load: dayLoad([], items, d0, now, tz, settings), pace: 1.35 })
    expect(b.line).toBe('“Essay” is first on your list. It needs 1 h at your pace, so start it after Lecture: due today.')
  })
  it('knows when a class is on', () => expect(say([bill], [E('Lecture', '09:30', '11:00'), E('Lab', '13:00', '16:00')])).toBe('Until 11:00 AM: Lecture. Then 2 h free before Lab.'))
  it('adds up a day without fixed items', () => expect(say([T('Long', { due_date: d0, estimate_min: 800 })], [])).toBe('No classes or events today. “Long” is first: due today, 13 h 20 min. The list is 1 h 20 min longer than the time left.'))
  it('marks an assumed length', () => expect(say([T('Read', { focus_date: d0 })], [])).toMatch(/one of your priorities, about 45 min, assumed\.$/))
  it('counts down to your own planned work too', () => {
    const essay = T('Essay', { due_date: d0, estimate_min: 60, scheduled_start: '2026-12-23T03:00:00Z', scheduled_end: '2026-12-23T04:00:00Z' })
    expect(say([essay], [E('Lab', '13:00', '16:00')])).toBe('1 h until Essay. You planned it for 11:00 AM: due today, 1 h.')
    expect(say([essay, bill], [])).toBe('1 h until Essay. “Pay bill” fits before it: overdue by 1 day, 15 min.')
  })
  it('names an all-day event and one after the planning hours', () => {
    const trip = { ...DEFAULTS.events, id: 'trip', title: 'Field trip', all_day: true, start_date: d0, end_date: d0 } as CalendarEvent
    expect(say([], [trip])).toBe('All day: Field trip. Nothing is planned yet.')
    expect(say([bill], [E('Bus', '23:00', '23:30')], new Date('2026-12-23T14:30:00Z'))).toBe('30 min until Bus. Your planning hours are over.')
  })
  it('looks at tomorrow in the evening', () => {
    const tomorrow = itemsInRange([E('Lecture', '08:00', '09:30', '2026-12-24')], [], '2026-12-24', '2026-12-24', tz)[0]
    expect(say([bill], [], new Date('2026-12-23T14:30:00Z'), tomorrow)).toBe('Your planning hours are over. Tomorrow starts with Lecture at 8:00 AM.')
  })
})

describe('work planned for a later day', () => {
  const tasks = [T('later', { due_date: d0, focus_date: '2026-12-24', estimate_min: 60 }), T('today', { due_date: d0, estimate_min: 30 })]
  it('is neither placed today nor counted against it, and is not the next thing', () => {
    const plan = planDay({ tasks, items: [], day: d0, now, tz, settings })
    expect(plan.blocks.map(b => b.task.id)).toEqual(['today'])
    expect(plan.unplaced).toMatchObject([{ task: { id: 'later' }, why: 'Already planned for Thu, Dec 24' }])
    expect(dayLoad(tasks, [], d0, now, tz, settings).demand).toBe(30)
    expect(nextAction(tasks, [], now, tz)?.task.id).toBe('today')
  })
})

describe('the road', () => {
  it('draws what began yesterday and what ends tomorrow at its place in this day', () => {
    const night = [E('Overnight', '22:00', '23:00', '2026-12-22'), E('Tonight', '23:00', '23:59')]
    night[0].end_at = '2026-12-22T22:00:00.000Z' // 6:00 AM today
    night[1].end_at = '2026-12-23T18:00:00.000Z' // 2:00 AM tomorrow
    const r = road(itemsInRange(night, [], d0, d0, tz), [], { start: 480, end: 1320 }, null, tz, d0)
    expect(r.stretches.filter(s => s.kind === 'item').map(s => [s.key, s.start, s.end])).toEqual([[`e:Overnight:2026-12-22`, 0, 360], [`e:Tonight:${d0}`, 1380, 1440]])
    const block = [T('late work', { scheduled_start: '2026-12-22T15:00:00Z', scheduled_end: '2026-12-22T17:00:00Z' })] // 11 PM to 1 AM
    expect(road(itemsInRange([], block, d0, d0, tz), [], { start: 480, end: 1320 }, null, tz, d0).stretches[0]).toMatchObject({ start: 0, end: 60 })
  })
  it('fills the day with fixed items, suggestions and what is free between them, without overlaps', () => {
    const tasks = [T('a', { due_date: d0, estimate_min: 60 })], items = itemsInRange([E('Early', '08:00', '09:30'), E('Class', '13:00', '16:00')], tasks, d0, d0, tz)
    const plan = planDay({ tasks, items, day: d0, now, tz, settings })
    const r = road(items, plan.blocks, { start: 480, end: 1320 }, 600, tz, d0)
    expect(r.stretches.map(s => [s.kind, s.start, s.end])).toEqual([['item', 480, 570], ['idea', 600, 660], ['free', 660, 780], ['item', 780, 960], ['free', 960, 1320]])
    expect(r.stretches[0].past).toBe(true)
    expect([r.from, r.to]).toEqual([480, 1320])
  })
  it('grows for something outside the planning hours', () => expect(road(itemsInRange([E('Flight', '05:30', '07:00')], [], d0, d0, tz), [], { start: 480, end: 1320 }, null, tz, d0)).toMatchObject({ from: 300, to: 1320 }))
})

describe('money', () => {
  const entry = (x: Partial<MoneyEntry>) => ({ id: 'e', kind: 'expense', note: null, entry_date: d0, created_at: '2026-12-01', updated_at: '', category: 'Food', amount: 1, ...x }) as MoneyEntry
  const budget = (category: string, monthly_limit: number) => ({ id: category, category, monthly_limit }) as MoneyBudget
  const past = [entry({ note: 'Jeepney to campus', category: 'Transport' })]
  it.each([
    ['spent 150 food lunch', { kind: 'expense', amount: 150, category: 'Food', note: 'lunch' }], ['₱85 jeepney to campus', { amount: 85, category: 'Transport', note: 'jeepney to campus' }],
    ['paid 1,200.50 for bills internet', { amount: 1200.5, category: 'Bills', note: 'internet' }], ['received 5000 from allowance', { kind: 'income', amount: 5000, category: 'Income', note: 'allowance' }],
    ['php 40 photocopy', { amount: 40, category: 'Other', note: 'photocopy' }], ['spent 60 pesos fun', { amount: 60, category: 'Fun', note: null }],
  ])('reads “%s”', (text, x) => expect(parseMoney(text, past, [])).toMatchObject(x))
  it.each(['150 lunch boxes', 'pay 2 bills', 'paid', 'spend three hours on essay', '$20 book', 'spent 1.5.2 x', 'Quiz 3 fri 9am',
    'spend 2 hours on thesis friday', 'spent 3 hours reading', 'bought 3 notebooks', 'got 3 quizzes', 'received 2 emails', 'received 12 emails', 'paid 2 bills', 'got 95 on quiz 3', 'spend 30 min on review'])('leaves “%s” alone', text => expect(parseMoney(text, past, [])).toBeNull())
  it('takes the sign of the set currency only', () => {
    expect(parseMoney('$20 book', [], [], 'USD')).toMatchObject({ amount: 20 })
    expect(parseMoney('€20 book', [], [], 'USD')).toBeNull()
    expect(parseMoney('₱20 book', [], [], 'EUR')).toBeNull()
    expect(parseMoney('bought ₱60 pens', [], [])).toMatchObject({ amount: 60, note: 'pens' })
  })
  it('keeps one spelling per category and whole centavos per day', () => {
    expect(sameCategory('food ', ['Food'])).toBe('Food')
    expect(sameCategory('Books', ['Food'])).toBe('Books')
    expect(monthSummary([], [budget('Food', 26.1)], '2026-12', d0).perDay).toBe(2.9)
  })
  it('adds up a month and spreads what is left over the days that remain', () => {
    const s = monthSummary([entry({ amount: 0.1 }), entry({ amount: 0.2 }), entry({ amount: 900, category: 'Books' }), entry({ amount: 5000, kind: 'income', category: 'Income' }), entry({ amount: 999, entry_date: '2026-11-30' })], [budget('Food', 900.3)], '2026-12', d0)
    expect(s).toMatchObject({ income: 5000, spent: 900.3, limit: 900.3, limited: 0.3, left: 900, daysLeft: 9, perDay: 100 }) // 23 to 31 December is nine days
    expect(s.rows.map(r => [r.category, r.spent, r.left])).toEqual([['Food', 0.3, 900], ['Books', 900, null]])
  })
  it('does not promise money for a past month or below zero', () => {
    expect(monthSummary([], [budget('Food', 100)], '2026-11', d0).perDay).toBeNull()
    expect(monthSummary([entry({ amount: 300 })], [budget('Food', 100)], '2026-12', d0)).toMatchObject({ left: -200, perDay: 0 })
  })
  it('shows amounts and survives an unknown code', () => { expect(formatMoney(1200.5, 'PHP')).toBe('₱1,200.50'); expect(formatMoney(85, 'PHP')).toBe('₱85') })
})

describe('notes from one line', () => {
  it('keeps the whole text and the subject', () => {
    const line = 'note: max moment wL^2/8 #CE411', c = parseCapture(line, { tz, now, categories: [], projects: [], subjects: [{ id: 's1', code: 'CE 411', name: 'Structural Theory', archived: false }] })
    expect(c.kind).toBe('note')
    expect(captureRows(c, 'note', line, tz, 0, safeUrl)).toEqual({ table: 'notes', row: { title: 'max moment wL^2/8 #CE411', body: null, subject_id: 's1', project_id: null } })
  })
})
