// Deterministic recurrence: daily / weekly (weekday set) / monthly / yearly, with an interval and an
// optional inclusive end date. Month-end anchors clamp (Jan 31 -> Feb 28/29 -> Mar 31), Feb 29 -> Feb 28.
import { addDays, daysInMonth, diffDays, localDate, localTime, parts, today as todayIn, weekday, zoned } from './dates'
import { stableId } from './ids'
import type { ISODate, Recurrence, Task } from './types'

const MAX_SCAN_DAYS = 366 * 5

export function matches(rule: Recurrence, anchor: ISODate, d: ISODate): boolean {
  if (d < anchor || (rule.until && d > rule.until)) return false
  const interval = Math.max(1, Math.floor(rule.interval || 1))
  const a = parts(anchor), x = parts(d)
  switch (rule.freq) {
    case 'daily':
      return diffDays(anchor, d) % interval === 0
    case 'weekly': {
      const days = rule.byWeekday?.length ? rule.byWeekday : [weekday(anchor)]
      if (!days.includes(weekday(d))) return false
      const weeks = Math.floor(diffDays(addDays(anchor, -weekday(anchor)), addDays(d, -weekday(d))) / 7)
      return weeks % interval === 0
    }
    case 'monthly': {
      const months = (x.y - a.y) * 12 + (x.m - a.m)
      return months % interval === 0 && x.day === Math.min(a.day, daysInMonth(x.y, x.m))
    }
    case 'yearly': {
      const years = x.y - a.y
      return years % interval === 0 && x.m === a.m && x.day === Math.min(a.day, daysInMonth(x.y, x.m))
    }
  }
}

/** First occurrence strictly after `after`, or null when the series has ended. */
export function nextAfter(rule: Recurrence, anchor: ISODate, after: ISODate): ISODate | null {
  let d = addDays(after < anchor ? addDays(anchor, -1) : after, 1)
  for (let i = 0; i < MAX_SCAN_DAYS; i++, d = addDays(d, 1)) {
    if (rule.until && d > rule.until) return null
    if (matches(rule, anchor, d)) return d
  }
  return null
}

/** All occurrence dates in [from, to] inclusive. */
export function between(rule: Recurrence, anchor: ISODate, from: ISODate, to: ISODate, exdates: ISODate[] = []): ISODate[] {
  const out: ISODate[] = []
  const skip = new Set(exdates)
  for (let d = from < anchor ? anchor : from; d <= to; d = addDays(d, 1)) {
    if (rule.until && d > rule.until) break
    if (!skip.has(d) && matches(rule, anchor, d)) out.push(d)
  }
  return out
}

/** The date a task's recurrence is measured from. */
export function taskBaseDate(t: Pick<Task, 'due_date' | 'due_at' | 'scheduled_start'>, tz: string): ISODate | null {
  if (t.due_date) return t.due_date
  if (t.due_at) return localDate(t.due_at, tz)
  if (t.scheduled_start) return localDate(t.scheduled_start, tz)
  return null
}

export interface NextOccurrence { id: string; due_date?: ISODate; due_at?: string; scheduled_start?: string; scheduled_end?: string }

/**
 * Fields for the occurrence that follows a completed recurring task.
 * Rule: the first occurrence after the current one; if that is already in the past (task completed late),
 * skip forward to the first occurrence on or after today, so completing late never creates an overdue copy.
 * Local times of day and block lengths are preserved. The id is derived from the series and date, so completing the
 * same task on two devices at once creates one next occurrence, not two.
 */
export function nextTaskOccurrence(
  t: Pick<Task, 'recurrence' | 'due_date' | 'due_at' | 'scheduled_start' | 'scheduled_end'> & { id?: string; series_id?: string | null },
  tz: string,
  now: Date = new Date(),
): NextOccurrence | null {
  const rule = t.recurrence
  if (!rule) return null
  const todayDate = todayIn(tz, now)
  const base = taskBaseDate(t, tz) ?? todayDate
  const anchor = rule.anchor ?? base
  let next = nextAfter(rule, anchor, base)
  if (next && next < todayDate) next = nextAfter(rule, anchor, addDays(todayDate, -1))
  if (!next) return null
  const shift = diffDays(base, next)
  const series = t.series_id ?? t.id
  const out: NextOccurrence = { id: series ? stableId('occurrence', series, next) : crypto.randomUUID() }
  if (t.due_date) out.due_date = next
  if (t.due_at) out.due_at = zoned(next, localTime(t.due_at, tz), tz)
  if (t.scheduled_start && t.scheduled_end) {
    const startDay = addDays(localDate(t.scheduled_start, tz), shift)
    const len = new Date(t.scheduled_end).getTime() - new Date(t.scheduled_start).getTime()
    out.scheduled_start = zoned(startDay, localTime(t.scheduled_start, tz), tz)
    out.scheduled_end = new Date(new Date(out.scheduled_start).getTime() + len).toISOString()
  }
  if (!t.due_date && !t.due_at && !t.scheduled_start) out.due_date = next
  return out
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function describe(rule: Recurrence): string {
  const n = rule.interval > 1 ? rule.interval : 0
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[rule.freq]
  let s = n ? `Every ${n} ${unit}s` : `Every ${unit}`
  if (rule.freq === 'daily' && !n) s = 'Daily'
  if (rule.freq === 'weekly' && rule.byWeekday?.length) s += ` on ${[...rule.byWeekday].sort().map(d => DAY_NAMES[d]).join(', ')}`
  if (rule.until) s += ` until ${rule.until}`
  return s
}

/** RFC 5545 RRULE for ICS export. Timed series pass UNTIL as a UTC stamp (RFC 5545 requires DATE-TIME there). */
export function toRRule(rule: Recurrence, untilStamp?: string): string {
  const by = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
  let s = `FREQ=${rule.freq.toUpperCase()};INTERVAL=${Math.max(1, rule.interval)}`
  if (rule.freq === 'weekly' && rule.byWeekday?.length) s += `;BYDAY=${rule.byWeekday.map(d => by[d]).join(',')}`
  if (rule.until) s += `;UNTIL=${untilStamp ?? rule.until.replaceAll('-', '')}`
  return s
}
