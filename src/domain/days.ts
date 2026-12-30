// Finds the day a text names. Apart from the syllabus reader, because pasted lists need it on every page and the reader only in Study.
import { isISODate, makeDate } from './dates'
import type { ISODate, Term } from './types'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?'
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?', TO = `(?:\\s*(?:[-–—]|to|and|&)\\s*(?:${MONTH}\\s*)?\\d{1,2}(?:st|nd|rd|th)?)?`
/** Every way a day is written, for looking it up or cutting it out. */
export const DATE = new RegExp([`\\b${MONTH}\\s+${DAY}(?!\\s*%|\\d)${TO}(?:\\s*,?\\s*(20\\d{2}))?`, `\\b${DAY}\\s*(?:of\\s+)?${MONTH}(?![a-z])(?:\\s*,?\\s*(20\\d{2}))?`, '\\b(20\\d{2})-(\\d{1,2})-(\\d{1,2})\\b', '\\b(\\d{1,2})[/.](\\d{1,2})[/.](20\\d{2}|\\d{2})\\b'].join('|'), 'gi')
const month = (s: string) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1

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
