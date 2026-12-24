// Load against capacity, day by day, and the moves that would even it out. Deterministic and always a proposal:
// nothing here is saved until the user keeps it. A move never goes past a deadline, never touches work the user gave a time,
// never moves an exam or quiz, and never makes another day too full.
import { addDays, localDate, localMinutes } from './dates'
import { itemsOn, type CalItem } from './calendar'
import { busySlots, freeSlots, windowFor, type PlanSettings } from './plan'
import { dueDay, isOpen } from './tasks'
import type { AcademicRequirement, ISODate, Task } from './types'

export interface LevelSettings extends PlanSettings { daily_limit: number }
/** Things that happen at a moment. They mark a day; the work for them is a task of its own. */
const MOMENTS = ['exam', 'quiz', 'recitation']

/** The day a task's work falls on: its own time, else the day chosen for it, else its deadline. Late work belongs to today. Null = no day yet. */
export function workDay(t: Task, today: ISODate, tz: string): ISODate | null {
  const placed = t.scheduled_start && localDate(t.scheduled_start, tz)
  if (placed && placed >= today) return placed
  if (t.focus_date && t.focus_date >= today) return t.focus_date
  const due = dueDay(t, tz)
  return due && (due < today ? today : due)
}

/** `moment`: an exam, quiz or recitation with a length of its own. It takes time that day and is never moved. */
export interface Work { task: Task; minutes: number; assumed: boolean; placed: boolean; moment: boolean }
export interface DayLine {
  day: ISODate
  start: number       // first minute of the planning hours that is still ahead
  work: Work[]
  moments: Task[]     // exams, quizzes and recitations that day
  fixed: CalItem[]    // classes and events
  committed: number   // minutes of those inside the planning hours
  capacity: number    // minutes of work the day can take: free planning time, at most the daily limit
  total: number       // minutes of work on it
  over: number
}

interface Input { tasks: Task[]; items: CalItem[]; reqs: AcademicRequirement[]; from: ISODate; days: number; now: Date; tz: string; settings: LevelSettings }

export function ahead({ tasks, items, reqs, from, days, now, tz, settings }: Input): DayLine[] {
  const today = localDate(now, tz)
  const moment = new Set(reqs.filter(r => MOMENTS.includes(r.requirement_type)).map(r => r.task_id))
  const open = tasks.filter(t => isOpen(t) && !t.parent_id && t.status !== 'waiting')
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i)
    const mine = open.filter(t => workDay(t, today, tz) === day)
    const isMoment = (t: Task) => moment.has(t.id) && !t.estimate_min && !t.scheduled_start
    const work = mine.filter(t => !isMoment(t)).map(t => {
      const placed = !!t.scheduled_start && localDate(t.scheduled_start, tz) >= today
      const minutes = placed && t.scheduled_end ? Math.round((+new Date(t.scheduled_end) - +new Date(t.scheduled_start!)) / 60_000) : t.estimate_min ?? settings.default_estimate
      return { task: t, minutes, assumed: !placed && !t.estimate_min, placed, moment: moment.has(t.id) }
    })
    const win = windowFor(day, now, tz, settings)
    const fixed = itemsOn(items, day).filter(x => x.kind === 'event' || x.kind === 'class' || x.kind === 'exam')
    const committed = busySlots(fixed, day, win).reduce((n, s) => n + s.end - s.start, 0)
    const capacity = Math.max(0, Math.min(settings.daily_limit, win.end - win.start - committed))
    const total = work.reduce((n, w) => n + w.minutes, 0)
    return { day, start: win.start, work, moments: mine.filter(isMoment), fixed, committed, capacity, total, over: Math.max(0, total - capacity) }
  })
}

export interface Move { task: Task; from: ISODate; to: ISODate; minutes: number }

/** Fewest moves first: the largest piece that fits elsewhere goes to the nearest day with room, earlier days before later ones. */
export function level(lines: DayLine[], today: ISODate, tz: string): Move[] {
  const total = new Map(lines.map(l => [l.day, l.total])), capacity = new Map(lines.map(l => [l.day, l.capacity]))
  const days = lines.map(l => l.day)
  const moves: Move[] = []
  /** Work due at a set time that day needs enough free time before it. */
  const inTime = (w: Work, d: ISODate) => {
    if (!w.task.due_at || localDate(w.task.due_at, tz) !== d) return true
    const line = lines[days.indexOf(d)], win = { start: line.start, end: localMinutes(w.task.due_at, tz) }
    return win.end > win.start && freeSlots(busySlots(line.fixed, d, win), win).reduce((n, s) => n + s.end - s.start, 0) >= w.minutes
  }
  for (const l of lines) {
    const candidates = l.work.filter(w => !w.placed && !w.moment).sort((a, b) => b.minutes - a.minutes || a.task.id.localeCompare(b.task.id))
    for (const w of candidates) {
      if (total.get(l.day)! <= l.capacity) break
      const due = dueDay(w.task, tz)
      if (due && due < today) continue // already late: today is the earliest it can be
      const at = days.indexOf(l.day)
      const nearest = [...days.slice(0, at).reverse(), ...days.slice(at + 1)].filter(d => !due || d <= due)
      const to = nearest.find(d => total.get(d)! + w.minutes <= capacity.get(d)! && inTime(w, d))
      if (!to) continue
      total.set(l.day, total.get(l.day)! - w.minutes)
      total.set(to, total.get(to)! + w.minutes)
      moves.push({ task: w.task, from: l.day, to, minutes: w.minutes })
    }
  }
  return moves
}

/** The lines as they would be after the moves. */
export function applyMoves(lines: DayLine[], moves: Move[]): DayLine[] {
  const all = lines.flatMap(l => l.work)
  return lines.map(l => {
    const work = [...l.work.filter(w => !moves.some(m => m.task.id === w.task.id)), ...moves.filter(m => m.to === l.day).map(m => all.find(w => w.task.id === m.task.id)!)]
    const total = work.reduce((n, w) => n + w.minutes, 0)
    return { ...l, work, total, over: Math.max(0, total - l.capacity) }
  })
}
