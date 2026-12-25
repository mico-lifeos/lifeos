// What a connected calendar or Google Classroom shows, brought into one shape, and the rules for new, changed, gone and only not seen.
// Pure: no network, no saving. Whatever a source says is data: cut to length, never followed, and only Google's own https addresses become links.
import type { CalItem } from './calendar'
import { addDays, diffDays, formatDate, formatTime, isISODate, localDate, localMinutes, makeDate, parseClock, weekday, zoned } from './dates'
import { DEFAULTS } from './defaults'
import { stableId } from './ids'
import { dayOf, plain } from './syllabus'
import { dueDay, isOpen } from './tasks'
import type { ISODate, ISOTime, SourceItem, SourceName, SourceState, SourceStatus, Subject, Task } from './types'
import { cut } from './words'

export const SOURCE: Record<SourceName, string> = { google_calendar: 'Google Calendar', google_classroom: 'Google Classroom', classroom_list: 'Classroom list' }
/** Days ahead that are read and kept. One more than the briefing looks at, so nothing drops in at midnight. */
export const AHEAD = 15
/** Outside items leave LifeOS this many days after their date. */
export const KEEP = 60

/** One thing as its source shows it now. `made`: when it was put there, if the source says so. */
export type Seen = Omit<SourceItem, 'id' | 'user_id' | 'created_at' | 'updated_at' | 'seen_at' | 'baseline' | 'changed_at' | 'was' | 'gone_at' | 'hidden' | 'task_id' | 'event_id' | 'subject_id'> & { made?: ISOTime | null }
/** A calendar or a class of one account. */
export interface From { source: SourceName; account: string; id: string; name: string }

// ------------------------------------------------------------------ reading what Google sends

/* eslint-disable @typescript-eslint/no-explicit-any */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2066-\u2069\ufeff]+/g // also marks that turn the reading direction of what follows
const tidy = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim() : '')
const link = (u: unknown): string | null => { try { const x = new URL(String(u)); return x.protocol === 'https:' && /(^|\.)google\.com$/.test(x.hostname) && x.href.length <= 2000 ? x.href : null } catch { return null } }
const zoneOr = (zone: unknown, tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: String(zone) }); return typeof zone === 'string' ? zone : tz } catch { return tz } }
/** A moment. Without an offset it is a time of the zone that stands beside it. */
function instant(t: unknown, zone: string): ISOTime | null {
  const m = typeof t === 'string' ? t.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2}(?:\.\d+)?)?(?:(Z)|([+-]\d{2}):?(\d{2}))?$/i) : null
  if (!m || !isISODate(m[1])) return null
  const ms = Date.parse(m[4] || m[5] ? `${m[1]}T${m[2]}${m[3] ?? ':00'}${m[4] ? 'Z' : `${m[5]}:${m[6]}`}` : zoned(m[1], m[2], zone))
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

/** A calendar event. Null: not readable, or an invitation the owner declined. */
export function eventSeen(e: any, from: From, tz: string): Seen | null {
  if (typeof e?.id !== 'string' || !e.id || e.id.length > 1100 || (Array.isArray(e.attendees) && e.attendees.some((a: any) => a?.self && a.responseStatus === 'declined'))) return null
  const a = e.start?.date, b = e.end?.date, start_at = instant(e.start?.dateTime, zoneOr(e.start?.timeZone, tz)), end_at = instant(e.end?.dateTime, zoneOr(e.end?.timeZone, tz))
  const when = isISODate(a) && isISODate(b) ? { start_at: null, end_at: null, start_date: a, end_date: b > a ? addDays(b, -1) : a } // Google names the day after the last one
    : start_at && end_at && end_at >= start_at ? { start_at, end_at, start_date: null, end_date: null } : null
  return when && { source: from.source, account: from.account, container_id: from.id, container_name: tidy(from.name, 200) || null, external_id: e.id, kind: 'event', title: tidy(e.summary, 500) || '(no title)', ...when, due_at: null, due_date: null,
    free: e.transparency === 'transparent', status: e.status === 'cancelled' || e.status === 'tentative' ? e.status : 'confirmed', location: tidy(e.location, 500) || null, url: link(e.htmlLink),
    version: tidy(e.etag, 500) || null, source_updated_at: instant(e.updated, 'UTC'), made: instant(e.created, 'UTC') }
}

/** Coursework with the owner's own submission. Grades are neither asked for nor looked at. A deadline is in UTC; one without a time stays a day without a time. */
export function workSeen(w: any, submission: any, from: From): Seen | null {
  if (typeof w?.id !== 'string' || !w.id || w.id.length > 1100 || (w.state && w.state !== 'PUBLISHED')) return null
  const d = w.dueDate, day = d?.year && d.month && d.day ? makeDate(d.year, d.month, d.day) : null, t = w.dueTime
  const due_date = day && isISODate(day) ? day : null, due_at = due_date && t && typeof t === 'object' ? new Date(Date.UTC(d.year, d.month - 1, d.day, t.hours ?? 0, t.minutes ?? 0)).toISOString() : null // zeros are left out of the answer
  const state = submission?.state, status: SourceStatus = state === 'TURNED_IN' ? 'handed_in' : state === 'RETURNED' ? 'returned' : ['NEW', 'CREATED', 'RECLAIMED_BY_STUDENT'].includes(state) ? (submission.late === true ? 'missing' : 'assigned') : 'unknown'
  return { source: from.source, account: from.account, container_id: from.id, container_name: tidy(from.name, 200) || null, external_id: w.id, kind: 'work', title: tidy(w.title, 500) || '(no title)', start_at: null, end_at: null, start_date: null, end_date: null,
    due_at, due_date: due_at ? null : due_date, free: false, status, location: null, url: link(w.alternateLink), version: null, source_updated_at: instant(w.updateTime, 'UTC') }
}

// ------------------------------------------------------------------ a list copied from Classroom

/** One line of coursework the owner pasted, open to correction before it is kept. */
export interface Pasted { title: string; course: string; subject_id: string | null; day: ISODate | null; /** 'HH:mm' */ time: string | null; missing: boolean; url: string | null }
const HEADING = /^(?:to-?do|assigned|done|all classes|(?:google )?classroom|posted\b.*|no due date|this week|next week|last week|earlier|later|view all|assignment|quiz assignment|question|material|(?:not )?turned in|\d{1,3})$/i
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], WORD = /\b(today|tomorrow|yesterday|(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?)\b/i
const pad = (n: number) => String(n).padStart(2, '0')

/** A line that is nothing but a deadline. A date without a year is the one nearest to today. */
function dueOf(line: string, today: ISODate): { day: ISODate | null; time: string | null } | null {
  const text = line.replace(/^(?:due|deadline)\b[\s:]*/i, ''), date = dayOf(text, { start_date: addDays(today, -180), end_date: addDays(today, 185) }), word = text.match(WORD)
  if (!date?.date && !word) return null
  let rest = date?.date ? text.slice(0, date.at) + text.slice(date.end) : text
  if (word) rest = rest.replace(word[0], '')
  rest = rest.replace(/^[\s,·•@–—-]+|[\s,·•–—-]+$/g, '').replace(/^at\s+/i, '')
  const minute = rest ? parseClock(rest) : null
  if (rest && minute === null) return null
  const w = word?.[0].toLowerCase(), named = w === 'today' ? today : w === 'tomorrow' ? addDays(today, 1) : w === 'yesterday' ? addDays(today, -1) : w ? addDays(today, ((DAYS.indexOf(w.slice(0, 3)) - weekday(today) + 7) % 7) || 7) : null
  return { day: date?.date ?? named, time: minute === null ? null : `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}` }
}

/** Coursework from text copied out of Classroom's To-do page or typed by hand: title, class and deadline, on lines of their own or side by side. */
export function readList(text: string, today: ISODate, subjects: Pick<Subject, 'id' | 'name' | 'code' | 'archived'>[]): Pasted[] {
  const out: Pasted[] = [], due = (s: string) => dueOf(s, today)
  let cur: Pasted | null = null
  const start = (title: string, more: Partial<Pasted> = {}) => { cur = { title: tidy(title, 500), course: '', subject_id: null, day: null, time: null, missing: false, url: null, ...more }; out.push(cur) }
  /** A line that names a class and little else: one of the owner's subjects, or what stands before “Posted Dec 20”. */
  const classOf = (s: string): Pick<Pasted, 'course' | 'subject_id'> | null => {
    const course = tidy(s.replace(/\s*[·•|]?\s*\bposted\b.*$/i, ''), 200), key = plain(course)
    const own = subjects.filter(x => { const code = plain(x.code), name = plain(x.name); return !x.archived && ((key.length > 4 && name.startsWith(key)) || ([code, name].some(k => k.length > 2 && key.includes(k)) && key.replace(name, '').replace(code || ' ', '').length <= 8)) })
    return own.length === 1 ? { course, subject_id: own[0].id } : course && course.length < tidy(s, 500).length ? { course, subject_id: null } : null
  }
  const lines = text.split(/\r?\n/).slice(0, 2000).map(l => l.replace(CONTROL, m => (m.includes('\t') ? '\t' : ' ')).trim()).filter(l => l && !HEADING.test(l))
  const titlesOnly = !lines.some(l => due(l) || classOf(l))
  for (const line of lines) {
    const now = cur as Pasted | null, url = line.match(/https:\/\/\S+/)?.[0], cells = line.split(/\t+|\s+\|\s+|\s*;\s+|\s+[–—-]\s+/).map(s => s.trim()).filter(Boolean), said = line.match(/^(.+?)[\s,;:(–—-]+\bdue\b[\s:]*(.+?)\)?$/i)
    if (url === line) { if (now) now.url ??= link(url) }
    else if (/^missing$/i.test(line)) { if (now) now.missing = true }
    else if (said && due(said[2])) { start(said[1], due(said[2])!); cur = null }
    else if (cells.length > 1 && cells.some(due)) {
      const last = cells.find(due)!, course = cells.find(c => c !== last && classOf(c)), rest = cells.filter(c => c !== last && c !== course)
      start(rest[0] ?? course!, { ...due(last), ...(rest[0] && course ? classOf(course) : { course: tidy(rest[1], 200) }) })
      cur = null
    } else if (due(line)) { if (now && !now.day) Object.assign(now, due(line)) }
    else if (!titlesOnly && now && !now.course && (classOf(line) || !now.day)) Object.assign(now, classOf(line) ?? { course: tidy(line, 200) }) // the line under a title is its class
    else start(line)
  }
  return out.filter(p => p.title)
}

/** The checked lines as outside items. The class and the title name an item, so the same line pasted twice is one item. */
export const listSeen = (list: Pasted[], tz: string): Seen[] => list.map(p => ({ source: 'classroom_list', account: LIST, container_id: classKey(p), container_name: p.course || null, kind: 'work', title: p.title,
  external_id: (plain(p.title) || p.title.toLowerCase()) + (list.some(x => x !== p && classKey(x) === classKey(p) && alike(x.title, p.title) && x.day !== p.day) ? ` ${p.day}` : ''),
  start_at: null, end_at: null, start_date: null, end_date: null, due_at: p.day && p.time ? zoned(p.day, p.time, tz) : null, due_date: p.day && !p.time ? p.day : null, free: false, status: p.missing ? 'missing' : 'assigned', location: null, url: p.url, version: null, source_updated_at: null }))
export const LIST = 'Pasted'
export const classKey = (p: Pick<Pasted, 'course' | 'subject_id'>) => p.subject_id ?? (plain(p.course) || 'none')

// ------------------------------------------------------------------ comparing with what was known

export interface Reading {
  at: ISOTime; tz: string; source: SourceName; account: string
  /** Everything listed, from every page that arrived. */ seen: Seen[]
  /** Calendars or classes read to their last page. Only there does “not listed” mean “gone”. */ complete: string[]
  /** The days that were asked for; null: all of it. */ window: { from: ISODate; to: ISODate } | null
  /** When each calendar or class was last read to the end. One that is missing here is read for the first time: what stands in it is no news. */ before: Record<string, ISOTime>
}
const NEWS = ['title', 'start_at', 'end_at', 'start_date', 'end_date', 'due_at', 'due_date', 'location'] as const
const QUIET = ['container_name', 'free', 'status', 'url'] as const
const same = (k: string, a: unknown, b: unknown) => (a ?? null) === (b ?? null) || (k.endsWith('_at') && !!a && !!b && Date.parse(a as string) === Date.parse(b as string))
export const isDone = (s: SourceStatus) => s === 'handed_in' || s === 'returned'
/** First and last local day of an item; null when it has no date. */
export function daysOf(i: Pick<SourceItem, 'start_at' | 'end_at' | 'start_date' | 'end_date' | 'due_at' | 'due_date'>, tz: string): [ISODate, ISODate] | null {
  if (i.start_at) return [localDate(i.start_at, tz), localDate(new Date(Math.max(Date.parse(i.start_at), Date.parse(i.end_at!) - 1)), tz)]
  const day = i.start_date ?? i.due_date ?? (i.due_at ? localDate(i.due_at, tz) : null)
  return day ? [day, i.end_date ?? day] : null
}

/** What to add and what to change so that the kept items say what the source says. Links, `hidden` and the owner's own tasks are never touched. */
export function reconcile(rows: SourceItem[], r: Reading): { add: (Partial<SourceItem> & { id: string })[]; change: { id: string; patch: Partial<SourceItem> }[] } {
  const key = (x: { container_id: string; external_id: string }) => `${x.container_id}\n${x.external_id}`, listed = new Map<string, Seen>()
  for (const s of r.seen) { const old = listed.get(key(s)); if (s.source === r.source && s.account === r.account && !(old && (s.source_updated_at ?? '') < (old.source_updated_at ?? ''))) listed.set(key(s), s) } // pages can overlap
  const mine = rows.filter(x => x.source === r.source && x.account === r.account), known = new Map(mine.map(x => [key(x), x])), today = localDate(r.at, r.tz)
  const add: (Partial<SourceItem> & { id: string })[] = [], change: { id: string; patch: Partial<SourceItem> }[] = []
  /** A newer reading has already spoken about this one. */
  const later = (x: SourceItem) => Math.max(Date.parse(x.seen_at), Date.parse(x.gone_at ?? x.seen_at)) > Date.parse(r.at)
  for (const [k, { made, ...s }] of listed) {
    const row = known.get(k), days = daysOf(s, r.tz)
    if (row && later(row)) continue
    if (!row) {
      if (s.status === 'cancelled' || (isDone(s.status) && !(days && days[1] >= today)) || (days && days[1] < addDays(today, -KEEP))) continue // finished school work of the past is nobody's news, and what LifeOS has let go does not come back
      const last = r.before[s.container_id], cameIntoView = r.window && !made && last && days && days[0] > addDays(localDate(last, r.tz), diffDays(r.window.from, r.window.to))
      const baseline = !last || (r.window && made ? Date.parse(made) <= Date.parse(last) : !!cameIntoView)
      add.push({ ...s, id: stableId('source', s.source, s.account, s.container_id, s.external_id), seen_at: r.at, baseline, changed_at: baseline ? null : r.at }) // `changed_at` without `was`: new since then
      continue
    }
    const news = NEWS.filter(f => !same(f, row[f], s[f])), quiet = QUIET.filter(f => !same(f, row[f], s[f])), off = (s.status === 'cancelled') !== (row.status === 'cancelled')
    if (!news.length && !quiet.length && !row.gone_at) continue
    const told = [...news, ...(off ? ['status' as const] : []), ...(row.gone_at ? ['gone_at' as const] : [])]
    change.push({ id: row.id, patch: { ...Object.fromEntries([...news, ...quiet].map(f => [f, s[f]])), version: s.version, source_updated_at: s.source_updated_at, seen_at: r.at,
      ...(told.length && { changed_at: r.at, was: Object.fromEntries(told.map(f => [f, row[f]])) }), ...(row.gone_at && { gone_at: null }) } })
  }
  for (const x of mine) {
    const days = daysOf(x, r.tz)
    if (!x.gone_at && !later(x) && r.complete.includes(x.container_id) && !listed.has(key(x)) && (!r.window || (days && days[1] >= r.window.from && days[0] <= r.window.to))) change.push({ id: x.id, patch: { gone_at: r.at } })
  }
  return { add, change }
}

/** The kept items with a reading laid over them, before or without saving it. */
export function applied(rows: SourceItem[], r: Reading): SourceItem[] {
  const { add, change } = reconcile(rows, r), by = new Map(change.map(c => [c.id, c.patch]))
  return !add.length && !change.length ? rows : [...rows.map(x => (by.has(x.id) ? { ...x, ...by.get(x.id) } : x)), ...add.map(a => ({ ...DEFAULTS.source_items, created_at: r.at, updated_at: r.at, ...a }) as SourceItem)]
}

/** The row that says how a source is doing. */
export const stateId = (source: SourceName, account: string) => stableId('source', source, account)
export type Problem = 'failed' | 'signed_out' | 'refused'
/** What to note about the source after a reading. The time of the last complete reading moves only when everything was read. `error` is a sentence of LifeOS, never the source's own answer. */
export function outcome(s: Pick<SourceState, 'containers' | 'cursors' | 'baseline_at'>, r: { at: ISOTime; complete: string[]; problem?: Problem; error?: string }): Partial<SourceState> {
  const on = s.containers.filter(c => c.on), left = on.filter(c => !r.complete.includes(c.id)), all = !left.length && !r.problem
  if (!on.length) return { tried_at: r.at, status: 'never', error: null, cursors: {} }
  const cursors = Object.fromEntries(on.flatMap(c => { const at = r.complete.includes(c.id) ? r.at : s.cursors[c.id]; return at ? [[c.id, at]] : [] }))
  return { tried_at: r.at, cursors, status: all ? 'ok' : left.length < on.length ? 'partial' : r.problem ?? 'failed', ...(all && { ok_at: r.at, baseline_at: s.baseline_at ?? r.at }),
    error: all ? null : (r.error ?? `${left.map(c => c.name).join(', ')} could not be read.`).slice(0, 300) }
}

/** Items whose date is long past, or that went or were handed in long ago: LifeOS does not keep them. */
export const expired = (rows: SourceItem[], today: ISODate, tz: string) => rows.filter(x => { const last = daysOf(x, tz)?.[1] ?? ((x.gone_at || isDone(x.status)) && localDate(x.gone_at ?? x.updated_at, tz)); return !!last && last < addDays(today, -KEEP) }).map(x => x.id)

// ------------------------------------------------------------------ showing it

/** “at 7:00 AM”, “yesterday at 7:00 AM”, “on Dec 20 at 7:00 AM”. */
export function moment(iso: ISOTime, now: Date, tz: string) {
  const d = localDate(iso, tz), today = localDate(now, tz), at = `at ${formatTime(iso, tz)}`
  return d === today ? at : diffDays(d, today) === 1 ? `yesterday ${at}` : `on ${formatDate(d)} ${at}`
}
export interface Health { id: string; source: SourceName; name: string; /** Read to the end within the last twelve hours: only then may LifeOS say “nothing”. */ sure: boolean; text: string; act: 'sign in' | 'try again' | null; at: ISOTime | null }
export function health(s: SourceState, now: Date, tz: string, several = false): Health {
  const name = several ? `${SOURCE[s.source]} (${s.account})` : SOURCE[s.source], last = s.ok_at ? `last read ${moment(s.ok_at, now, tz)}` : 'not read yet'
  const say = (text: string, sure = false, act: Health['act'] = null): Health => ({ id: s.id, source: s.source, name, sure, text, act, at: s.ok_at })
  if (!s.enabled) return say(`${name} is paused, ${last}.`)
  if (s.source === 'classroom_list') return s.ok_at ? say(`Classroom list pasted ${moment(s.ok_at, now, tz)}. It does not update itself.`) : say('No Classroom list pasted yet.')
  if (s.status === 'signed_out') return say(`${name} needs you to sign in again, ${last}.`, false, 'sign in')
  if (s.status === 'refused') return say(`${name} did not allow LifeOS to read it, ${last}.`, false, 'sign in')
  if (s.status === 'partial') return say(`${name} was read only in part ${moment(s.tried_at!, now, tz)}${s.error ? `: ${s.error.replace(/\.$/, '')}` : ''}.`, false, 'try again')
  if (s.status === 'failed') return say(`${name} did not answer ${moment(s.tried_at!, now, tz)}, ${last}.`, false, 'try again')
  if (s.status === 'never' || !s.ok_at) return say(`${name} has not been read yet.`, false, 'try again')
  const old = +now - Date.parse(s.ok_at) > 12 * 3_600_000
  return say(old ? `${name}: ${last}.` : `${name} checked ${moment(s.ok_at, now, tz)}.`, !old, old ? 'try again' : null)
}

/** The sources that are switched on, with their age. `blind`: the ones that are not up to date, by name. */
export function freshness(states: SourceState[], now: Date, tz: string) {
  const live = states.some(s => s.source === 'google_classroom' && s.enabled && s.ok_at), used = states.filter(s => s.containers.some(c => c.on) && !(live && s.source === 'classroom_list'))
  const sources = used.map(s => health(s, now, tz, used.filter(x => x.source === s.source).length > 1))
  return { used, sources, sure: sources.every(h => h.sure), blind: [...new Set(used.flatMap((s, i) => (s.enabled && s.source !== 'classroom_list' && !sources[i].sure ? [SOURCE[s.source]] : [])))] }
}

export interface Shown extends SourceItem { subject: string | null }
/** What may be shown: from a source that is on, not hidden, and only once, also when two accounts share a calendar. A live Classroom replaces a pasted list. */
export function visible(items: SourceItem[], states: SourceState[]): Shown[] {
  const on = new Map(states.filter(s => s.enabled).flatMap(s => s.containers.filter(c => c.on).map(c => [`${s.source}\n${s.account}\n${c.id}`, c]))), live = states.some(s => s.source === 'google_classroom' && s.enabled && s.ok_at), seen = new Set<string>()
  return items.flatMap(i => {
    const c = on.get(`${i.source}\n${i.account}\n${i.container_id}`), once = `${i.container_id}\n${i.external_id}`
    if (!c || i.hidden || (live && i.source === 'classroom_list') || seen.has(once)) return []
    seen.add(once)
    return [{ ...i, subject: i.subject_id ?? c.subject_id }]
  })
}
export const present = (i: Pick<SourceItem, 'gone_at' | 'status'>) => !i.gone_at && i.status !== 'cancelled'

/** An outside item as the calendar draws it. Null: coursework without a deadline. */
export function calItem(i: Seen & { id?: string; subject?: string | null }, tz: string): CalItem | null {
  const days = daysOf(i, tz)
  if (!days) return null
  const base = { title: i.title, source: 'external' as const, sourceId: i.external_id, recurring: false, subjectId: i.subject ?? null, categoryId: null, free: i.free, url: i.url ?? undefined, place: i.location ?? undefined, from: SOURCE[i.source], date: days[0], endDate: days[1] }
  if (i.kind === 'work') return { ...base, key: `w:${i.id ?? i.external_id}`, kind: 'deadline', allDay: !i.due_at, start: i.due_at ?? undefined, startMin: i.due_at ? localMinutes(i.due_at, tz) : undefined, done: isDone(i.status) }
  const startMin = i.start_at ? localMinutes(i.start_at, tz) : undefined
  return { ...base, key: `x:${i.external_id}`, kind: 'event', allDay: !i.start_at, ...(i.start_at && { start: i.start_at, end: i.end_at!, startMin, endMin: startMin! + (Date.parse(i.end_at!) - Date.parse(i.start_at)) / 60_000 }) }
}

// ------------------------------------------------------------------ duplicates and links

export const alike = (a: string, b: string) => { const x = plain(a), y = plain(b); return x || y ? x === y : a.trim().toLowerCase() === b.trim().toLowerCase() }
/** The outside events that are not already on the page: the same words at the same time are one event, and Classroom's own calendar entry for a piece of coursework is that coursework. */
export function withoutDoubles(outer: CalItem[], own: CalItem[]): CalItem[] {
  const works = outer.concat(own).filter(i => i.kind === 'deadline')
  return outer.filter(o => o.kind === 'deadline' || (!own.some(i => i.source === 'event' && i.date === o.date && i.allDay === o.allDay && i.startMin === o.startMin && i.endMin === o.endMin && alike(i.title, o.title))
    && !works.some(w => w.date === o.date && alike(w.title, o.title.replace(/^(?:assignment|quiz assignment|question|due)\s*:\s*/i, '')) && (o.allDay || w.startMin === undefined || (o.startMin! <= w.startMin && o.endMin! >= w.startMin)))))
}

/** The one open task that is probably this coursework: the same words, and no other class. A suggestion for the owner, never a link by itself. */
export function likely(i: Shown, tasks: Task[], tz: string): Task | null {
  const title = plain(i.title), day = daysOf(i, tz)?.[0]
  if (title.length < 4) return null
  const hits = tasks.filter(t => { const own = plain(t.title), due = dueDay(t, tz); return isOpen(t) && !t.parent_id && !(t.subject_id && i.subject && t.subject_id !== i.subject) && (own === title || (own.length > 7 && (own.includes(title) || title.includes(own)) && !!due && !!day && Math.abs(diffDays(due, day)) <= 3)) })
  return hits.length === 1 ? hits[0] : null
}
/** The task that stands for a piece of coursework: linked by the owner (then also a finished one), or the only open one that fits. A task stands for one piece. */
export function standIns(works: Shown[], tasks: Task[], tz: string): Map<string, Task> {
  const out = new Map<string, Task>(), taken = new Set<string>(), put = (w: Shown, t: Task | null | undefined) => { if (t && !out.has(w.id) && !taken.has(t.id)) { out.set(w.id, t); taken.add(t.id) } }
  const sorted = [...works].sort((a, b) => (daysOf(a, tz)?.[0] ?? '9').localeCompare(daysOf(b, tz)?.[0] ?? '9') || a.id.localeCompare(b.id))
  for (const w of sorted) if (w.task_id) put(w, tasks.find(t => t.id === w.task_id))
  for (const w of sorted) if (!out.has(w.id)) put(w, likely(w, tasks.filter(t => !taken.has(t.id)), tz))
  return out
}
/** The outside items for the calendar: events, and the coursework that no task stands for and that is not handed in. */
export function outside(items: SourceItem[], states: SourceState[], tasks: Task[], tz: string): CalItem[] {
  const shown = visible(items, states).filter(present), works = shown.filter(i => i.kind === 'work' && !isDone(i.status)), by = standIns(works, tasks, tz)
  return shown.filter(i => i.kind === 'event').concat(works.filter(w => { const t = by.get(w.id); return !t || (!isOpen(t) && w.source !== 'classroom_list') })).flatMap(i => calItem(i, tz) ?? [])
}
/** Where a linked task and its source name different deadlines. The task stays as it is until the owner takes the new one over. */
export function drift(i: SourceItem, t: Task, tz: string): { due_at: ISOTime | null; due_date: ISODate | null; says: string } | null {
  const day = daysOf(i, tz)?.[0], at = i.due_at ? formatTime(i.due_at, tz) : ''
  if (!day || (day === dueDay(t, tz) && (!i.due_at || (!!t.due_at && Date.parse(t.due_at) === Date.parse(i.due_at))))) return null
  return { due_at: i.due_at, due_date: i.due_date, says: `${formatDate(day, { weekday: 'short', month: 'short', day: 'numeric' })}${at ? `, ${at}` : ''}` }
}
/** The status in words. What the source does not say is not guessed. */
export const STATUS: Record<SourceStatus, string> = { confirmed: '', tentative: 'tentative', cancelled: 'cancelled', assigned: 'not handed in', missing: 'marked missing', handed_in: 'handed in', returned: 'returned by the teacher', unknown: 'status unknown' }
/** “Mon, Dec 28, 1:00 PM”; without a moment only the day. */
export const dated = (d: ISODate, at: ISOTime | null, tz: string) => `${formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })}${at ? `, ${formatTime(at, tz)}` : ''}`
/** What the source changed last, in words: “new”, “cancelled”, “was Mon, Dec 28, 1:00 PM”. Empty when it says the same as at the first reading. */
export function changeSaid(i: SourceItem, tz: string): string {
  const work = i.kind === 'work', was = i.was
  if (i.gone_at) return work ? `no longer listed in ${SOURCE[i.source]}` : 'no longer at this time'
  if (i.status === 'cancelled') return 'cancelled'
  if (!was) return i.changed_at ? (work ? 'new' : 'added') : ''
  const before = { ...i, ...(work && { due_at: null, due_date: null }), ...was } as SourceItem, old = daysOf(before, tz)
  if (work) return !('due_at' in was || 'due_date' in was) ? '' : old ? `was due ${dated(old[0], before.due_at, tz)}` : 'had no deadline before'
  if ('gone_at' in was || was.status === 'cancelled') return 'back on'
  if ('start_at' in was || 'start_date' in was) return `was ${dated(old![0], before.start_at, tz)}`
  if ('end_at' in was && before.end_at) return `ended at ${formatTime(before.end_at, tz)} before`
  if ('end_date' in was && before.end_date) return `ended on ${formatDate(before.end_date)} before`
  if ('location' in was) return i.location ? `now at ${cut(i.location, 80)}` : 'no place given any more'
  return 'title' in was ? `was called “${cut(String(was.title), 60)}”` : ''
}
