// Builds calendar items for a date range. Four distinct things are kept distinct:
//   'event' / 'class' / 'exam' -> fixed commitments (events table)
//   'block'                    -> a task's scheduled execution time (tasks.scheduled_*)
//   'deadline'                 -> a task's due date/time (tasks.due_*), a marker, never a time block
// All-day events are date ranges with no time-zone conversion.
import { addDays, addMonths, diffDays, localDate, localMinutes, localTime, startOfMonth, zoned } from './dates'
import { between } from './recurrence'
import { isOpen } from './tasks'
import type { CalendarEvent, ISODate, Task } from './types'

export type CalendarView = 'day' | 'week' | 'month' | 'agenda'
export const VIEWS: CalendarView[] = ['day', 'week', 'month', 'agenda']
/** The view the address asks for, else the one chosen in Settings. */
export const viewOf = (q: URLSearchParams, usual: CalendarView): CalendarView => VIEWS.find(k => k === q.get('view')) ?? usual
/** One page further (or back) in a view. */
export const turn = (view: CalendarView, on: ISODate, n: number): ISODate => view === 'month' ? addMonths(startOfMonth(on), n) : addDays(on, n * (view === 'week' ? 7 : view === 'agenda' ? 30 : 1))

export type CalKind = 'event' | 'class' | 'exam' | 'block' | 'deadline'
export interface CalItem {
  key: string
  kind: CalKind
  title: string
  date: ISODate              // local start day
  endDate: ISODate           // local last day (inclusive)
  allDay: boolean
  start?: string             // ISO instant (timed)
  end?: string
  startMin?: number          // minutes from local midnight on `date`
  endMin?: number            // may exceed 1440 for items running past midnight
  /** external = read-only, from a connected calendar or Google Classroom. */
  source: 'event' | 'task' | 'external'
  sourceId: string
  url?: string
  /** Marked "free" in the connected calendar: shown, but not counted as busy. */
  free?: boolean
  /** Nobody said when it ends: shown as “from 2:00 PM”. The end only keeps its place in the day. */
  openEnd?: boolean
  /** Outside items only: where it takes place, and the source by its name. */
  place?: string
  from?: string
  occurrence?: ISODate       // recurring event instance date
  recurring: boolean
  subjectId: string | null
  categoryId: string | null
  done?: boolean
  conflict?: boolean
}

/** An exam, quiz or recitation says what it is, also where its title does not. */
export const nameOf = (i: Pick<CalItem, 'kind' | 'title'> & { what?: string }) => (i.kind === 'exam' && !/\b(exam(ination)?s?|quiz(zes)?|tests?|midterms?|finals?|prelims?|orals?|recitation|defen[cs]e)\b/i.test(i.title) ? `${i.title} ${i.what ?? 'exam'}` : i.title)

const LONG: Record<string, string> = { lab: 'laboratory', lec: 'lecture', midterms: 'midterm', finals: 'final', prelims: 'prelim' }
/** What tells one exam of a subject from another: “Midterm Examination in Fluid Mechanics” is the midterm, “Laboratory midterm” is another exam. */
export function examWords(title: string, subject?: { name: string; code: string | null } | null) {
  let s = title.toLowerCase()
  for (const k of [subject?.name, subject?.code, subject?.code?.replace(/\W/g, '')]) if (k && k.length > 2) s = s.split(k.toLowerCase()).join(' ')
  return [...new Set((s.match(/[a-z0-9]+/g) ?? []).map(w => LONG[w] ?? w).filter(w => !/^(exams?|examinations?|in|of|for|the|and|on)$/.test(w)))].sort().join(' ')
}
/** An exam held in the hour of its own class takes the place of that class: no clash. */
export const inClass = (a: Pick<CalItem, 'kind' | 'subjectId'>, b: Pick<CalItem, 'kind' | 'subjectId'>) => !!a.subjectId && a.subjectId === b.subjectId && [a.kind, b.kind].sort().join() === 'class,exam'

export function eventItems(events: CalendarEvent[], from: ISODate, to: ISODate, tz: string): CalItem[] {
  const out: CalItem[] = []
  for (const e of events) {
    const base = { title: e.title, kind: e.kind as CalKind, source: 'event' as const, sourceId: e.id, recurring: !!e.recurrence,
      subjectId: e.subject_id, categoryId: e.category_id }
    if (e.all_day && e.start_date && e.end_date) {
      const span = diffDays(e.start_date, e.end_date)
      const starts = e.recurrence
        ? between(e.recurrence, e.recurrence.anchor ?? e.start_date, addDays(from, -span), to, e.exdates)
        : [e.start_date]
      for (const d of starts) {
        const end = addDays(d, span)
        if (end < from || d > to) continue
        out.push({ ...base, key: `e:${e.id}:${d}`, date: d, endDate: end, allDay: true, occurrence: e.recurrence ? d : undefined })
      }
    } else if (e.start_at && e.end_at) {
      const startDay = localDate(e.start_at, tz)
      const len = new Date(e.end_at).getTime() - new Date(e.start_at).getTime()
      const time = localTime(e.start_at, tz)
      const spanDays = Math.ceil(len / 86_400_000)
      const starts = e.recurrence
        ? between(e.recurrence, e.recurrence.anchor ?? startDay, addDays(from, -spanDays), to, e.exdates)
        : [startDay]
      for (const d of starts) {
        const start = e.recurrence ? zoned(d, time, tz) : e.start_at
        const end = new Date(new Date(start).getTime() + len).toISOString()
        const endDay = localDate(new Date(new Date(end).getTime() - 1), tz)
        if (endDay < from || d > to) continue
        const startMin = localMinutes(start, tz)
        out.push({ ...base, key: `e:${e.id}:${d}`, date: d, endDate: endDay, allDay: false, start, end,
          startMin, endMin: startMin + len / 60_000, occurrence: e.recurrence ? d : undefined })
      }
    }
  }
  return out
}

export function taskItems(tasks: Task[], from: ISODate, to: ISODate, tz: string): CalItem[] {
  const out: CalItem[] = []
  for (const t of tasks) {
    if (t.status === 'archived' || t.parent_id) continue
    const base = { title: t.title, source: 'task' as const, sourceId: t.id, recurring: !!t.recurrence,
      subjectId: t.subject_id, categoryId: t.category_id, done: !isOpen(t) }
    if (t.scheduled_start && t.scheduled_end) {
      const d = localDate(t.scheduled_start, tz), last = localDate(new Date(new Date(t.scheduled_end).getTime() - 1), tz)
      if (last >= from && d <= to) {
        const startMin = localMinutes(t.scheduled_start, tz)
        const len = (new Date(t.scheduled_end).getTime() - new Date(t.scheduled_start).getTime()) / 60_000
        out.push({ ...base, key: `b:${t.id}`, kind: 'block', date: d, endDate: last,
          allDay: false, start: t.scheduled_start, end: t.scheduled_end, startMin, endMin: startMin + len })
      }
    }
    const due = t.due_date ?? (t.due_at ? localDate(t.due_at, tz) : null)
    if (due && due >= from && due <= to) {
      out.push({ ...base, key: `d:${t.id}`, kind: 'deadline', date: due, endDate: due, allDay: !t.due_at,
        start: t.due_at ?? undefined, startMin: t.due_at ? localMinutes(t.due_at, tz) : undefined })
    }
  }
  return out
}

/** Marks timed commitments and execution blocks that overlap. Deadlines never conflict; where nobody said when an exam ends, only its start can run into something. */
export function markConflicts(items: CalItem[]): CalItem[] {
  const timed = items.filter(i => !i.allDay && i.kind !== 'deadline' && !i.done && !i.free && i.start && i.end)
    .map(i => { const from = Date.parse(i.start!); return { i, from, to: i.openEnd ? from + 60_000 : Date.parse(i.end!) } }).sort((a, b) => a.from - b.from)
  const hit = new Set<string>()
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      if (timed[j].from >= timed[i].to) break
      if (!inClass(timed[i].i, timed[j].i)) { hit.add(timed[i].i.key); hit.add(timed[j].i.key) }
    }
  }
  return items.map(i => (hit.has(i.key) ? { ...i, conflict: true } : i))
}

export function itemsInRange(events: CalendarEvent[], tasks: Task[], from: ISODate, to: ISODate, tz: string) {
  return markConflicts([...eventItems(events, from, to, tz), ...taskItems(tasks, from, to, tz)])
}

export const itemsOn = (items: CalItem[], d: ISODate) => items.filter(i => i.date <= d && i.endDate >= d)

/** The timed items of a day in minutes of that day: one that began the evening before starts below 0, one that runs on ends above 1440. */
export const timedOn = (items: CalItem[], d: ISODate) => itemsOn(items, d).filter(i => !i.allDay && i.startMin !== undefined)
  .map(i => { const shift = diffDays(i.date, d) * 1440; return shift ? { ...i, startMin: i.startMin! - shift, endMin: i.endMin === undefined ? undefined : i.endMin - shift } : i })

/** Side-by-side lanes for overlapping timed items in one day column. */
export function layoutDay(items: CalItem[]): (CalItem & { lane: number; lanes: number })[] {
  const timed = items.filter(i => !i.allDay && i.startMin !== undefined)
    .sort((a, b) => a.startMin! - b.startMin! || (b.endMin ?? 0) - (a.endMin ?? 0))
  const out: (CalItem & { lane: number; lanes: number })[] = []
  let cluster: (CalItem & { lane: number; lanes: number })[] = []
  let clusterEnd = -1
  const flush = () => { const n = Math.max(1, ...cluster.map(c => c.lane + 1)); cluster.forEach(c => (c.lanes = n)); out.push(...cluster); cluster = [] }
  for (const it of timed) {
    const end = it.kind === 'deadline' ? it.startMin! + 30 : it.endMin!
    if (it.startMin! >= clusterEnd && cluster.length) flush()
    const used = new Set(cluster.filter(c => (c.kind === 'deadline' ? c.startMin! + 30 : c.endMin!) > it.startMin!).map(c => c.lane))
    let lane = 0
    while (used.has(lane)) lane++
    cluster.push({ ...it, lane, lanes: 1 })
    clusterEnd = Math.max(clusterEnd, end)
  }
  if (cluster.length) flush()
  return out
}
