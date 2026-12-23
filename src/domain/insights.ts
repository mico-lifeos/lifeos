// Measurements with stated definitions. Each function documents its population, unit and missing-data rule,
// and METRICS holds the same text for the UI. No composite scores and nothing inferred about focus, mood or effort.
import { addDays, diffDays, localDate, weekday, zoned } from './dates'
import { busySlots, windowFor } from './plan'
import { dueDay, isOpen, isOverdue } from './tasks'
import { expected } from './habits'
import type { CalItem } from './calendar'
import type { FocusSession, Habit, HabitLog, ISODate, Milestone, Project, Task } from './types'

export const METRICS = {
  completed: 'Top-level tasks whose completion time falls in the period, in your time zone. Subtasks are not counted.',
  onTime: 'Of tasks whose deadline fell in the period and has passed: the share finished by the deadline. A date-only deadline ends at midnight. Unfinished ones count as late. Archived tasks and tasks without a deadline are left out.',
  accuracy: 'Tracked time divided by your estimate, for finished tasks that have both. The figure is the median, so one unusual task does not move it much. It needs at least 5 such tasks.',
  focus: 'Minutes from focus sessions you started and stopped. Work you did not track is not included, so this is a minimum.',
  workload: 'Estimated minutes of open work due each day, against free minutes in your planning hours after classes and events. Overdue work counts on today, and today counts only the hours still ahead. Tasks without an estimate use your default and are counted as assumptions.',
  habits: 'Planned days that were logged, divided by planned days in the period. For habits on fixed weekdays, a log on another day does not make up for a missed one. Days before a habit started, and days still to come, are not counted.',
  overdue: 'Open tasks past their deadline right now. Age is whole days since the deadline.',
} as const

const top = (t: Task) => !t.parent_id
const within = (d: ISODate | null, from: ISODate, to: ISODate) => !!d && d >= from && d <= to
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }

export const completedIn = (tasks: Task[], from: ISODate, to: ISODate, tz: string) =>
  tasks.filter(t => top(t) && t.status === 'completed' && !!t.completed_at && within(localDate(t.completed_at, tz), from, to))

/** The instant a deadline passes: the exact time, or the end of the day for date-only deadlines. */
const deadlineMs = (t: Task, tz: string) => (t.due_at ? +new Date(t.due_at) : +new Date(zoned(addDays(t.due_date!, 1), '00:00', tz)))

export function onTime(tasks: Task[], from: ISODate, to: ISODate, now: Date, tz: string): { met: number; total: number; rate: number | null } {
  const due = tasks.filter(t => top(t) && t.status !== 'archived' && within(dueDay(t, tz), from, to) && deadlineMs(t, tz) <= +now)
  const met = due.filter(t => t.status === 'completed' && !!t.completed_at && +new Date(t.completed_at) <= deadlineMs(t, tz)).length
  return { met, total: due.length, rate: due.length ? met / due.length : null }
}

export const sessionMinutes = (s: FocusSession, now?: Date) => Math.max(0, Math.round((+(s.ended_at ? new Date(s.ended_at) : now ?? new Date(s.started_at)) - +new Date(s.started_at)) / 60_000))

export const MIN_ACCURACY_SAMPLE = 5
export function estimateAccuracy(tasks: Task[], sessions: FocusSession[]): { n: number; ratio: number | null; rows: { task: Task; actual: number; ratio: number }[] } {
  const spent = new Map<string, number>()
  for (const s of sessions) if (s.task_id && s.ended_at) spent.set(s.task_id, (spent.get(s.task_id) ?? 0) + sessionMinutes(s))
  const rows = tasks.filter(t => t.status === 'completed' && t.estimate_min && (spent.get(t.id) ?? 0) > 0)
    .map(t => ({ task: t, actual: spent.get(t.id)!, ratio: spent.get(t.id)! / t.estimate_min! }))
  return { n: rows.length, ratio: rows.length >= MIN_ACCURACY_SAMPLE ? median(rows.map(r => r.ratio)) : null, rows }
}
/** Multiplier for planning: the median ratio kept between 0.5 and 3, or 1 without enough data. */
export const paceFactor = (tasks: Task[], sessions: FocusSession[]) => { const r = estimateAccuracy(tasks, sessions).ratio; return r === null ? 1 : Math.min(3, Math.max(0.5, Math.round(r * 20) / 20)) }

export function focusBy(sessions: FocusSession[], from: ISODate, to: ISODate, tz: string, key: (s: FocusSession) => string | null) {
  const out = new Map<string | null, number>()
  for (const s of sessions) if (s.ended_at && within(localDate(s.started_at, tz), from, to)) { const k = key(s); out.set(k, (out.get(k) ?? 0) + sessionMinutes(s)) }
  return out
}

export interface LoadDay { day: ISODate; demand: number; free: number; tasks: number; assumed: number }
/** With `now`, today counts what is left of it: overdue work still to do, and only the hours still ahead. */
export function workload(tasks: Task[], items: CalItem[], from: ISODate, days: number, tz: string, s: { plan_start: number; plan_end: number; default_estimate: number }, now?: Date): LoadDay[] {
  const today = now && localDate(now, tz)
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i), win = now && day === today ? windowFor(day, now, tz, s) : { start: s.plan_start, end: s.plan_end }
    const due = tasks.filter(t => top(t) && isOpen(t) && (dueDay(t, tz) === day || (!!now && day === today && isOverdue(t, now, tz))))
    const busy = busySlots(items.filter(x => x.kind !== 'block'), day, win).reduce((n, b) => n + b.end - b.start, 0)
    return { day, demand: due.reduce((n, t) => n + (t.estimate_min ?? s.default_estimate), 0), free: win.end - win.start - busy, tasks: due.length, assumed: due.filter(t => !t.estimate_min).length }
  })
}

export function overdueAge(tasks: Task[], now: Date, tz: string): { count: number; median: number | null; oldest: number | null } {
  const today = localDate(now, tz)
  const ages = tasks.filter(t => top(t) && isOverdue(t, now, tz)).map(t => Math.max(0, diffDays(dueDay(t, tz)!, today)))
  return { count: ages.length, median: median(ages), oldest: ages.length ? Math.max(...ages) : null }
}

export function habitAdherence(habits: Habit[], logs: HabitLog[], from: ISODate, to: ISODate, today: ISODate): { done: number; planned: number; rate: number | null } {
  let done = 0, planned = 0
  for (const h of habits) {
    if (h.archived) continue
    const n = expected(h, from, to < today ? to : today)
    planned += n
    done += Math.min(n, new Set(logs.filter(l => l.habit_id === h.id && within(l.log_date, from, to) && (!h.weekdays.length || h.weekdays.includes(weekday(l.log_date)))).map(l => l.log_date)).size)
  }
  return { done, planned, rate: planned ? done / planned : null }
}

/** Progress from completion records: milestones when defined, otherwise tasks. */
export function projectProgress(p: Project, milestones: Milestone[], tasks: Task[]): { pct: number; label: string } | null {
  const ms = milestones.filter(m => m.project_id === p.id)
  if (ms.length) { const d = ms.filter(m => m.completed_at).length; return { pct: (d / ms.length) * 100, label: `${d} of ${ms.length} milestones` } }
  const ts = tasks.filter(t => t.project_id === p.id && !t.parent_id && t.status !== 'archived')
  if (ts.length) { const d = ts.filter(t => t.status === 'completed').length; return { pct: (d / ts.length) * 100, label: `${d} of ${ts.length} tasks` } }
  return null
}
