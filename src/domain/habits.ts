// Habits: fixed weekdays, or "any N days a week". No streaks: a missed day changes nothing except the count.
import { addDays, diffDays, startOfWeek, weekday } from './dates'
import type { Goal, Habit, HabitLog, ISODate, Milestone, Project, Task } from './types'
import { projectProgress } from './insights'

export const loggedOn = (h: Habit, logs: HabitLog[], d: ISODate) => logs.find(l => l.habit_id === h.id && l.log_date === d)

/** Days planned between two dates, inclusive. "N a week" is spread evenly over part weeks and never exceeds the days available. */
export function expected(h: Habit, from: ISODate, to: ISODate): number {
  const start = h.start_date > from ? h.start_date : from
  const days = diffDays(start, to) + 1
  if (days <= 0) return 0
  if (!h.weekdays.length) return Math.min(days, Math.round((h.times_per_week * days) / 7))
  let n = 0
  for (let i = 0; i < days; i++) if (h.weekdays.includes(weekday(addDays(start, i)))) n++
  return n
}

export function weekStatus(h: Habit, logs: HabitLog[], today: ISODate, weekStart: number): { done: number; target: number; days: { day: ISODate; planned: boolean; log?: HabitLog }[] } {
  const mon = startOfWeek(today, weekStart)
  const days = Array.from({ length: 7 }, (_, i) => { const day = addDays(mon, i); return { day, planned: h.weekdays.length ? h.weekdays.includes(weekday(day)) : true, log: loggedOn(h, logs, day) } })
  return { done: days.filter(d => d.log).length, target: h.weekdays.length || h.times_per_week, days }
}

/** Worth showing today: planned for this weekday, or the weekly count is not reached yet. Logged today stays visible. */
export function dueToday(h: Habit, logs: HabitLog[], today: ISODate, weekStart: number): boolean {
  if (h.archived || h.start_date > today) return false
  if (loggedOn(h, logs, today)) return true
  if (h.weekdays.length) return h.weekdays.includes(weekday(today))
  const w = weekStatus(h, logs, today, weekStart)
  return w.done < w.target
}

export const cadence = (h: Pick<Habit, 'weekdays' | 'times_per_week'>) => {
  if (!h.weekdays.length) return `${h.times_per_week} day${h.times_per_week === 1 ? '' : 's'} a week`
  if (h.weekdays.length === 7) return 'Every day'
  return [...h.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(', ')
}

/** Goal progress: its own measure when set, otherwise the average of linked projects. Null when there is nothing to measure. */
export function goalProgress(g: Goal, projects: Project[], milestones: Milestone[], tasks: Task[]): { pct: number; label: string } | null {
  if (g.metric_target && g.metric_target > 0) {
    const cur = g.metric_current ?? 0
    return { pct: Math.min(100, Math.max(0, (cur / g.metric_target) * 100)), label: `${cur} of ${g.metric_target}${g.metric_unit ? ` ${g.metric_unit}` : ''}` }
  }
  const linked = projects.filter(p => p.goal_id === g.id && p.status !== 'archived')
  const known = linked.map(p => (p.status === 'completed' ? { pct: 100 } : projectProgress(p, milestones, tasks))).filter(x => x !== null)
  if (!known.length) return null
  return { pct: known.reduce((n, x) => n + x.pct, 0) / known.length, label: `Average of ${known.length} project${known.length === 1 ? '' : 's'}` }
}
