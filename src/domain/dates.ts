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
/** Instant for minutes after a day's midnight; 1440 is the midnight that ends the day. */
export const zonedAt = (d: ISODate, m: number, tz: string): ISOTime => zoned(addDays(d, Math.floor(m / 1440)), hhmm(m), tz)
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
// Times are always shown on a 12-hour clock with AM or PM, also at both ends of a range, and never depend on the device's own format.
const half = (m: number) => (Math.floor(m / 60) % 24 < 12 ? 'AM' : 'PM')
const day24 = (m: number) => ((Math.round(m) % 1440) + 1440) % 1440
/** Minutes after midnight as “8:00 AM”. A value past midnight counts on: 1500 is “1:00 AM”. */
export const clock = (m: number) => { const t = day24(m); return `${Math.floor(t / 60) % 12 || 12}:${pad(t % 60)} ${half(t)}` }
/** A mark on a time line: “8 AM”, “12 PM”; with minutes only when there are any. */
export const clockMark = (m: number) => { const t = day24(m); return t % 60 ? clock(t) : `${Math.floor(t / 60) % 12 || 12} ${half(t)}` }
export const clockRange = (a: number, b: number) => `${clock(a)} to ${clock(b)}`
export const hhmm = (m: number) => { const t = day24(m); return `${pad(Math.floor(t / 60))}:${pad(t % 60)}` }
export const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
export const formatTime = (iso: ISOTime, tz: string) => clock(localMinutes(iso, tz))
export const formatDateTime = (iso: ISOTime, tz: string) => `${formatDate(localDate(iso, tz))}, ${formatTime(iso, tz)}`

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

/** The year is named only where the day is far enough away to be taken for another year's. */
export const yearIf = (d: ISODate, ref: ISODate): Intl.DateTimeFormatOptions => (Math.abs(diffDays(ref, d)) > 180 ? { year: 'numeric' } : {})
/** “December 28 to January 3”, “March 6 to 12, 2028”. A month and its day never part at the end of a line. */
export function daysText(from: ISODate, to: ISODate, ref: ISODate) {
  const name = (d: ISODate) => formatDate(d, { month: 'long', day: 'numeric' }).replace(' ', '\u00a0')
  return `${name(from)} to ${from.slice(0, 7) === to.slice(0, 7) ? Number(to.slice(8)) : name(to)}${yearIf(from, ref).year ? `, ${to.slice(0, 4)}` : ''}`
}

/** For the middle of a sentence: “today”, “yesterday”, but still “Friday”. */
export const dayIn = (d: ISODate, ref: ISODate) => relativeDay(d, ref).replace(/^(Today|Tomorrow|Yesterday)/, m => m.toLowerCase())
/** “Fri 25”. */
export const dayLabel = (d: ISODate) => `${formatDate(d, { weekday: 'short' })} ${Number(d.slice(8))}`
/** Keeps “6 h 30 min” and “9:30 AM” on one line in a headline. */
export const glue = (s: string) => s.replace(/(\d|h) (?=h\b|min\b|\d+ min\b|[AP]M\b)/g, '$1\u00a0')
export const minutesLabel = (m: number) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`)
/** A length inside a sentence: “32 minutes”, “2 hours”, “2 h 45 min”. */
export const long = (m: number) => (m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : m % 60 ? minutesLabel(m) : `${m / 60} hour${m === 60 ? '' : 's'}`)
/** Minutes from “9:30 am”, “930”, “9a”, “14:00” or “noon”; null when it is not a time. A bare 1 to 6 means the afternoon: the field shows AM or PM at once, so it can be corrected. */
export function parseClock(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/[.\s]+/g, '')
  if (t === 'noon' || t === '12nn') return 720
  if (t === 'midnight') return 0
  const m = /^(\d{1,2})(?::?(\d{2}))?([ap])?m?$/.exec(t)
  if (!m) return null
  const h = Number(m[1]), min = Number(m[2] ?? 0)
  if (min > 59 || h > 23 || (m[3] && (h < 1 || h > 12))) return null
  if (m[3]) return ((h % 12) + (m[3] === 'p' ? 12 : 0)) * 60 + min
  return (h >= 1 && h <= 6 && !m[1].startsWith('0') ? h + 12 : h) * 60 + min
}
