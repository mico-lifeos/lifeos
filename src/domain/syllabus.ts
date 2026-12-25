// Reads a syllabus: what the course is, when it meets, what counts, what it covers and when its exams are.
// Deterministic, and only what stands in the document: every fact keeps the line it came from, and whatever had to be read with care says so.
import { isISODate, makeDate, minutesOf, clock } from './dates'
import { parseSchedule, parseTimes } from './schedule'
import type { CalendarEvent, GradingCategory, ISODate, RequirementType, StudyTopic, Subject, SyllabusFact, Task, Term } from './types'

/** One line of the document. Cells of a table stand apart by a tab, paragraphs inside one cell by \v. */
export interface Line { text: string; page: number | null; line: number }
export type FactKind = SyllabusFact['kind']
export interface Found {
  key: string; kind: FactKind; text: string; source: Line
  units?: number; percent?: number; days?: number[]; start?: string; end?: string; room?: string | null
  /** Only for `date`. `date` is null when the document names no day. */
  date?: ISODate | null; what?: 'exam' | 'deadline'; type?: RequirementType
  /** What the reader should look at before it is saved. */
  note?: string
  /** Ticked at first. */
  on: boolean
}

/** The most text one record holds. */
export const MAX_TEXT = 100_000
/** The lines as one text; a form feed for each new page. */
export const pack = (lines: Line[]) => lines.map((l, i) => '\f'.repeat(i && l.page ? Math.max(0, l.page - lines[i - 1].page!) : (l.page ?? 1) - 1) + l.text).join('\n')
export function unpack(text: string, paged: boolean): Line[] {
  let page = 1, line = 0
  return text.split('\n').map(t => { const turn = t.match(/^\f+/)?.[0].length ?? 0; if (turn) { page += turn; line = 0 } return { text: t.slice(turn), page: paged ? page : null, line: ++line } })
}

const tidy = (s: string) => s.replace(/[\u00a0\t\v ]+/g, ' ').replace(/^[\s:;,.|–—=\-•●▪◦‣*·]+|[\s:;,|–—=\-•●▪·]+$/g, '').trim()
export const plain = (s: string | null | undefined) => (s ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '')
const cells = (s: string) => s.split('\t').map(c => c.trim())
const BULLET = /^\s*(?:[•●▪◦‣·○■□➢✓*–—-]\s*|(?:CO|CLO|LO|ILO|SO|CILO|TLO)\s?-?\d{1,2}\s*[.:)–-]?\s+|\(?(?:\d{1,2}(?:\.\d{1,2})*|[ivx]{1,4}|[IVX]{1,5}|[A-Za-z])[.)]\s*|\d{1,2}(?:\.\d{1,2})+\s+)/

// ------------------------------------------------------------------ what a line is about

const LABEL: ['name' | 'code' | 'units' | 'professor' | 'term' | 'class' | 'room', RegExp][] = [
  ['code', /^(?:(?:course|subject|class) (?:code|no\.?|number)|code|catalog(?:ue)? (?:no\.?|number|code))$/i],
  ['name', /^(?:(?:course|subject|descriptive|class) (?:title|name)|title of (?:the )?(?:course|subject)|descriptive title|course|subject|title)$/i],
  ['units', /^(?:(?:course |subject )?credits?(?: units?)?|(?:no\.?|number) of units|units?|(?:course |credit )units?|credit hours?)$/i],
  ['professor', /^(?:(?:course |subject |class )?(?:instructor|professor|lecturer|teacher|facilitator|faculty)(?:s|\(s\)|\/s)?(?: in[- ]charge)?(?:['’]s name| name)?|name of (?:the )?(?:instructor|professor|faculty)|faculty[- ]in[- ]charge|taught by)$/i],
  ['term', /^(?:(?:academic )?(?:semester|term|trimester)(?:\s*(?:\/|,|and|&)\s*(?:school|academic) year)?|(?:school|academic) year|a\.?y\.?|s\.?y\.?|period|term offered|semester offered)$/i],
  ['class', /^(?:(?:class|lecture|laboratory|lab|course|meeting) )(?:schedules?|times?|hours|days?)(?: (?:and|&) (?:times?|room|venue))?$|^(?:schedule|days?\s*(?:\/|and|&)\s*times?|meeting times?|lectures?|lec|laborator(?:y|ies)|lab|recitation)$/i],
  ['room', /^(?:(?:class)?rooms?|venue|class location)$/i],
]
const labelOf = (s: string) => { const t = tidy(s.replace(/\(.*?\)\s*$/, '')); return LABEL.find(([, re]) => re.test(t))?.[0] ?? null }

type Part = 'grading' | 'topics' | 'objectives' | 'other'
const HEADS: [Part, RegExp][] = [
  ['objectives', /^(?:(?:course|learning|intended|expected|student|program|terminal|general|specific|desired)\s+)*(?:learning )?(?:outcomes?|objectives?)(?: \(.*\))?$/i],
  ['objectives', /^(?:at|by|upon) (?:the end|the completion|completion|successful completion) of (?:the|this) (?:course|subject|semester)\b/i],
  ['grading', /^(?:(?:course|student|final|class|basis|method|components?|criteria|computation|system|requirements?)\s+(?:of |for |and |& )?(?:the )?)*(?:grading|grades?|evaluation|assessment|course requirements)(?:\s+(?:system|criteria|policy|policies|scheme|breakdown|components?|distribution|computation|requirements|and (?:evaluation|grading|assessment|requirements)|plan|method|tasks|tools|of (?:students?|performance)))*$/i],
  ['topics', /^(?:(?:course|subject|weekly|tentative|detailed|learning|lesson|class|teaching|semester)\s+)*(?:outline|contents?|topics?|coverage|calendar|plan|schedule of (?:topics|activities|classes|lessons)|(?:topic|content|lecture)s? (?:outline|schedule|plan)|plan and schedule|schedule and (?:topics|coverage))(?: (?:and|&) (?:timeframe|schedule|time ?table|activities|coverage))?$/i],
  ['other', /^(?:course |class |general |required |suggested )*(?:description|references?|readings?|textbooks?|materials?|bibliography|polic(?:y|ies)|rules|attendance|consultation(?: hours)?|academic (?:integrity|honesty)|prerequisites?|co-?requisites?|vision|mission|core values|contact (?:information|details)|requirements? and policies|house rules|(?:(?:important|key|critical|exam(?:ination)?|significant) )?(?:dates?|deadlines?)(?: (?:and|&) (?:dates?|deadlines?|exams?))?|(?:schedule of )?(?:exam(?:ination)?s?|requirements?) (?:schedule|dates?)|grading scale|grade (?:equivalents?|scale|point)|rating scale|rubrics?|prepared by|noted by|approved by|reviewed by|signatories)$/i],
]
const headOf = (s: string): Part | null => { const t = tidy(s.replace(BULLET, '').replace(/^\s*(?:part|section)\s+[\divx]+\b[.:]?/i, '')); return t && t.length < 70 ? HEADS.find(([, re]) => re.test(t))?.[0] ?? null : null }

// ------------------------------------------------------------------ days and times

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?'
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?', TO = `(?:\\s*(?:[-–—]|to|and|&)\\s*(?:${MONTH}\\s*)?\\d{1,2}(?:st|nd|rd|th)?)?`
const DATE = new RegExp([`\\b${MONTH}\\s+${DAY}(?!\\s*%|\\d)${TO}(?:\\s*,?\\s*(20\\d{2}))?`, `\\b${DAY}\\s*(?:of\\s+)?${MONTH}(?![a-z])(?:\\s*,?\\s*(20\\d{2}))?`, '\\b(20\\d{2})-(\\d{1,2})-(\\d{1,2})\\b', '\\b(\\d{1,2})[/.](\\d{1,2})[/.](20\\d{2}|\\d{2})\\b'].join('|'), 'gi')
const month = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1

/** The semester a text means: the same number (“Second” or “2nd”), and the same years when both name them. */
export function termOf(text: string, terms: Term[]): Term | null {
  const nth = (s: string) => { const t = s.toLowerCase(); return /\b(?:1st|first)\b/.test(t) ? 1 : /\b(?:2nd|second)\b/.test(t) ? 2 : /\b(?:3rd|third)\b/.test(t) ? 3 : /\b(?:mid-?year|summer|intersession)\b/.test(t) ? 4 : 0 }, years = (s: string) => (s.match(/20\d{2}/g) ?? []).join()
  const n = nth(text), y = years(text)
  return (n && terms.find(t => nth(t.name) === n && (!y || !years(`${t.school_year ?? ''} ${t.name}`) || years(`${t.school_year ?? ''} ${t.name}`) === y))) || null
}

/** The first day a text names. A missing year is taken from the semester's own dates, or stays unknown. */
export function dayOf(text: string, term?: Pick<Term, 'start_date' | 'end_date'> | null): { date: ISODate | null; note?: string; at: number; end: number } | null {
  const m = [...text.matchAll(DATE)][0]
  if (!m) return null
  const [, m1, d1, , y1, d2, m2, y2, y3, m3, d3, a4, b4, y4] = m, at = m.index, end = at + m[0].length, notes: string[] = []
  const valid = (y: number, mo: number, d: number) => { const s = makeDate(y, mo, d); return isISODate(s) ? s : null }
  if (y3) return { date: valid(+y3, +m3, +d3), at, end }
  if (y4) {
    let mo = +a4, d = +b4; const y = y4.length === 2 ? 2000 + +y4 : +y4
    if (mo > 12) [mo, d] = [d, mo]; else if (d <= 12 && d !== mo) notes.push(`“${m[0]}” was read as month first`)
    return { date: valid(y, mo, d), note: notes[0], at, end }
  }
  const mo = month(m1 ?? m2), d = +(d1 ?? d2), year = y1 ?? y2
  if (/[-–—]|\bto\b|\band\b|&/.test(m[0].replace(/,.*$/, ''))) notes.push('The first day of several')
  if (year) return { date: valid(+year, mo, d), note: notes[0], at, end }
  const from = term?.start_date, to = term?.end_date
  if (from && to) for (let y = +from.slice(0, 4); y <= +to.slice(0, 4); y++) { const s = valid(y, mo, d); if (s && s >= from && s <= to) return { date: s, note: [...notes, 'The year comes from the semester'].join('. '), at, end } }
  return { date: null, note: `“${m[0]}” has no year`, at, end }
}

const EXAM = /\b(?:exam(?:ination)?s?|midterms?|mid-terms?|finals|prelims?|quiz(?:zes)?|long tests?|(?:unit|chapter|departmental|written|practical) tests?|recitations?)\b/i
const WORK = /\b(?:deadlines?|due|submi(?:t|ssion)s?|projects?|plates?|reports?|papers?|assignments?|homeworks?|problem sets?|presentations?|defen[cs]e|portfolio|essay|case stud(?:y|ies)|seatwork)\b/i
const NOT_TOPIC = /^(?:(?:first|second|third|fourth|1st|2nd|3rd|4th|preliminary|prelims?|midterms?|mid-terms?|semi-?finals?|finals?|long|departmental|unit|chapter|written|major|term)\s+)*(?:exam(?:ination)?s?|quiz(?:zes)?|tests?|midterms?|mid-terms?|finals|prelims?)(?:\s+(?:week|period|\d+|[ivx]+))?$|\b(?:holidays?|semestral break|(?:christmas|holy week|reading|midterm) break|no class(?:es)?|class(?:es)? suspended|independence day|foundation day)\b|^(?:review|orientation|course orientation|class orientation|introduction to the course|course introduction|consultation|submission|deadline)(?:\s+(?:for|of|and|week|class|day|on)\b.*)?$|\b(?:submission|deadline|passing) of\b/i
const typeOf = (s: string): RequirementType => (/project|defen[cs]e|portfolio/i.test(s) ? 'project' : /lab/i.test(s) ? 'lab' : /report|paper|essay|case stud/i.test(s) ? 'report' : /quiz/i.test(s) ? 'quiz' : /exam/i.test(s) ? 'exam' : /recitation|presentation/i.test(s) ? 'recitation' : 'assignment')

/** “Week 3”, “3–4”, “Aug 10”, “3 hrs”: cells that say when, not what. */
const WHEN = /^(?:(?:weeks?|wks?|meetings?|sessions?|days?|modules?|units?|chapters?|lessons?|topics?|no|hours?|hrs?)\.?\s*)?[\d\s.,–—\-&/]*(?:\s*(?:hours?|hrs?\.?|weeks?|meetings?|sessions?|mins?|minutes))?$/i
const MARK = /^\s*(?:(?:weeks?|wks?|modules?|units?|chapters?|lessons?|topics?|sessions?|meetings?|lectures?|parts?)\.?\s*(?:\d{1,2}|[IVX]{1,5})(?:\s*(?:[-–—&,]|to|and)\s*(?:\d{1,2}|[IVX]{1,5}))*(?![A-Za-z0-9])\s*[:.)–—-]*\s*)/i

// ------------------------------------------------------------------ reading

/** “Grading System | Quizzes 30%, Exams 70%” in one row of a table: a heading and what stands under it. */
const spread = (l: Line): Line[] => {
  const row = cells(l.text).filter(Boolean), under = row.length === 2 && headOf(row[0]) && !labelOf(row[0]) && (/\v|%/.test(row[1]) || row[1].split(' ').length > 5) ? row[1].split('\v') : null
  return under ? [{ ...l, text: row[0] }, ...under.map(text => ({ ...l, text }))] : [l]
}

/** The running head and foot of the pages: the same words, numbers aside, at the edge of several pages, or a page number alone. */
function edges(lines: Line[]): Set<Line> {
  const out = new Set(lines.filter(l => /^\W*(?:page\s*)?\d{1,3}(?:\s*(?:of|\/)\s*\d{1,3})?\W*$/i.test(l.text) || cells(l.text).some(c => /^page\s*\d{1,3}\s*(?:of|\/)\s*\d{1,3}$/i.test(c)))), pages = new Map<number, Line[]>()
  for (const l of lines) if (l.page && l.text.trim()) pages.set(l.page, [...pages.get(l.page) ?? [], l])
  const seen = new Map<string, Line[]>()
  if (pages.size > 1) for (const own of pages.values()) for (const l of new Set([...own.slice(0, 3), ...own.slice(-3)])) { const key = l.text.toLowerCase().replace(/\d+|\s+/g, ' ').trim(); if (key.length > 3) seen.set(key, [...seen.get(key) ?? [], l]) }
  for (const same of seen.values()) if (new Set(same.map(l => l.page)).size >= Math.max(2, pages.size / 2) && !cells(same[0].text).some(c => headOf(c) || /^(?:weeks?|topics?)$/i.test(c))) same.forEach(l => out.add(l))
  return out
}

export function readSyllabus(given: Line[], term?: Pick<Term, 'start_date' | 'end_date'> | null): Found[] {
  const edge = edges(given), lines = given.filter(l => !edge.has(l)).flatMap(spread)
  const out: Found[] = [], once = (kind: FactKind) => out.some(f => f.kind === kind)
  const put = (f: Omit<Found, 'key'>) => { out.push({ ...f, key: `${f.kind}-${out.length}` }) }
  heads(lines, put, once)
  let part: Part | null = null, column = -1, objective: Found | null = null
  const weights: Found[] = [], seen = { topic: new Set<string>(), date: new Set<string>() }
  const isTopic = (raw: string, source: Line) => {
    const text = tidy(raw.split('\v')[0].replace(MARK, '').replace(BULLET, '')).replace(/\s*\((?:continued|cont\.?|cont['’]?d)\)$/i, '')
    if (text.length < 3 || text.length > 160 || !/[A-Za-z]{3}/.test(text) || NOT_TOPIC.test(text) || /%/.test(text) || seen.topic.has(plain(text)) || out.filter(f => f.kind === 'topic').length >= 80) return
    seen.topic.add(plain(text)); put({ kind: 'topic', text, source, on: true })
  }
  for (const source of lines) {
    const raw = source.text; if (!raw.trim()) { objective = null; continue }
    const row = cells(raw), said = headOf(row.filter(Boolean).length === 1 ? raw : row[0].endsWith(':') ? row[0] : raw), colon = raw.match(/^([^:\t]{4,60}):\s*(\S.*)$/), lead = said ? null : colon && !labelOf(colon[1]) ? headOf(colon[1]) : null
    if (said || lead) { part = said ?? lead; column = -1; objective = null; if (said && !/able to/i.test(raw)) continue }
    const dated = dates(raw, row, source)
    if (part === 'grading') weigh(raw, source)
    else if (part === 'topics' && !labelOf(row[0]) && !labelOf(raw.split(':')[0])) {
      if (row.length > 1) {
        const head = row.findIndex(c => /^(?:(?:course|subject|lesson|major|main)\s+)?(?:topics?|contents?|subject matter|lessons?|coverage)(?:\b.{0,30})?$/i.test(tidy(c)))
        if (head >= 0 && row.some((c, k) => k !== head && /week|date|hours|meeting|outcome|activit|assessment|session|time|reference/i.test(c))) { column = head; continue }
        const cell = column >= 0 && row[column] && !WHEN.test(row[column]) ? row[column] : row.find(c => c && !WHEN.test(c) && !/^(?:week|wk)/i.test(c) && ![...c.matchAll(DATE)].some(m => m[0].length >= tidy(c).length - 2))
        if (cell) { const items = cell.split('\v'); if (items.length > 1 && items.every(x => /^\s*(?:\d{1,2}|[IVX]+)[.)]\s/.test(x))) items.forEach(x => isTopic(x, source)); else isTopic(cell, source) }
      } else if (!dated && (MARK.test(raw) || BULLET.test(raw))) isTopic(raw, source)
    } else if (part === 'objectives') {
      const cell = row.find(c => c.split(/\s+/).length >= 4) ?? '', text = tidy(cell.replace(BULLET, '')), fresh = BULLET.test(raw) || row.length > 1
      if (/able to:?\s*$/i.test(raw) || /^(?:at|by|upon) (?:the end|completion)/i.test(text)) { objective = null; continue }
      if (fresh && text && out.filter(f => f.kind === 'objective').length < 40) { put({ kind: 'objective', text: text.slice(0, 400), source, on: true }); objective = out[out.length - 1] }
      else if (!fresh && objective && /^[a-z(,]/.test(raw.trim()) && objective.text.length < 360) objective.text = `${objective.text} ${tidy(raw)}` // a wrapped line
      else if (!fresh) objective = null
    }
  }
  // No heading for the grading: a run of lines that together make 100 is one.
  if (!weights.length) for (let i = 0; i < lines.length && !weights.length; i++) {
    const from = out.length; let j = i; while (j < lines.length && /%/.test(lines[j].text)) weigh(lines[j].text, lines[j++])
    if (weights.length && (weights.length < 2 || Math.abs(weights.reduce((s, w) => s + w.percent!, 0) - 100) > .01)) { weights.length = 0; out.length = from }
  }
  settle(weights)
  return out.filter(f => f.kind !== 'date' || f.date || !out.some(o => o.kind === 'date' && o.date && plain(o.text) === plain(f.text))) // named for a week in the outline, and with its day further down

  /** Names and percentages of one line, whichever comes first. A scale (“97–100%”) or a rule (“at least 75%”) is not a weight. */
  function weigh(raw: string, source: Line) {
    if (/\d\s*(?:[-–—]|to)\s*\d{1,3}(?:\.\d+)?\s*%/i.test(raw)) return
    const marks = [...raw.matchAll(/\(?\s*(\d{1,3}(?:\.\d{1,2})?)\s*(?:%|percent\b)\s*\)?/gi)]; if (!marks.length) return
    const before = /[A-Za-z]{2}/.test(raw.slice(0, marks[0].index))
    marks.forEach((m, k) => {
      const from = m.index, to = from + m[0].length, bit = before ? raw.slice(k ? marks[k - 1].index + marks[k - 1][0].length : 0, from) : raw.slice(to, marks[k + 1]?.index ?? raw.length)
      const name = tidy((before ? bit.split('\t').filter(c => /[A-Za-z]{2}/.test(c)).at(-1) ?? bit : bit.split('\t').find(c => /[A-Za-z]{2}/.test(c)) ?? bit).replace(/[.…_]{3,}/g, ' ').replace(BULLET, '').replace(/^(?:and|plus|&|\+)\s+/i, '').replace(/^.*[.;]\s+(?=[A-Z])/, '')), percent = Number(m[1])
      if (!/[A-Za-z]{2}/.test(name) || name.length > 60 || name.split(' ').length > 8 || percent <= 0 || percent > 100 || /^of\b/i.test(name)) return
      if (/\b(?:total|passing|final (?:grade|rating|average)|perfect|minimum|at least|below|above|less than|more than|absences?|late|deduct\w*|penalt\w*|raw score|equivalent|base)\b/i.test(name)) return
      if (weights.some(w => plain(w.text) === plain(name) && w.percent === percent && w.source === source)) return
      put({ kind: 'weight', text: name.slice(0, 60), percent, source, on: true }); weights.push(out[out.length - 1])
    })
  }

  /** Exams and deadlines: a word that names one, and the day beside it. True when the line gave one. */
  function dates(raw: string, row: string[], source: Line): boolean {
    const flat = raw.replace(/\v/g, ' '), word = EXAM.test(flat) || WORK.test(flat); if (!word) return false
    const day = dayOf(flat, term), has = row.find(c => (EXAM.test(c) || WORK.test(c)) && !/^[^A-Za-z]*$/.test(c)) ?? flat
    if (!day) { // “Week 9, Midterm Examination”: named, but no day
      const text = tidy(has.replace(MARK, '').replace(BULLET, '')), week = flat.match(/\b(?:weeks?|wks?)\.?\s*(\d{1,2}(?:\s*[-–]\s*\d{1,2})?)/i)?.[1] ?? (part === 'topics' ? row.find(c => /^\d{1,2}(?:\s*[-–]\s*\d{1,2})?$/.test(c)) : undefined)
      if (!week || !NOT_TOPIC.test(text) || !EXAM.test(text) || seen.date.has(plain(text))) return false
      seen.date.add(plain(text)); put({ kind: 'date', text, date: null, what: 'exam', source, note: `Week ${week}, no day in the document`, on: false }); return true
    }
    const own = has === flat ? null : tidy(has.replace(DATE, ' ')), around = tidy(flat.slice(0, day.at).replace(MARK, '').replace(BULLET, '').replace(/\b(?:on|due(?: on)?|is|by|date|before)\s*[:–-]?\s*$/i, '')) || tidy(flat.slice(day.end))
    const text = tidy((own && /[A-Za-z]{3}/.test(own) ? own : around).replace(MARK, '').replace(BULLET, '').replace(/\s*\(\s*\)|\s*,\s*$/g, '')).slice(0, 120)
    if (!/[A-Za-z]{3}/.test(text) || text.split(' ').length > 12) return false
    const exam = EXAM.test(text) && !/\b(?:deadline|due|submi)/i.test(text) || (EXAM.test(flat) && !WORK.test(flat)), rest = flat.slice(day.end), hours = /:|[ap]\.?m/i.test(rest) ? parseTimes(rest) : null
    const key = `${plain(text)}${day.date ?? ''}`; if (seen.date.has(key)) return true; seen.date.add(key)
    put({ kind: 'date', text, date: day.date, what: exam ? 'exam' : 'deadline', ...(exam ? hours ? { start: hours.start, end: hours.end } : {} : { type: typeOf(text) }), source, ...(day.note && { note: day.note }), on: !!day.date }); return true
  }
}

/** The head of the document: labels with their values, side by side, in one cell, or on the next line. */
function heads(lines: Line[], put: (f: Omit<Found, 'key'>) => void, once: (k: FactKind) => boolean) {
  let room: string | null = null
  const meets: { value: string; source: Line }[] = []
  const take = (kind: ReturnType<typeof labelOf>, given: string, source: Line) => {
    const value = tidy(given.replace(/\v/g, ' ')); if (!value || labelOf(value)) return
    if (kind === 'code' || kind === 'name') {
      const m = value.match(/^([A-Z][A-Za-z]{1,9}(?:[ -][A-Z]{2,4})?[ -]?\d{1,4}[A-Z]{0,2})\b[\s:–—-]*(.*)$/), name = m ? tidy(m[2]) : value
      if (m && !once('code')) put({ kind: 'code', text: m[1].slice(0, 30), source, on: true })
      else if (!m && kind === 'code' && !once('code') && value.length <= 20 && /\d/.test(value)) return put({ kind: 'code', text: value, source, on: true })
      if ((kind === 'name' || m) && /[A-Za-z]{3}/.test(name) && !once('name') && !(kind === 'code' && !m)) put({ kind: 'name', text: name.slice(0, 120), source, on: true })
    } else if (kind === 'units' && !once('units')) {
      const all = [...value.matchAll(/\d+(?:\.\d+)?/g)].map(x => Number(x[0])), n = all[0]
      if (n === undefined || n > 30) return
      const split = all.length > 1 && /lec/i.test(value) && !/^\D*\d+(?:\.\d+)?\s*(?:units?)?\s*[(:]/i.test(value)
      put({ kind: 'units', text: String(n), units: n, source, on: !split, ...(split && { note: 'The line names units for lecture and laboratory' }) })
    } else if (kind === 'professor' && !once('professor')) {
      const who = tidy(value.replace(/\S+@\S+.*$/, '').replace(/\(?\+?\d[\d ()-]{6,}.*$/, '')); if (/[A-Za-z]{3}/.test(who) && who.length <= 120) put({ kind: 'professor', text: who, source, on: true })
    } else if (kind === 'term' && !once('term') && value.length <= 80) put({ kind: 'term', text: value, source, on: true })
    else if (kind === 'room') room ??= value.slice(0, 60)
    else if (kind === 'class') meets.push({ value: given.replace(/\v/g, '; '), source })
  }
  lines.forEach((l, i) => {
    const row = l.text.split('\t')
    for (let k = 0; k < row.length; k++) {
      const kind = labelOf(row[k]), pair = row[k].match(/^\s*([^:]{2,45}?)\s*[:–—]\s*(\S.*)$/)
      if (kind) { const next = row.slice(k + 1).find(c => tidy(c)); if (next) take(kind, next, l); else if (/:\s*$/.test(row[k]) && lines[i + 1] && !/:\s*$/.test(lines[i + 1].text)) take(kind, lines[i + 1].text.split('\t')[0], lines[i + 1]) }
      else if (pair && labelOf(pair[1])) take(labelOf(pair[1]), pair[2], l)
    }
    // A title that begins with its code stands alone near the top: “CE 411: Structural Theory”.
    if (i < 12 && !once('code')) { const m = l.text.match(/^\s*([A-Z]{2,8}[ -]?\d{2,4}[A-Z]{0,2})\s*[:–—-]\s*([A-Z][^\t:]{4,100})$/); if (m) take('name', l.text, l) }
  })
  const seen = new Set<string>()
  /** “F 8:00 AM - 11:00 AM, Soils Lab”: what stands behind the times, when it sounds like a place. */
  const place = (bit: string) => { const t = tidy((bit.split(/\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?|nn)?\s*(?:[-–—]|to)\s*\d{1,2}(?::\d{2})?\s*(?:[ap]\.?m\.?|nn)?/i)[1] ?? '').replace(/[()]/g, ' ')); return t.length <= 40 && /\b(?:rooms?|rm|lab(?:oratory)?|hall|b(?:ui)?ld(?:in)?g|gym(?:nasium)?|online|auditorium|cent(?:er|re)|studio|annex|floor)\b/i.test(t) ? t : null }
  for (const { value, source } of meets) for (const bit of value.split(/;|\s\/\s|\band\b(?=\s*(?:[MTWFS]|mon|tue|wed|thu|fri|sat)[a-z]*\s*,?\s*\d)/i)) for (const m of parseSchedule(`ZZ 100\t${bit.trim()}`).subjects[0]?.meetings ?? []) {
    const key = `${m.days}${m.start}`; if (seen.has(key)) continue; seen.add(key)
    const guessed = /\d/.test(bit) && parseTimes(bit)?.guessed
    put({ kind: 'class', text: '', days: m.days, start: m.start, end: m.end, room: m.room ?? place(bit) ?? room, source, on: true, ...(guessed && { note: `No AM or PM in the document. It was read as ${clock(minutesOf(m.start))} to ${clock(minutesOf(m.end))}` }) })
  }
}

/** Parts of a part: “Class standing 60%” made of quizzes and plates counts once. */
function settle(all: Found[]) {
  const sum = () => all.reduce((s, w) => s + (w.on ? w.percent! : 0), 0), near = (a: number, b: number) => Math.abs(a - b) < .01
  if (near(sum(), 100) || all.length < 3) return
  const over = (goal: (w: Found) => number, drop: (parent: Found, children: Found[]) => void) => {
    for (let i = 0; i < all.length; i++) for (let j = i + 1, s = 0; j < all.length; j++) { s += all[j].percent!; if (j - i > 1 && near(s, goal(all[i]))) { drop(all[i], all.slice(i + 1, j + 1)); i = j; break } if (s > goal(all[i])) break }
  }
  const reset = () => all.forEach(w => { w.on = true; delete w.note })
  over(w => w.percent!, (p, kids) => { p.on = false; p.note = `Made of ${kids.map(k => k.text).join(', ')}` }); if (near(sum(), 100)) return
  reset()
  over(() => 100, (p, kids) => kids.forEach(k => { k.on = false; k.note = `A part of ${p.text}` })); if (!near(sum(), 100)) reset()
}

// ------------------------------------------------------------------ what LifeOS has already

export interface Have { subject: Subject | null; categories: GradingCategory[]; topics: StudyTopic[]; events: CalendarEvent[]; tasks: Task[]; day: (iso: string) => ISODate; time: (iso: string) => string }
/** The record a fact is already in, if any, so saving a syllabus twice adds nothing. */
export function already(f: Found, h: Have): { table: string; id: string } | null {
  const s = h.subject, hit = (table: string, r?: { id: string } | null | false) => (r ? { table, id: r.id } : null)
  switch (f.kind) {
    case 'name': return hit('subjects', s && plain(s.name) === plain(f.text) && s)
    case 'code': return hit('subjects', s && plain(s.code) === plain(f.text) && s)
    case 'professor': return hit('subjects', s && plain(s.professor) === plain(f.text) && s)
    case 'units': return hit('subjects', s && s.units === f.units && s)
    case 'term': return null
    case 'objective': return hit('subjects', s && (s.objectives ?? '').split('\n').some(o => plain(o) === plain(f.text)) && s)
    case 'weight': return hit('grading_categories', h.categories.find(c => plain(c.name) === plain(f.text) && Number(c.weight) === f.percent))
    case 'topic': return hit('study_topics', h.topics.find(t => plain(t.title) === plain(f.text)))
    case 'class': return hit('events', h.events.find(e => e.kind === 'class' && e.start_at && h.time(e.start_at) === f.start && JSON.stringify([...(e.recurrence?.byWeekday ?? [])].sort()) === JSON.stringify([...f.days!].sort())))
    case 'date': return f.what === 'exam' ? hit('events', h.events.find(e => e.kind === 'exam' && f.date && (e.start_date ?? (e.start_at && h.day(e.start_at))) === f.date))
      : hit('tasks', h.tasks.find(t => plain(t.title) === plain(f.text) && (t.due_date ?? (t.due_at && h.day(t.due_at))) === f.date))
  }
}

/** What the document did not say, in words. */
export function missing(found: Found[]): string[] {
  const has = (k: FactKind) => found.some(f => f.kind === k)
  return ([['name', 'the name of the course'], ['professor', 'an instructor'], ['class', 'class times'], ['weight', 'grading weights'], ['topic', 'topics'], ['objective', 'learning objectives'], ['date', 'exam days or deadlines']] as const).filter(([k]) => !has(k)).map(x => x[1])
}

/** A quote stands in the document when its words do, whatever the spacing. */
export function standsIn(lines: Line[], quote: string): Line | null {
  const q = plain(quote); if (q.length < 4) return null
  return lines.find(l => plain(l.text).includes(q)) ?? lines.find((l, i) => lines[i + 1] && plain(l.text + lines[i + 1].text).includes(q)) ?? null
}
