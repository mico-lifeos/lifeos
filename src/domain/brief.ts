// The headline over the two weeks. Every clause has a rule and a test; nothing is generated text.
import { diffDays, formatDate, minutesLabel, relativeDay } from './dates'
import type { ISODate } from './types'

const dayName = (d: ISODate, today: ISODate) => { const n = diffDays(today, d); return n >= 0 && n < 7 ? relativeDay(d, today) : formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' }) }

/** The headline over the two weeks: before, marked, after. `moved` = how many moves are being previewed; null = none asked for. */
export function loadSentence(lines: { day: ISODate; total: number; over: number }[], today: ISODate, moved: number | null): [string, string, string] {
  const worst = [...lines].sort((a, b) => b.over - a.over || a.day.localeCompare(b.day))[0], weeks = lines[0]?.day === today ? 'the next two weeks' : 'these two weeks'
  if (worst?.over) return [`${dayName(worst.day, today)} ${moved ? 'would still be' : 'is'} `, minutesLabel(worst.over), ' too full.']
  if (moved) return ['', 'Every day', ' fits now.']
  return lines.some(l => l.total) ? ['', 'Every day', ` in ${weeks} fits.`] : [`${weeks[0].toUpperCase()}${weeks.slice(1)} are `, 'open', '.']
}
