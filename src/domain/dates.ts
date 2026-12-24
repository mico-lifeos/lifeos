// Date helpers. Date-only values ('YYYY-MM-DD') are calendar days and never pass through a time zone;
// timestamps are converted to/from the user's zone (default Asia/Manila) with @date-fns/tz.
import { TZDate } from '@date-fns/tz'
import type { ISODate, ISOTime } from './types'

export const DEFAULT_TZ = 'Asia/Manila'
const DAY = 86_400_000

const pad = (n: number) => String(n).padStart(2, '0')
const toUTC = (d: ISODate) => { const [y, m, day] = d.split('-').map(Number); return Date.UTC(y, m - 1, day) }
const fromUTC = (ms: number): ISODate => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` }

export const isISODate = (s: unknown): s is ISODate => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUTC(toUTC(s)) === s

export const addDays = (d: ISODate, n: number) => fromUTC(toUTC(d) + n * DAY)
export const diffDays = (from: ISODate, to: ISODate) => Math.round((toUTC(to) - toUTC(from)) / DAY)
/** 0 = Sunday … 6 = Saturday */
export const weekday = (d: ISODate) => new Date(toUTC(d)).getUTCDay()
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate() // m is 1-based
export const parts = (d: ISODate) => { const [y, m, day] = d.split('-').map(Number); return { y, m, day } }
export const makeDate = (y: number, m: number, day: number): ISODate => `${y}-${pad(m)}-${pad(day)}`
export const startOfWeek = (d: ISODate, weekStart: number) => addDays(d, -((weekday(d) - weekStart + 7) % 7))
export const startOfMonth = (d: ISODate) => d.slice(0, 8) + '01'
export const addMonths = (d: ISODate, n: number) => {
  const { y, m, day } = parts(d)
  const total = y * 12 + (m - 1) + n
  const ny = Math.floor(total / 12), nm = (total % 12) + 1
  return makeDate(ny, nm, Math.min(day, daysInMonth(ny, nm)))
}

/** Calendar date of an instant in a zone. */
export function localDate(iso: ISOTime | Date, tz: string): ISODate {
  const z = new TZDate(new Date(iso).getTime(), tz)
  return makeDate(z.getFullYear(), z.getMonth() + 1, z.getDate())
}
/** 'HH:mm' of an instant in a zone. */
export function localTime(iso: ISOTime | Date, tz: string): string {
  const z = new TZDate(new Date(iso).getTime(), tz)
  return `${pad(z.getHours())}:${pad(z.getMinutes())}`
}
/** Minutes since local midnight. */
export function localMinutes(iso: ISOTime | Date, tz: string) {
  const z = new TZDate(new Date(iso).getTime(), tz)
  return z.getHours() * 60 + z.getMinutes()
}
/** Instant for a local date + 'HH:mm' in a zone. */
export function zoned(date: ISODate, time: string, tz: string): ISOTime {
  const { y, m, day } = parts(date)
  const [h, mi] = time.split(':').map(Number)
  return new Date(new TZDate(y, m - 1, day, h, mi, tz).getTime()).toISOString()
}
export const today = (tz: string, now: Date = new Date()) => localDate(now, tz)

// ---------------------------------------------------------------- formatting
const fmtCache = new Map<string, Intl.DateTimeFormat>()
const fmt = (opts: Intl.DateTimeFormatOptions) => {
  const key = JSON.stringify(opts)
  let f = fmtCache.get(key)
  if (!f) fmtCache.set(key, (f = new Intl.DateTimeFormat('en-PH', opts)))
  return f
}
/** Format a date-only value (no zone conversion). */
export const formatDate = (d: ISODate, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) =>
  fmt({ ...opts, timeZone: 'UTC' }).format(new Date(toUTC(d)))
export const formatTime = (iso: ISOTime, tz: string) => fmt({ hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(iso))
export const formatDateTime = (iso: ISOTime, tz: string) =>
  fmt({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: tz }).format(new Date(iso))

/** "Today", "Tomorrow", "Yesterday", weekday within a week, else "Mon, Dec 15". */
export function relativeDay(d: ISODate, todayDate: ISODate) {
  const n = diffDays(todayDate, d)
  if (n === 0) return 'Today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  if (n > 1 && n < 7) return formatDate(d, { weekday: 'long' })
  const sameYear = d.slice(0, 4) === todayDate.slice(0, 4)
  return formatDate(d, sameYear ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}

/** For the middle of a sentence: “today”, “yesterday”, but still “Friday”. */
export const dayIn = (d: ISODate, ref: ISODate) => relativeDay(d, ref).replace(/^(Today|Tomorrow|Yesterday)/, m => m.toLowerCase())
/** “Fri 25”. */
export const dayLabel = (d: ISODate) => `${formatDate(d, { weekday: 'short' })} ${Number(d.slice(8))}`
/** Keeps “6 h 30 min” on one line in a headline. */
export const glue = (s: string) => s.replace(/(\d|h) (?=h\b|min\b|\d+ min\b)/g, '$1\u00a0')
export const minutesLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`)
