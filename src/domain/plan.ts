// Capacity and day planning. Deterministic: fixed commitments never move, proposals never overlap them,
// every proposal says why it is there, and nothing is saved until the user accepts it.
import { formatDate, localDate, localMinutes, minutesLabel, zoned } from './dates'
import { compareTasks, dueDay, isOpen, isOverdue } from './tasks'
import type { CalItem } from './calendar'
import type { ISODate, Task } from './types'

export interface Slot { start: number; end: number } // minutes after local midnight of the planned day
export interface PlanSettings { plan_start: number; plan_end: number; default_estimate: number }
/** Every time line and all free time cover the whole day, midnight to midnight. The planning hours in the settings only limit what LifeOS suggests by itself. */
export const WHOLE_DAY = { plan_start: 0, plan_end: 1440 }

/** Merged busy time on a day, clipped to a window. Deadlines and finished items take no time. */
export function busySlots(items: CalItem[], day: ISODate, win: Slot): Slot[] {
  const raw = items.filter(i => !i.allDay && i.kind !== 'deadline' && !i.done && !i.free && i.startMin !== undefined && i.endMin !== undefined)
    .map(i => { const shift = (Date.parse(day) - Date.parse(i.date)) / 60_000; return { start: i.startMin! - shift, end: i.endMin! - shift } }) // items that began the day before
    .map(s => ({ start: Math.max(win.start, s.start), end: Math.min(win.end, s.end) }))
    .filter(s => s.end > s.start).sort((a, b) => a.start - b.start)
  const out: Slot[] = []
  for (const s of raw) { const last = out.at(-1); if (last && s.start <= last.end) last.end = Math.max(last.end, s.end); else out.push({ ...s }) }
  return out
}

export function freeSlots(busy: Slot[], win: Slot): Slot[] {
  const out: Slot[] = []
  let at = win.start
  for (const b of busy) { if (b.start > at) out.push({ start: at, end: b.start }); at = Math.max(at, b.end) }
  if (win.end > at) out.push({ start: at, end: win.end })
  return out
}
const total = (s: Slot[]) => s.reduce((n, x) => n + x.end - x.start, 0)

/** The part of the day that is still ahead, or of the planning hours when they are given. */
export function windowFor(day: ISODate, now: Date, tz: string, s: Pick<PlanSettings, 'plan_start' | 'plan_end'> = WHOLE_DAY): Slot {
  const today = localDate(now, tz)
  if (day < today) return { start: s.plan_end, end: s.plan_end }
  if (day > today) return { start: s.plan_start, end: s.plan_end }
  const next = Math.ceil(localMinutes(now, tz) / 5) * 5
  return { start: Math.min(s.plan_end, Math.max(s.plan_start, next)), end: s.plan_end }
}

/** Open top-level work that belongs to a day: chosen priorities, due that day, and (today only) overdue. */
export function workFor(tasks: Task[], day: ISODate, now: Date, tz: string): Task[] {
  const isToday = day === localDate(now, tz)
  return tasks.filter(t => !t.parent_id && isOpen(t) && t.status !== 'waiting' &&
    (t.focus_date === day || dueDay(t, tz) === day || (isToday && isOverdue(t, now, tz))))
    .sort((a, b) => Number(b.focus_date === day) - Number(a.focus_date === day) || compareTasks(now, tz)(a, b))
}
/** The day a task is planned for, when that is after `day`: the user already decided when to do it, so it is not placed or counted here. */
const plannedLater = (t: Task, day: ISODate, tz: string) => { const d = (t.scheduled_start && localDate(t.scheduled_start, tz)) || t.focus_date; return d && d > day ? d : null }
const hasBlock = (t: Task, day: ISODate, now: Date, tz: string) =>
  !!t.scheduled_start && !!t.scheduled_end && localDate(t.scheduled_start, tz) === day && new Date(t.scheduled_end) > now

export interface DayLoad {
  free: number         // unscheduled minutes left in the day
  committed: number    // classes, events, exams
  planned: number      // task blocks already on the calendar
  demand: number       // minutes of today's work that has no block yet
  assumed: number      // how many of those tasks have no estimate (default minutes used)
  over: number         // demand that does not fit
}
export function dayLoad(tasks: Task[], items: CalItem[], day: ISODate, now: Date, tz: string, s: PlanSettings, factor = 1): DayLoad {
  const win = windowFor(day, now, tz)
  const committed = total(busySlots(items.filter(i => i.kind !== 'block'), day, win))
  const all = total(busySlots(items, day, win))
  const free = win.end - win.start - all
  const open = workFor(tasks, day, now, tz).filter(t => !hasBlock(t, day, now, tz) && !plannedLater(t, day, tz))
  const demand = open.reduce((n, t) => n + needed(t, s.default_estimate, factor), 0)
  return { free, committed, planned: all - committed, demand, assumed: open.filter(t => !t.estimate_min).length, over: Math.max(0, demand - free) }
}
/** Minutes to set aside for a task: its estimate at the user's pace, in steps of five. */
export const needed = (t: Task, fallback: number, factor: number) => Math.max(5, Math.round(((t.estimate_min ?? fallback) * (t.estimate_min ? factor : 1)) / 5) * 5)

export interface Proposal { task: Task; start: string; end: string; minutes: number; assumed: boolean; partial: number | null; why: string }
export interface DayPlan { blocks: Proposal[]; unplaced: { task: Task; why: string }[] }

const MIN_BLOCK = 25
interface PlanInput { tasks: Task[]; items: CalItem[]; day: ISODate; now: Date; tz: string; settings: PlanSettings; factor?: number; gap?: number }
/**
 * Places today's unscheduled work into free time, most important first, earliest slot that fits, with a short break between blocks.
 * A task due at a set time later that day moves ahead only when it would otherwise be too late or cut short.
 */
export function planDay(o: PlanInput): DayPlan {
  const { tasks, day, now, tz } = o
  const work = workFor(tasks, day, now, tz).filter(t => !hasBlock(t, day, now, tz)), later = work.filter(t => plannedLater(t, day, tz)), order = work.filter(t => !later.includes(t))
  const due = (t: Task) => (t.due_at && localDate(t.due_at, tz) === day && new Date(t.due_at) > now ? +new Date(t.due_at) : null)
  const first: Task[] = []
  for (;;) {
    const plan = place(o, [...first.sort((a, b) => due(a)! - due(b)!), ...order.filter(t => !first.includes(t))])
    const missed = order.find(t => due(t) !== null && !first.includes(t) && (plan.unplaced.some(u => u.task === t) || plan.blocks.some(b => b.task === t && b.partial)))
    if (!missed) return { ...plan, unplaced: [...plan.unplaced, ...later.map(t => ({ task: t, why: `Already planned for ${formatDate(plannedLater(t, day, tz)!, { weekday: 'short', month: 'short', day: 'numeric' })}` }))] }
    first.push(missed)
  }
}
function place({ items, day, now, tz, settings, factor = 1, gap = 10 }: PlanInput, order: Task[]): DayPlan {
  let slots = freeSlots(busySlots(items, day, windowFor(day, now, tz, settings)), windowFor(day, now, tz, settings))
  const plan: DayPlan = { blocks: [], unplaced: [] }
  for (const t of order) {
    const want = needed(t, settings.default_estimate, factor)
    // A timed deadline later that day caps when the work must end.
    const dueSameDay = t.due_at && localDate(t.due_at, tz) === day && new Date(t.due_at) > now
    const cap = dueSameDay ? localMinutes(t.due_at!, tz) : 1440
    const room = (s: Slot) => Math.min(s.end, cap) - s.start
    let slot = slots.find(s => room(s) >= want), len = want
    if (!slot) { // no slot is long enough: start in the longest one rather than leaving the day empty
      slot = [...slots].sort((a, b) => room(b) - room(a))[0]
      len = slot ? Math.floor(room(slot) / 5) * 5 : 0
      if (!slot || len < MIN_BLOCK) {
        plan.unplaced.push({ task: t, why: !slots.some(s => s.end - s.start >= MIN_BLOCK) ? 'No free time left in your planning hours' : dueSameDay ? 'No free time before it is due' : `Needs ${want} min; no gap that long is left` })
        continue
      }
    }
    const start = slot.start, end = start + len
    plan.blocks.push({ task: t, start: at(day, start, tz), end: at(day, end, tz), minutes: len, assumed: !t.estimate_min, partial: len < want ? want : null, why: reasons(t, day, now, tz)[0] ?? 'Next in your order' })
    slots = slots.flatMap(s => (s === slot ? [{ start: end + gap, end: s.end }] : [s])).filter(s => s.end - s.start >= 5)
  }
  plan.blocks.sort((a, b) => a.start.localeCompare(b.start))
  return plan
}
const at = (day: ISODate, m: number, tz: string) => zoned(day, `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, tz)

/** Plain facts that explain a task's position, strongest first. */
export function reasons(t: Task, day: ISODate, now: Date, tz: string): string[] {
  const out: string[] = []
  const due = dueDay(t, tz)
  if (isOverdue(t, now, tz)) { const n = due ? Math.round((Date.parse(localDate(now, tz)) - Date.parse(due)) / 86_400_000) : 0; out.push(n > 0 ? `Overdue by ${n} day${n === 1 ? '' : 's'}` : 'Overdue since earlier today') }
  if (t.focus_date === day) out.push('One of your priorities')
  if (!isOverdue(t, now, tz) && due === day) out.push('Due today')
  else if (due && due > day) { const n = Math.round((Date.parse(due) - Date.parse(day)) / 86_400_000); out.push(n === 1 ? 'Due tomorrow' : `Due in ${n} days`) }
  if (t.priority >= 3) out.push(t.priority === 4 ? 'Marked urgent' : 'High priority')
  if (t.status === 'in_progress') out.push('Already started')
  return out
}

/**
 * The single next thing to do. Today's work first, then the soonest deadlines.
 * When a commitment is close, work that fits the gap comes before work that does not. `assumed`: minutes for work without an estimate.
 */
export function nextAction(tasks: Task[], items: CalItem[], now: Date, tz: string, assumed = 0, pace = 1): { task: Task; why: string[]; gap: number | null } | null {
  const day = localDate(now, tz)
  const nowMin = localMinutes(now, tz)
  const next = busySlots(items, day, { start: nowMin, end: 1440 })[0]
  const gap = next ? next.start - nowMin : null
  const current = tasks.find(t => isOpen(t) && t.scheduled_start && t.scheduled_end && new Date(t.scheduled_start) <= now && new Date(t.scheduled_end) > now)
  if (current) return { task: current, why: ['Planned for now', ...reasons(current, day, now, tz)], gap }
  // Work that has its own time or day later on comes after work that has none.
  const settled = (t: Task) => !!plannedLater(t, day, tz) || (!!t.scheduled_start && new Date(t.scheduled_start) > now)
  const all = workFor(tasks, day, now, tz), today = all.filter(t => !settled(t)), later = all.filter(settled)
  const rest = tasks.filter(t => !t.parent_id && isOpen(t) && t.status !== 'waiting' && !all.includes(t)).sort((a, b) => Number(settled(a)) - Number(settled(b)) || compareTasks(now, tz)(a, b))
  const pool = [...today, ...later, ...rest]
  if (!pool.length) return null
  const fits = (t: Task) => gap === null || gap <= 0 || (t.estimate_min ?? assumed) * (t.estimate_min ? pace : 1) <= gap
  const pick = pool.slice(0, Math.max(today.length, 3)).find(fits) ?? pool[0]
  const why = reasons(pick, day, now, tz)
  if (gap !== null && gap > 0 && pick.estimate_min && pick.estimate_min * pace <= gap) why.push(`Fits the ${minutesLabel(gap)} before what comes next`)
  return { task: pick, why: why.length ? why : ['Top of your list'], gap }
}
