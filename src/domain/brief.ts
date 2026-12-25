// The sentence at the top of Now, built only from facts on the page. Every clause has a rule and a test; nothing is generated text.
import { diffDays, formatDate, formatTime, localDate, localMinutes, minutesLabel, relativeDay } from './dates'
import type { CalItem } from './calendar'
import { needed, nextAction, reasons, type DayLoad, type PlanSettings } from './plan'
import type { ISODate, Task } from './types'

export interface Brief {
  /** The fact that matters most now, shown marked. */
  mark: string
  /** The rest of the sentence. */
  rest: string
  /** What the free time is enough for, or how the day adds up. */
  line: string
  /** The task `line` speaks about. */
  task: Task | null
  why: string[]
}

const clause = (s: string) => s[0].toLowerCase() + s.slice(1)
/** A very long title would bury the fact; the full one is in the list below. */
const cut = (s: string) => (s.length > 64 ? `${s.slice(0, 62).trimEnd()}…` : s)
const takes = (t: Task, s: PlanSettings, pace: number) => (t.estimate_min && pace !== 1 ? needed(t, 0, pace) : t.estimate_min ?? s.default_estimate)
const about = (t: Task, s: PlanSettings, pace: number) => (t.estimate_min ? `${minutesLabel(takes(t, s, pace))}${takes(t, s, pace) === t.estimate_min ? '' : ' at your pace'}` : `about ${minutesLabel(s.default_estimate)}, assumed`)

export function brief({ tasks, items, now, tz, settings, load, tomorrow, pace = 1 }: {
  tasks: Task[]; items: CalItem[]; now: Date; tz: string; settings: PlanSettings; load: DayLoad
  /** First fixed item of the next day, for the evening. */
  tomorrow?: CalItem
  /** How much longer work usually takes than estimated, as used for the suggested times. */
  pace?: number
}): Brief {
  const today = localDate(now, tz), at = localMinutes(now, tz), ms = +now
  const timed = items.filter(i => !i.allDay && i.start && i.end && !i.done && !i.free && i.kind !== 'deadline').sort((a, b) => a.start!.localeCompare(b.start!))
  const current = timed.find(i => +new Date(i.start!) <= ms && +new Date(i.end!) > ms && i.kind !== 'block')
  const next = timed.find(i => +new Date(i.start!) > ms && localDate(i.start!, tz) === today)
  const allDay = items.filter(i => i.allDay && i.kind !== 'deadline' && !i.done && !i.free)
  const pick = nextAction(tasks, items, now, tz, settings.default_estimate, pace)
  const task = pick?.task ?? null, why = pick?.why ?? []

  if (current) {
    const free = next ? Math.max(0, Math.round((+new Date(next.start!) - +new Date(current.end!)) / 60_000)) : null
    return { mark: `Until ${formatTime(current.end!, tz)}`, rest: `: ${cut(current.title)}.`, task: null, why: [],
      line: next ? (free ? `Then ${minutesLabel(free)} free before ${cut(next.title)}.` : `${cut(next.title)} follows straight after.`) : task ? `Then the day is free. “${cut(task.title)}” is first on your list.` : 'The day is free after that.' }
  }
  const block = timed.find(i => i.kind === 'block' && +new Date(i.start!) <= ms && +new Date(i.end!) > ms)
  if (block) return { mark: `Until ${formatTime(block.end!, tz)}`, rest: `: ${cut(block.title)}.`, task, why, line: next ? `${cut(next.title)} starts at ${formatTime(next.start!, tz)}.` : 'The day is free after that.' }

  if (at >= settings.plan_end && !next) {
    const first = tomorrow?.start && `Tomorrow starts with ${cut(tomorrow.title)} at ${formatTime(tomorrow.start, tz)}.`
    return { mark: 'Your planning hours', rest: ' are over.', task: null, why: [], line: first || 'No classes or events tomorrow.' }
  }
  const gap = next ? Math.round((+new Date(next.start!) - ms) / 60_000) : null
  const head = next ? { mark: minutesLabel(gap!), rest: ` until ${cut(next.title)}.` } : allDay.length ? { mark: 'All day', rest: `: ${cut(allDay[0].title)}${allDay.length > 1 ? ` and ${allDay.length - 1} more` : ''}.` }
    : { mark: 'No more classes or events', rest: ' today.' }
  if (!next && !allDay.length && !timed.some(i => i.kind !== 'block')) head.mark = 'No classes or events'
  if (at >= settings.plan_end) return { ...head, task: null, why: [], line: 'Your planning hours are over.' }
  if (!task) return { ...head, task: null, why: [], line: 'Nothing is planned yet.' }

  const minutes = takes(task, settings, pace)
  const reason = reasons(task, today, now, tz)[0]
  const facts = [reason && clause(reason), about(task, settings, pace)].filter(Boolean).join(', ')
  const line = next?.kind === 'block' && next.sourceId === task.id ? `You planned it for ${formatTime(next.start!, tz)}: ${facts}.`
    : gap !== null && minutes > gap ? `“${cut(task.title)}” is first on your list. It needs ${minutesLabel(minutes)}${task.estimate_min ? (minutes === task.estimate_min ? '' : ' at your pace') : ', assumed'}, so start it after ${cut(next!.title)}${reason ? `: ${clause(reason)}` : ''}.`
    : gap !== null ? `“${cut(task.title)}” fits before it: ${facts}.`
    : load.over > 0 ? `“${cut(task.title)}” is first: ${facts}. The list is ${minutesLabel(load.over)} longer than the time left.`
    : `“${cut(task.title)}” is first: ${facts}.`
  return { ...head, task, why, line }
}

const dayName = (d: ISODate, today: ISODate) => { const n = diffDays(today, d); return n >= 0 && n < 7 ? relativeDay(d, today) : formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' }) }

/** The headline over the two weeks: before, marked, after. `moved` = how many moves are being previewed; null = none asked for. */
export function loadSentence(lines: { day: ISODate; total: number; over: number }[], today: ISODate, moved: number | null): [string, string, string] {
  const worst = [...lines].sort((a, b) => b.over - a.over || a.day.localeCompare(b.day))[0], weeks = lines[0]?.day === today ? 'the next two weeks' : 'these two weeks'
  if (worst?.over) return [`${dayName(worst.day, today)} ${moved ? 'would still be' : 'is'} `, minutesLabel(worst.over), ' too full.']
  if (moved) return ['', 'Every day', ' fits now.']
  return lines.some(l => l.total) ? ['', 'Every day', ` in ${weeks} fits.`] : [`${weeks[0].toUpperCase()}${weeks.slice(1)} are `, 'open', '.']
}
