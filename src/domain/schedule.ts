// Reads a pasted class schedule (registration form, portal table, spreadsheet) into subjects and weekly meetings.
// Deterministic: a line counts only when it holds a day code and a time range. Whatever had to be assumed or left out is listed.
import { clock, clockRange, minutesOf } from './dates'
import type { Color } from './types'

export interface Meeting { days: number[]; start: string; end: string; room: string | null }
export interface ScheduleSubject { code: string | null; name: string; units: number | null; professor: string | null; meetings: Meeting[] }
export interface ScheduleImport { subjects: ScheduleSubject[]; issues: string[] }

const pad = (n: number) => String(n).padStart(2, '0')
const DAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const FULL: [RegExp, number][] = [[/^sun(day)?$/i, 0], [/^mon(day)?$/i, 1], [/^tue(s|sday)?$/i, 2], [/^wed(nesday)?$/i, 3], [/^thu(rs?|rsday)?$/i, 4], [/^fri(day)?$/i, 5], [/^sat(urday)?$/i, 6]]
const CODES = { SUN: 0, SU: 0, M: 1, T: 2, W: 3, TH: 4, H: 4, F: 5, SAT: 6, SA: 6, S: 6 } as const

/** One word of day codes: "Mon", "MWF", "TTH", "MTH". */
function wordDays(w: string): number[] | null {
  const full = FULL.find(([re]) => re.test(w))
  if (full) return [full[1]]
  const out: number[] = []
  for (let s = w.toUpperCase(); s;) {
    const m = s.match(/^(SUN|SU|SAT|SA|TH|H|M|T|W|F|S)/)
    if (!m) return null
    out.push(CODES[m[1] as keyof typeof CODES])
    s = s.slice(m[1].length)
  }
  return out
}
/** Philippine registrar day codes: M T W TH F S SU, joined ("MWF"), separated ("Mon/Wed", "M-W-F") or, from Monday to Friday or Saturday, as a range ("M-F"). */
function readDays(raw: string): { days: number[]; note: string | null } | null {
  const out = new Set<number>()
  let note: string | null = null
  for (const part of raw.trim().split(/[\s,/&+]+/).filter(Boolean)) {
    const words = part.split(/[-–]/).filter(Boolean), days = words.map(wordDays)
    if (!days.length || days.some(d => !d)) return null
    const [a, b] = [days[0]!, days[1]]
    if (words.length === 2 && a.length === 1 && b!.length === 1 && a[0] === 1 && b![0] >= 5) for (let d = 1; d <= b![0]; d++) out.add(d)
    else {
      days.forEach(d => d!.forEach(x => out.add(x)))
      if (words.length === 2 && a.length === 1 && b!.length === 1) note = `“${part}” was read as ${DAY_NAME[a[0]]} and ${DAY_NAME[b![0]]}, not the days between.` // "T-TH" means two days in most forms, but not in all
    }
  }
  return out.size ? { days: [...out].sort((a, b) => a - b), note } : null
}
export const parseDays = (raw: string): number[] | null => readDays(raw)?.days ?? null

/** "7:00AM-8:30AM", "7:00-8:30 AM", "13:00-14:30", "1-2:30PM". `guessed`: no AM or PM was given and the afternoon was assumed. */
export function parseTimes(raw: string): { start: string; end: string; guessed?: true } | null {
  const m = raw.match(/(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?|nn)?\s*(?:-|–|to)\s*(\d{1,2})(?::(\d{2}))?\s*([ap]\.?m\.?|nn)?/i)
  if (!m) return null
  const half = (x?: string) => (x ? (/^a/i.test(x) ? 'a' : 'p') : null)
  const to24 = (h: string, mi: string | undefined, ap: string | null) => {
    let hour = Number(h); const min = Number(mi ?? 0)
    if (min > 59 || hour > 23) return null
    if (ap) { if (hour < 1 || hour > 12) return null; hour = (hour % 12) + (ap === 'p' ? 12 : 0) }
    return `${pad(hour)}:${pad(min)}`
  }
  const a2 = half(m[6]), a1 = half(m[3])
  let end = to24(m[4], m[5], a2), start = to24(m[1], m[2], a1 ?? a2)
  if (!start || !end) return null
  if (!a1 && a2 === 'p' && start >= end) start = to24(m[1], m[2], 'a')! // 11:00-1:00 PM
  let guessed: true | undefined
  if (!a1 && !a2) { // 1:00-2:30 is no class at night, and 11:00-1:00 crosses noon
    const later = (t: string) => `${pad(Number(t.slice(0, 2)) + 12)}:${t.slice(3)}`
    if (start < '06:00' && end < '12:00') { start = later(start); end = later(end); guessed = true }
    else if (end <= start && end < '12:00') { end = later(end); guessed = true }
  }
  return start < end ? { start, end, ...(guessed && { guessed }) } : null
}

const TIMES = /(?<![\d:])\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?|nn)?\s*(?:-|–|to)\s*\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?|nn)?(?!\d)/gi
const DAYWORD = '(?:SUN(?:DAY)?|MON(?:DAY)?|TUE(?:S|SDAY)?|WED(?:NESDAY)?|THU(?:RS?|RSDAY)?|FRI(?:DAY)?|SAT(?:URDAY)?|(?:SU|SA|TH|M|T|W|F|S)+)'
const DAYLIST = `${DAYWORD}(?:\\s*[,/&–-]\\s*${DAYWORD}|\\s+${DAYWORD})*`
const DAYS_BEFORE = new RegExp(`(?<![A-Za-z])(${DAYLIST})[\\s:|,]*$`, 'i')
const DAYS_AFTER = new RegExp(`^[\\s|,]*(${DAYLIST})(?![A-Za-z])`, 'i')
const CODE = /^\s*([A-Z][A-Za-z]{1,7}(?:[ -][A-Z]{2,4})?[ -]?\d{2,4}[A-Z]{0,2})(?![A-Za-z0-9])/
const ROOM = /\b(?:rm|room|lab|bldg|hall|aud|gym|online|tba)\b[\w .\-#/]*/i
const ROOM_CELL = /^(?:rm|room|bldg|hall|aud|gym|online|tba)\b[\w .\-#/]*$/i // a whole cell; "Structural Lab" is a title
const PART = /^\(?(?:lec(?:ture)?|lab(?:oratory)?|rle|rec(?:itation)?|disc(?:ussion)?|studio|field(?:work)?|comp(?:utation)?)\)?[.:]?$/i // a part of the subject above, not a subject

export function parseSchedule(text: string): ScheduleImport {
  const out: ScheduleImport = { subjects: [], issues: [] }
  /** A code whose time has not come yet: the time may follow on the next lines. */
  let waiting: { code: string; name: string; units: number | null; at: string; text: string } | null = null
  const giveUp = () => { if (waiting) out.issues.push(`${waiting.at}: no day and time found, so “${waiting.text}” was skipped.`); waiting = null }
  /** Title, units and a room written before the time. */
  const head = (part: string) => {
    let units: number | null = null, room: string | null = null
    const name = part.split(/\t|\||\s{2,}|,(?=\s)/).map(c => c.trim()).filter(c => {
      if (/^\d(?:\.\d)?(?:\s*units?)?$/i.test(c)) { units ??= parseFloat(c); return false }
      if (ROOM_CELL.test(c)) { room ??= c.slice(0, 60); return false }
      return !!c
    }).join(' ').replace(/^(.*?)\s+(\d(?:\.\d)?)\s*(?:units?)?$/i, (all, before: string, u: string) => { if (/^[A-Z]{2,8}$/.test(before)) return all; units ??= parseFloat(u); return before }).trim() // "PE 2" and "NSTP 1" are names, not units
    return { name: PART.test(name) ? '' : name, units: units as number | null, room: room as string | null }
  }
  text.replace(/\u00a0/g, ' ').split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return
    const at = `Line ${i + 1}`, short = line.trim().slice(0, 50)
    // Numbers count as times only with a colon or AM/PM: "2-3" may be units, pages or years.
    const slots = [...line.matchAll(TIMES)].filter(m => /:|[ap]\.?m|nn/i.test(m[0])).map(m => ({ from: m.index, to: m.index + m[0].trimEnd().length, raw: m[0].trim(), t: parseTimes(m[0]) })).filter(s => s.t)
    const code = line.match(CODE)
    if (!slots.length) {
      if (code) { giveUp(); const h = head(line.slice(code[0].length)); waiting = { code: code[1].replace(/\s+/g, ' ').trim(), name: h.name, units: h.units, at, text: short } }
      else if (waiting && !waiting.name && /^[^\d]{4,}$/.test(line.trim())) waiting.name = line.trim().slice(0, 120) // the title on its own line under the code
      else if (!/code|subject|course|schedule|units|instructor|section|total/i.test(line)) out.issues.push(`${at}: not recognised: “${short}”.`)
      return
    }
    const near = slots.map(s => ({ before: line.slice(0, s.from).match(DAYS_BEFORE), after: line.slice(s.to).match(DAYS_AFTER) }))
    // Days stand on the same side of every time in a line: before it, unless the first time has none there.
    const usual = near[0].before ? 'before' as const : 'after' as const
    const meetings: Meeting[] = []
    let first = line.length, last = 0, used = 0
    slots.forEach((s, k) => {
      const take = (side: 'before' | 'after') => { const m = near[k][side]; if (!m) return null; const from = side === 'before' ? s.from - m[0].length : s.to; return from >= used ? { from, to: from + m[0].length, d: readDays(m[1]) } : null }
      const hit = take(usual) ?? (usual === 'after' || k === slots.length - 1 ? take(usual === 'before' ? 'after' : 'before') : null)
      if (!hit?.d) { out.issues.push(`${at}: the time ${s.raw} has no day.`); return }
      if (hit.d.note) out.issues.push(`${at}: ${hit.d.note}`)
      if (s.t!.guessed) out.issues.push(`${at}: “${s.raw}” has no AM or PM. It was read as ${clock(minutesOf(s.t!.start))} to ${clock(minutesOf(s.t!.end))}.`)
      const to = Math.max(s.to, hit.to)
      used = to; first = Math.min(first, hit.from, s.from); last = Math.max(last, to)
      const tail = line.slice(to).match(/^[\s|,;@(]*((?:rm|room|lab|bldg|hall|aud|gym|online|tba)\b[^|,;\t)]*|[A-Z]{1,6}[ -]?\d{2,4}[A-Z]?(?=\s*(?:[|,;\t)]|$|\s{2,})))/i)
      if (tail) last = Math.max(last, to + tail[0].length)
      meetings.push({ days: hit.d.days, start: s.t!.start, end: s.t!.end, room: tail ? tail[1].trim().slice(0, 60) : null })
    })
    if (!meetings.length) return
    // Before the first slot: code, title, units. After the last: instructor.
    const h = head(line.slice(code ? code[0].length : 0, first))
    if (h.room) for (const m of meetings) m.room ??= h.room
    const professor = line.slice(last).split(/\t|\||\s{2,}/).map(c => c.replace(/^[\s,;@()-]+|[\s,;()-]+$/g, '')).find(c => /^[A-Za-zÀ-ÿ.,' -]{4,}$/.test(c) && !ROOM.test(c)) ?? null
    let key = code?.[1].replace(/\s+/g, ' ').trim() ?? null, { name, units } = h
    if (!key && !name) { // the time of the subject named above
      if (!waiting) { const prev = out.subjects.at(-1); if (prev) prev.meetings.push(...meetings); else out.issues.push(`${at}: a time without a subject.`); return }
      ;({ code: key, name, units } = waiting); waiting = null
    } else if (waiting && key === waiting.code) { name ||= waiting.name; units ??= waiting.units; waiting = null } else giveUp()
    const same = out.subjects.find(s => (key ? s.code === key : s.name === name))
    if (same) { same.meetings.push(...meetings); same.units ??= units; same.professor ??= professor; return }
    out.subjects.push({ code: key, name: (name || key!).slice(0, 120), units, professor, meetings })
  })
  giveUp()
  return out
}

/** Meetings that overlap each other, as readable text. */
export function clashes(subjects: ScheduleSubject[]): string[] {
  const all = subjects.flatMap(s => s.meetings.flatMap(m => m.days.map(d => ({ d, m, n: s.code ?? s.name }))))
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const out: string[] = []
  all.forEach((a, i) => all.slice(i + 1).forEach(b => { if (a.d === b.d && a.m.start < b.m.end && b.m.start < a.m.end) out.push(`${a.n} and ${b.n} overlap on ${names[a.d]} (${clockRange(minutesOf(a.m.start), minutesOf(a.m.end))}, and ${clockRange(minutesOf(b.m.start), minutesOf(b.m.end))})`) }))
  return out
}

export const SUBJECT_COLORS: Color[] = ['blue', 'teal', 'orange', 'purple', 'green', 'pink', 'yellow', 'indigo', 'red', 'gray']
