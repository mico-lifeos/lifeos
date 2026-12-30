// Natural-language quick add. Deterministic: the same text on the same day always gives the same result, with no AI.
// Recognised fragments are returned as spans so the UI can show what was understood before anything is saved.
// Whatever is not recognised stays in the title: text is never dropped. "Quoted text" is taken literally.
// When a fragment has a second common meaning (3m is a length, 1/2 a part, Tom a person, p1 a page), it stays text.
import { addDays, addMonths, daysInMonth, isISODate, localDate, localMinutes, makeDate, parts, weekday, zoned, glue } from './dates'
import type { CalendarEvent, Category, InboxItem, ISODate, Note, Priority, Project, Recurrence, RequirementType, Subject, Task } from './types'

export type CaptureKind = 'task' | 'requirement' | 'event' | 'inbox' | 'note'
export type CaptureField = 'date' | 'time' | 'estimate' | 'priority' | 'repeat' | 'subject' | 'project' | 'category' | 'kind'
export interface CaptureSpan { from: number; to: number; field: CaptureField; label: string }
export interface CaptureContext {
  tz: string
  now: Date
  subjects: Pick<Subject, 'id' | 'code' | 'name' | 'archived'>[]
  projects: Pick<Project, 'id' | 'name' | 'status'>[]
  categories: Pick<Category, 'id' | 'name'>[]
}
export interface Capture {
  kind: CaptureKind
  title: string
  date: ISODate | null
  time: string | null      // 'HH:mm'
  endTime: string | null
  /** True when the text says "by" or "due": the time is a deadline, not a start. */
  deadline: boolean
  estimate: number | null  // minutes
  priority: Priority | null
  recurrence: Recurrence | null
  subject_id: string | null
  project_id: string | null
  category_id: string | null
  requirement_type: RequirementType | null
  spans: CaptureSpan[]
  notes: string[]          // assumptions worth showing, e.g. a past date moved to next year
}

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const TO = '\\s*(?:-|–|to|thru|through)\\s*'
const DAY = '(sun(?:day)?|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs?|rsday)?|fri(?:day)?|sat(?:urday)?)'
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const dayIndex = (s: string) => DAYS.findIndex(d => d.startsWith(s.slice(0, 3).toLowerCase()))
const monthIndex = (s: string) => MONTHS.findIndex(m => m.startsWith(s.slice(0, 3).toLowerCase())) + 1
const pad = (n: number) => String(n).padStart(2, '0')
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

const REQUIREMENT: [RegExp, RequirementType][] = [
  [/\b(?:midterms?|finals?|prelims?|exams?|examination)\b/i, 'exam'], [/\b(?:quiz(?:zes)?|long test|seatwork)\b/i, 'quiz'],
  [/\b(?:lab(?:oratory)? (?:report|activity)|experiment)\b/i, 'lab'], [/\b(?:assignment|homework|problem set|pset|plates?|worksheet)\b/i, 'assignment'],
  [/\b(?:recitation|reporting)\b/i, 'recitation'], [/\b(?:term paper|report)\b/i, 'report'],
]

/** 'HH:mm' from hour, minute and am/pm; null when it is not a time of day. */
function clock(h: string, m: string | undefined, ap: string | undefined): string | null {
  let hour = Number(h)
  const min = Number(m ?? 0)
  if (min > 59) return null
  if (ap) {
    if (hour < 1 || hour > 12) return null
    hour = (hour % 12) + (ap.toLowerCase().startsWith('p') ? 12 : 0)
  } else if (hour > 23) return null
  return `${pad(hour)}:${pad(min)}`
}
/** “2:00” without AM or PM is the afternoon: nobody writes an appointment at night that way. “02:00” and “14:00” are read as written. */
const waking = (h: string, m: string | undefined) => clock(h, m, /^[1-5]$/.test(h) ? 'pm' : undefined)
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3))
export const formatClock = (t: string) => { const h = Number(t.slice(0, 2)); return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'AM' : 'PM'}` }

/** `literal`: fragments the user asked to keep as plain text (removed chips). */
export function parseCapture(input: string, ctx: CaptureContext, literal: string[] = []): Capture {
  const today = localDate(ctx.now, ctx.tz)
  const out: Capture = { kind: 'inbox', title: '', date: null, time: null, endTime: null, deadline: false, estimate: null, priority: null, recurrence: null,
    subject_id: null, project_id: null, category_id: null, requirement_type: null, spans: [], notes: [] }
  // Same length as the input at every step, so span positions stay valid. Recognised or quoted text is masked out.
  let rest = input.replace(/"[^"]*"/g, m => '\u0001'.repeat(m.length))
  for (const l of literal) rest = rest.replace(l, () => '\u0001'.repeat(l.length))
  const take = (re: RegExp, field: CaptureField, use: (m: RegExpMatchArray) => string | null) => {
    const m = rest.match(re)
    if (!m || m.index === undefined) return false
    const label = use(m)
    if (label === null) return false
    const lead = m[0].length - m[0].trimStart().length
    const from = m.index + lead, to = m.index + m[0].trimEnd().length
    out.spans.push({ from, to, field, label })
    rest = rest.slice(0, from) + '\u0000'.repeat(to - from) + rest.slice(to)
    return true
  }
  const nothingElse = '(?=[\\s\u0000,.;]*(?:$|[#!~]|p[1-4]\\b|(?:for|by|at)\\b))' // only marks, or the end of the line, may follow

  // Explicit kind: "task: …", "event: …", "note: …", "req: …"
  let forced: CaptureKind | null = null
  take(/^\s*(task|event|note|idea|req|requirement):/i, 'kind', m => {
    const k = m[1].toLowerCase()
    forced = k === 'task' || k === 'event' || k === 'note' ? k : k.startsWith('req') ? 'requirement' : 'inbox'
    return forced === 'inbox' ? 'Inbox' : forced[0].toUpperCase() + forced.slice(1)
  })

  // Repeat rules come before single dates ("every monday" is not "monday").
  const unit = { day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly' } as const
  let repeatDay: number[] | null = null
  const weekly = (days: number[]) => { repeatDay = days; out.recurrence = { freq: 'weekly', interval: 1, byWeekday: days }; return `Every ${days.map(d => DAYS[d].slice(0, 3)).join(', ')}` }
  take(new RegExp(`\\bevery ${DAY}${TO}${DAY}\\b`, 'i'), 'repeat', m => { const a = dayIndex(m[1]), n = (dayIndex(m[2]) - a + 7) % 7; return weekly(Array.from({ length: n + 1 }, (_, i) => (a + i) % 7).sort()) }) ||
  take(new RegExp(`\\bevery ((?:${DAY}(?:\\s*(?:,|&|and|/)?\\s*))+)(?![a-z])`, 'i'), 'repeat', m => {
    return weekly([...new Set((m[1].match(new RegExp(DAY, 'gi')) ?? []).map(dayIndex))].sort())
  }) || take(/\bevery (weekday|(?:(\d{1,2}|other) )?(day|week|month|year)s?)\b/i, 'repeat', m => {
    if (m[1].toLowerCase() === 'weekday') { repeatDay = [1, 2, 3, 4, 5]; out.recurrence = { freq: 'weekly', interval: 1, byWeekday: repeatDay }; return 'Every weekday' }
    const n = m[2] ? (m[2].toLowerCase() === 'other' ? 2 : Number(m[2])) : 1
    if (n < 1) return null
    const u = m[3].toLowerCase() as keyof typeof unit
    out.recurrence = { freq: unit[u], interval: n }
    return n === 1 ? `Every ${u}` : `Every ${n} ${u}s`
  }) || take(/\b(daily|weekly|monthly)\b/i, 'repeat', m => { out.recurrence = { freq: m[1].toLowerCase() as Recurrence['freq'], interval: 1 }; return m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() })

  // Time ranges, then single times.
  const T = '(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm|nn)?'
  take(new RegExp(`\\b(?:from |at )?${T}\\s*(?:-|–|to)\\s*${T}(?![\\d/:-])`, 'i'), 'time', m => {
    const [, h1, m1, a1, h2, m2, a2] = m.map(x => (x?.toLowerCase() === 'nn' ? 'pm' : x))
    if (!a1 && !a2 && !(m1 && m2)) return null // "1-3" alone is a page range, not a time
    const bare = !a1 && !a2 && [h1, h2].every(h => /^(?:[1-9]|1[0-2])$/.test(h))
    let end = bare ? waking(h2, m2) : clock(h2, m2, a2 ?? a1), start = bare ? waking(h1, m1) : clock(h1, m1, a1 ?? a2)
    if (bare && start && end && end <= start && end < '12:00') end = clock(h2, m2, 'pm') // "5:00-6:30", "8:00-5:00"
    // "11-1pm": the start shares the end's half of the day only when that keeps it before the end.
    if (start && end && !a1 && a2 && start >= end) start = clock(h1, m1, a2.startsWith('p') ? 'am' : 'pm')
    if (!start || !end || start === end) return null
    out.time = start; out.endTime = end
    if (bare && (start !== clock(h1, m1, undefined) || end !== clock(h2, m2, undefined))) out.notes.push(`${h1}:${m1} to ${h2}:${m2} is read as ${formatClock(start)} to ${formatClock(end)}.`)
    return `${formatClock(start)} to ${formatClock(end)}`
  }) || take(/\b(?:at |by |due (?:at )?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|nn)\b/i, 'time', m => {
    if (/^\s*(by|due)/i.test(m[0])) out.deadline = true
    return (out.time = clock(m[1], m[2], m[3].toLowerCase() === 'nn' ? 'pm' : m[3])) && formatClock(out.time)
  }) || take(/\b(?:at |by |due (?:at )?)?([01]?\d|2[0-3]):([0-5]\d)\b/i, 'time', m => {
    if (/^\s*(by|due)/i.test(m[0])) out.deadline = true
    out.time = waking(m[1], m[2])!
    if (out.time !== clock(m[1], m[2], undefined)) out.notes.push(`${m[1]}:${m[2]} is read as ${formatClock(out.time)}.`)
    return formatClock(out.time)
  }) || take(/\b(?:at |by )?(noon|midnight)\b/i, 'time', m => {
    if (/^\s*by/i.test(m[0])) out.deadline = true
    if (m[1].toLowerCase() === 'noon') out.time = '12:00'
    else { out.time = '23:59'; out.deadline = true; out.notes.push('Midnight is read as 11:59 PM of that day.') }
    return formatClock(out.time)
  })

  // Dates.
  const setDate = (d: ISODate, m: RegExpMatchArray) => { out.date = d; if (/^\s*(by|due|before)\b/i.test(m[0])) out.deadline = true; return describeDay(d, today) }
  const P = '(?:\\b(?:by|on|due|before|due on|due by) )?'
  const upcoming = (y: number | null, mo: number, d: number): ISODate | null => {
    const base = y ?? parts(today).y
    if (mo < 1 || mo > 12 || d < 1 || d > daysInMonth(base, mo)) return null
    let x = makeDate(base, mo, d)
    if (y === null && x < today) { x = makeDate(base + 1, mo, Math.min(d, daysInMonth(base + 1, mo))); out.notes.push(`That date has passed this year, so it is set to ${x.slice(0, 4)}.`) }
    return isISODate(x) ? x : null
  }
  const year = (s: string | undefined) => (s ? Number(s) : null)
  const PART = 'parts?|pages?|pp?\\.?|sheets?|plates?|chapters?|ch\\.?|scale|sets?|steps?|items?|no\\.?|version'
  const DATES: [RegExp, (m: RegExpMatchArray) => ISODate | null][] = [
    [new RegExp(`${P}\\b(\\d{4})-(\\d{2})-(\\d{2})\\b`, 'i'), m => { const d = `${m[1]}-${m[2]}-${m[3]}`; return isISODate(d) ? d : null }],
    [new RegExp(`${P}\\b${MONTH}\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?\\b(?!\\s*(?:am|pm|:))`, 'i'), m => upcoming(year(m[3]), monthIndex(m[1]), Number(m[2]))],
    [new RegExp(`${P}\\b(\\d{1,2})(?:st|nd|rd|th)? ${MONTH}\\b(?:,? (\\d{4}))?`, 'i'), m => upcoming(year(m[3]), monthIndex(m[2]), Number(m[1]))],
    [new RegExp(`${P}(?<![\\d/])(?<!\\b(?:${PART})\\s*)(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}))?(?![\\d/])(?!\\s*(?:of|done|finished|complete|cups?|the)\\b)`, 'i'), m => upcoming(year(m[3]), Number(m[1]), Number(m[2]))],
    [new RegExp(`${P}\\b(today|tod|tonight)\\b`, 'i'), () => today],
    [new RegExp(`${P}\\b(tomorrow|tmrw?)\\b`, 'i'), () => addDays(today, 1)],
    [new RegExp(`(?:\\b(?:by|on|due|before) )?\\btom\\b${nothingElse}`), () => addDays(today, 1)], // small letters, at the end: otherwise Tom is a name
    [/\bin (\d{1,3}) (day|week|month)s?\b/i, m => { const n = Number(m[1]); const u = m[2].toLowerCase(); return u === 'month' ? addMonths(today, n) : addDays(today, n * (u === 'week' ? 7 : 1)) }],
    [new RegExp(`${P}\\bnext week\\b`, 'i'), () => addDays(today, ((8 - weekday(today)) % 7) || 7)],
    [new RegExp(`${P}\\b(?:end of (?:the )?month|eom)\\b`, 'i'), () => { const p = parts(today); return makeDate(p.y, p.m, daysInMonth(p.y, p.m)) }],
    [new RegExp(`${P}\\b(next |this )?${DAY}\\b`, 'i'), m => {
      // "friday" and "this friday" = the coming Friday (a week from now when today is Friday). "next friday" = the Friday after that one's week starts.
      const ahead = ((dayIndex(m[2]) - weekday(today) + 7) % 7) || 7
      const nextWeek = m[1]?.trim().toLowerCase() === 'next'
      const monday = addDays(today, ((8 - weekday(today)) % 7) || 7)
      return nextWeek ? addDays(monday, (dayIndex(m[2]) + 6) % 7) : addDays(today, ahead)
    }],
  ]
  // "every monday until mar 5": the date ends the repeat, it is not the first day.
  if (out.recurrence) {
    const at = rest.search(/\b(?:until|till|til) /i), notes = out.notes.length
    for (const [re, f] of at < 0 ? [] : DATES) {
      const word = rest.slice(at).match(/^\S+\s+/)![0].length, m = rest.slice(at + word).match(re)
      const end = m?.index === 0 ? f(m) : null
      out.notes.length = notes // the note about next year is for first days
      if (!m || !end) continue
      const to = at + word + m[0].trimEnd().length
      out.recurrence.until = end
      out.spans.push({ from: at, to, field: 'repeat', label: `Until ${describeDay(end, today)}` })
      rest = rest.slice(0, at) + '\u0000'.repeat(to - at) + rest.slice(to)
      break
    }
  }
  // Several days at once ("mon-fri", "dec 26-28") are not one date. They stay in the title, and the note says what to do instead.
  const several = rest.match(new RegExp(`\\b(?:${MONTH}\\.? \\d{1,2}${TO}(?:${MONTH}\\.? )?\\d{1,2}(?![\\d:])(?!\\s*(?:am|pm|nn)\\b)|\\d{1,2}${TO}\\d{1,2} ${MONTH}\\b|${DAY}${TO}${DAY}\\b)`, 'i'))
  const [from, to] = (several?.[0].match(/\d+/g) ?? []).map(Number)
  if (several?.index !== undefined && !(to <= from && several[0].match(new RegExp(MONTH, 'gi'))!.length === 1)) { // "jan 5 - 2 plates" is no range
    rest = rest.slice(0, several.index) + '\u0001'.repeat(several[0].length) + rest.slice(several.index + several[0].length)
    out.notes.push(/\d/.test(several[0]) ? `“${several[0]}” stays in the title. For several days, choose Event, then More details.` : `“${several[0]}” stays in the title. To repeat it weekly, write “every ${several[0]}”.`)
  }
  const dated = DATES.some(([re, f]) => take(re, 'date', m => { const d = f(m); return d && setDate(d, m) }))

  // Effort: "45min", "1.5h", "1h30m", "for 2 hours", "~30 min". A bare "m" is minutes only after "for" or "~" with a round number at the end: "3m beam" and "100 m line" are lengths.
  take(/(?:\bfor |~)?\b(\d{1,2}(?:\.\d{1,2})?)\s*(?:h|hrs?|hours?)(?:\s*(\d{1,2})\s*(?:m|mins?|minutes?))?\b/i, 'estimate', m => setEstimate(Number(m[1]) * 60 + Number(m[2] ?? 0))) ||
    take(/(?:\bfor |~)?\b(\d{1,3})\s*(?:mins?|minutes?)\b/i, 'estimate', m => setEstimate(Number(m[1]))) ||
    take(new RegExp(`(?:\\bfor |~)(\\d{1,2}[05])m\\b${nothingElse}`, 'i'), 'estimate', m => setEstimate(Number(m[1])))
  function setEstimate(n: number) { const v = Math.round(n); if (v < 1 || v > 10080) return null; out.estimate = v; return `${v < 60 ? `${v} min` : `${Math.floor(v / 60)} h${v % 60 ? ` ${v % 60} min` : ''}`}` }

  // Priority: p1 (urgent) to p4 (low), or !urgent !high !medium !low. "read p1" and "p1-3" are pages.
  const LABEL = ['No priority', 'Low', 'Medium', 'High', 'Urgent']
  take(/(?<![\w])(?<!\b(?:read|pages?|pg|see|scan|print|copy|answer|from|to) )p([1-4])\b(?!\s*[-–,&/]\s*p?\d)/i, 'priority', m => { out.priority = (5 - Number(m[1])) as Priority; return LABEL[out.priority] }) ||
    take(/!(urgent|high|medium|med|low)\b/i, 'priority', m => { out.priority = ({ urgent: 4, high: 3, medium: 2, med: 2, low: 1 } as const)[m[1].toLowerCase() as 'high']; return LABEL[out.priority] })

  // #tag: subject code or name, then project, then category. Unknown or ambiguous tags stay in the title.
  const subjects = ctx.subjects.filter(s => !s.archived)
  const one = <X,>(list: X[]) => (list.length === 1 ? list[0] : undefined)
  const byTag = (tag: string) => {
    const q = squash(tag)
    if (!q) return null
    const s = one(subjects.filter(x => x.code && squash(x.code) === q)) ?? one(subjects.filter(x => squash(x.name).startsWith(q)))
    if (s) { out.subject_id = s.id; return ['subject', s.code ?? s.name] as const }
    const open = ctx.projects.filter(p => p.status !== 'archived' && p.status !== 'completed')
    const p = one(open.filter(x => squash(x.name) === q)) ?? one(open.filter(x => squash(x.name).startsWith(q))) ?? one(open.filter(x => squash(x.name).includes(q)))
    if (p) { out.project_id = p.id; return ['project', p.name] as const }
    const c = one(ctx.categories.filter(x => squash(x.name).startsWith(q)))
    if (c) { out.category_id = c.id; return ['category', c.name] as const }
    return null
  }
  for (const m of [...rest.matchAll(/(?<!\S)#([\p{L}\d][\p{L}\d_-]*)/gu)]) {
    const hit = byTag(m[1])
    if (!hit) continue
    out.spans.push({ from: m.index, to: m.index + m[0].length, field: hit[0], label: hit[1] })
    rest = rest.slice(0, m.index) + '\u0000'.repeat(m[0].length) + rest.slice(m.index + m[0].length)
  }
  // A subject code written out ("CE 411 quiz") links the subject and stays in the title.
  if (!out.subject_id) {
    for (const s of [...subjects].sort((a, b) => (b.code?.length ?? 0) - (a.code?.length ?? 0))) {
      if (!s.code || squash(s.code).length < 3) continue
      const re = new RegExp(`(?<![\\w])${s.code.trim().split(/[\s-]+/).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\s-]*')}(?![\\w])`, 'i')
      const m = rest.match(re)
      if (m && m.index !== undefined) { out.subject_id = s.id; out.spans.push({ from: m.index, to: m.index + m[0].length, field: 'subject', label: s.code }); break }
    }
  }

  // Title: everything not masked, with the quoted text put back and dangling connectors removed.
  let title = ''
  for (let i = 0; i < input.length; i++) if (rest[i] !== '\u0000') title += input[i]
    else if (title && !title.endsWith(' ')) title += ' '
  out.title = title.replace(/"([^"]*)"/g, '$1').replace(/\s+/g, ' ').replace(/\s+(?:by|on|at|due|for|from|before)(?=\s*$)/i, '').replace(/^(?:by|on|at|due)\s+$/i, '')
    .replace(/\s+([,.;:])/g, '$1').replace(/^[\s,;:-]+|[\s,;:-]+$/g, '').trim()

  for (const [re, type] of REQUIREMENT) if (re.test(out.title)) { out.requirement_type = type; break }

  // A repeating item needs a first day; a time needs a day.
  const nowMin = localMinutes(ctx.now, ctx.tz)
  const passed = out.time !== null && minutesOf(out.time) <= nowMin
  if (!dated && repeatDay) { let d = today; while (!(repeatDay as number[]).includes(weekday(d)) || (d === today && passed)) d = addDays(d, 1); out.date = d }
  else if (!dated && (out.time || out.recurrence)) out.date = passed ? addDays(today, 1) : today
  if (out.recurrence?.until && out.date && out.recurrence.until < out.date) { delete out.recurrence.until; out.notes.push('The end date is before the first day, so the repeat has no end.') }
  if (out.recurrence && out.date) out.recurrence = { ...out.recurrence, anchor: out.date }

  out.spans.sort((a, b) => a.from - b.from)
  out.kind = forced ?? (out.endTime ? 'event' : out.requirement_type && out.subject_id ? 'requirement'
    : out.date || out.estimate || out.priority !== null || out.project_id || out.category_id || out.recurrence ? 'task' : 'inbox')
  return out
}

function describeDay(d: ISODate, today: ISODate) {
  if (d === today) return 'Today'
  if (d === addDays(today, 1)) return 'Tomorrow'
  const { m, day, y } = parts(d)
  return `${DAYS[weekday(d)].slice(0, 3).replace(/^./, c => c.toUpperCase())}, ${MONTHS[m - 1].slice(0, 3).replace(/^./, c => c.toUpperCase())} ${day}${y !== parts(today).y ? `, ${y}` : ''}`
}

/** Minutes of planned work when a time is a start: "7pm for 1h", "7-8pm". Null when the time is a deadline: after "by" or "due", and for coursework ("quiz fri 9am 45m"). */
function plannedMinutes(c: Capture, kind: CaptureKind): number | null {
  if (kind !== 'task' || !c.date || !c.time || c.deadline || c.requirement_type) return null
  return c.endTime ? (minutesOf(c.endTime) - minutesOf(c.time) + 1440) % 1440 : c.estimate
}
/** How the line will be saved, in words. */
export function describeCapture(c: Capture, kind: CaptureKind, today: ISODate): string {
  if (kind === 'inbox' || kind === 'note' || !c.date) return ''
  const day = describeDay(c.date, today).replace(/^To/, 'to'), at = c.time ? `, ${formatClock(c.time)}` : ''
  if (kind === 'event') return c.time ? glue(`Event ${day}${at}${c.endTime ? ` to ${formatClock(c.endTime)}` : ''}`) : `All-day event ${day}`
  const m = plannedMinutes(c, kind)
  return glue(m ? `Planned ${day}${at}, for ${m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`}` : `Due ${day}${at}`)
}

export type CaptureRows =
  | { table: 'tasks'; row: Partial<Task>; requirement?: { requirement_type: RequirementType } }
  | { table: 'events'; row: Partial<CalendarEvent> }
  | { table: 'inbox_items'; row: Partial<InboxItem> }
  | { table: 'notes'; row: Partial<Note> }

/** Rows to save for a capture, as the chosen kind. Returns a message instead when something essential is missing. */
export function captureRows(c: Capture, kind: CaptureKind, raw: string, tz: string, defaultPriority: Priority, safeUrl: (s: string) => string | null): CaptureRows | string {
  const text = raw.trim()
  if (!text) return 'Type something to capture.'
  if (kind === 'inbox') { const url = safeUrl(text); return { table: 'inbox_items', row: { content: text.slice(0, 10000), kind: url ? 'url' : 'note', url } } }
  if (kind === 'note') { const t = text.replace(/^\s*note:\s*/i, ''); return t ? { table: 'notes', row: { title: t.slice(0, 200), body: t.length > 200 ? t.slice(0, 20000) : null, subject_id: c.subject_id, project_id: c.project_id } } : 'Type something to capture.' }
  const whole = c.title || text, title = whole.slice(0, 300)
  const links = { subject_id: c.subject_id, category_id: c.category_id, ...(whole.length > 300 && { notes: whole.slice(0, 20000) }) } // nothing typed is cut off
  if (kind === 'event') {
    if (!c.date) return 'An event needs a day, for example “tomorrow” or “Jan 12”.'
    if (!c.time) return { table: 'events', row: { ...links, title, all_day: true, start_date: c.date, end_date: c.date, recurrence: c.recurrence } }
    const start = zoned(c.date, c.time, tz)
    const end = c.endTime ? zoned(c.endTime <= c.time ? addDays(c.date, 1) : c.date, c.endTime, tz) : new Date(+new Date(start) + (c.estimate ?? 60) * 60000).toISOString()
    return { table: 'events', row: { ...links, title, start_at: start, end_at: end, recurrence: c.recurrence } }
  }
  const row: Partial<Task> = { ...links, project_id: c.project_id, title, status: 'todo', priority: c.priority ?? defaultPriority, estimate_min: c.estimate, recurrence: c.recurrence }
  if (c.time && c.endTime) row.estimate_min = (minutesOf(c.endTime) - minutesOf(c.time) + 1440) % 1440
  const minutes = plannedMinutes(c, kind)
  if (c.date && c.time && minutes) {
    row.scheduled_start = zoned(c.date, c.time, tz)
    row.scheduled_end = new Date(+new Date(row.scheduled_start) + minutes * 60000).toISOString()
  } else if (c.date && c.time) row.due_at = zoned(c.date, c.time, tz)
  else if (c.date) row.due_date = c.date
  if (kind === 'requirement') return { table: 'tasks', row: { ...row, kind: 'requirement' }, requirement: { requirement_type: c.requirement_type ?? 'assignment' } }
  return { table: 'tasks', row }
}
