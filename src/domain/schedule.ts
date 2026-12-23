// Reads a pasted class schedule (registration form, portal table, spreadsheet) into subjects and weekly meetings.
// Deterministic: a line counts only when it holds a day code and a time range. Everything unclear is listed, never guessed.
import type { Color } from './types'

export interface Meeting { days: number[]; start: string; end: string; room: string | null }
export interface ScheduleSubject { code: string | null; name: string; units: number | null; professor: string | null; meetings: Meeting[] }
export interface ScheduleImport { subjects: ScheduleSubject[]; issues: string[] }

const pad = (n: number) => String(n).padStart(2, '0')
const FULL: [RegExp, number][] = [[/^sun(day)?$/i, 0], [/^mon(day)?$/i, 1], [/^tue(s|sday)?$/i, 2], [/^wed(nesday)?$/i, 3], [/^thu(rs?|rsday)?$/i, 4], [/^fri(day)?$/i, 5], [/^sat(urday)?$/i, 6]]

/** Philippine registrar day codes: M T W TH F S SU, joined ("MWF", "TTH", "MTH") or separated ("Mon/Wed"). */
export function parseDays(raw: string): number[] | null {
  const words = raw.trim().split(/[\s,/&+-]+/).filter(Boolean)
  const out = new Set<number>()
  for (const w of words) {
    const full = FULL.find(([re]) => re.test(w))
    if (full) { out.add(full[1]); continue }
    let s = w.toUpperCase()
    while (s) {
      const m = s.match(/^(SUN|SU|SAT|SA|TH|H|M|T|W|F|S)/)
      if (!m) return null
      out.add({ SUN: 0, SU: 0, M: 1, T: 2, W: 3, TH: 4, H: 4, F: 5, SAT: 6, SA: 6, S: 6 }[m[1]]!)
      s = s.slice(m[1].length)
    }
  }
  return out.size ? [...out].sort((a, b) => a - b) : null
}

/** "7:00AM-8:30AM", "7:00-8:30 AM", "13:00-14:30", "1-2:30PM". Without am/pm, both ends must be 24-hour. */
export function parseTimes(raw: string): { start: string; end: string } | null {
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
  const end = to24(m[4], m[5], a2)
  let start = to24(m[1], m[2], a1 ?? a2)
  if (start && end && !a1 && a2 === 'p' && start >= end) start = to24(m[1], m[2], 'a') // 11:00-1:00 PM
  return start && end && start < end ? { start, end } : null
}

const TIMES = /\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?|nn)?\s*(?:-|–|to)\s*\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?|nn)?/gi
const DAYWORD = '(?:SUN(?:DAY)?|MON(?:DAY)?|TUE(?:S|SDAY)?|WED(?:NESDAY)?|THU(?:RS?|RSDAY)?|FRI(?:DAY)?|SAT(?:URDAY)?|(?:SU|SA|TH|M|T|W|F|S)+)'
const DAYS_BEFORE = new RegExp(`(?<![A-Za-z])(${DAYWORD}(?:\\s*[,/&]\\s*${DAYWORD}|\\s+${DAYWORD})*)[\\s:|,]*$`, 'i')
const DAYS_AFTER = new RegExp(`^[\\s|,]*(${DAYWORD}(?:\\s*[,/&]\\s*${DAYWORD}|\\s+${DAYWORD})*)(?![A-Za-z])`, 'i')
const CODE = /^\s*([A-Z][A-Za-z]{1,7}(?:[ -][A-Z]{2,4})?[ -]?\d{2,4}[A-Z]{0,2})(?![A-Za-z0-9])/
const ROOM = /\b(?:rm|room|lab|bldg|hall|aud|gym|online|tba)\b[\w .\-#/]*/i

export function parseSchedule(text: string): ScheduleImport {
  const out: ScheduleImport = { subjects: [], issues: [] }
  const lines = text.replace(/\u00a0/g, ' ').split(/\r?\n/)
  lines.forEach((line, i) => {
    if (!line.trim()) return
    const at = `Line ${i + 1}`
    const slots = [...line.matchAll(TIMES)].map(m => ({ from: m.index, to: m.index + m[0].length, t: parseTimes(m[0]) })).filter(s => s.t)
    const code = line.match(CODE)
    if (!slots.length) {
      if (code) out.issues.push(`${at}: no day and time found, so “${line.trim().slice(0, 50)}” was skipped.`)
      else if (!/code|subject|course|schedule|units|instructor|section|total/i.test(line)) out.issues.push(`${at}: not recognised: “${line.trim().slice(0, 50)}”.`)
      return
    }
    const meetings: Meeting[] = []
    let first = line.length, last = 0
    for (const s of slots) {
      const before = line.slice(0, s.from).match(DAYS_BEFORE), after = line.slice(s.to).match(DAYS_AFTER)
      const hit = before ?? after
      const days = hit && parseDays(hit[1])
      if (!days) { out.issues.push(`${at}: the time ${line.slice(s.from, s.to).trim()} has no day.`); continue }
      const from = before ? s.from - before[0].length : s.from, to = before ? s.to : s.to + after![0].length
      first = Math.min(first, from); last = Math.max(last, to)
      const tail = line.slice(to).match(/^[\s|,;@(]*((?:rm|room|lab|bldg|hall|aud|gym|online|tba)\b[^|,;\t)]*|[A-Z]{1,6}[ -]?\d{2,4}[A-Z]?(?=\s*(?:[|,;\t)]|$|\s{2,})))/i)
      if (tail) last = Math.max(last, to + tail[0].length)
      meetings.push({ days, ...s.t!, room: tail ? tail[1].trim().slice(0, 60) : null })
    }
    if (!meetings.length) return
    // Before the first slot: code, title, units. After the last: instructor.
    let head = line.slice(0, first)
    if (code) head = head.slice(code[0].length)
    const cells = head.split(/\t|\||\s{2,}|,(?=\s)/).map(c => c.trim()).filter(Boolean)
    let units: number | null = null
    const name = cells.filter(c => { if (/^\d(?:\.\d)?(?:\s*units?)?$/i.test(c)) { units ??= parseFloat(c); return false } return !ROOM.test(c) || c.length > 25 }).join(' ')
      .replace(/\s+(\d(?:\.\d)?)\s*(?:units?)?$/i, (_, u: string) => { units ??= parseFloat(u); return '' }).trim()
    const professor = line.slice(last).split(/\t|\||\s{2,}/).map(c => c.replace(/^[\s,;@()-]+|[\s,;()-]+$/g, '')).find(c => /^[A-Za-zÀ-ÿ.,' -]{4,}$/.test(c) && !ROOM.test(c)) ?? null
    const key = code?.[1].replace(/\s+/g, ' ').trim() ?? null
    if (!key && !name) { // a second meeting line under the previous subject
      const prev = out.subjects.at(-1)
      if (prev) prev.meetings.push(...meetings); else out.issues.push(`${at}: a time without a subject.`)
      return
    }
    const same = out.subjects.find(s => (key ? s.code === key : s.name === name))
    if (same) { same.meetings.push(...meetings); same.units ??= units; same.professor ??= professor; return }
    out.subjects.push({ code: key, name: (name || key!).slice(0, 120), units, professor, meetings })
  })
  return out
}

/** Meetings that overlap each other, as readable text. */
export function clashes(subjects: ScheduleSubject[]): string[] {
  const all = subjects.flatMap(s => s.meetings.flatMap(m => m.days.map(d => ({ d, m, n: s.code ?? s.name }))))
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const out: string[] = []
  all.forEach((a, i) => all.slice(i + 1).forEach(b => { if (a.d === b.d && a.m.start < b.m.end && b.m.start < a.m.end) out.push(`${a.n} and ${b.n} overlap on ${names[a.d]} (${a.m.start}–${a.m.end}, ${b.m.start}–${b.m.end})`) }))
  return out
}

export const SUBJECT_COLORS: Color[] = ['blue', 'teal', 'orange', 'purple', 'green', 'pink', 'yellow', 'indigo', 'red', 'gray']
