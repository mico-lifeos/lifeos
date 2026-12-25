// Questions LifeOS answers from its own records, without any AI: the same question gives the same answer, and each answer says where it comes from.
import { addDays, clock, clockRange, formatDate, localDate, long, minutesLabel } from './dates'
import { lower, type TaskView, type View } from './view'

export type Question = 'today' | 'now' | 'missing' | 'changed' | 'week' | 'free' | 'tomorrow' | 'why'
export interface Line { title: string; when: string; why?: string; path?: string; late?: boolean; /** The original at its source, and the source by its name. */ url?: string; from?: string }
export interface Answer { id: Question; head: string; lines: Line[]; source: string }
export const QUESTIONS: Record<Question, string> = {
  today: 'How does today look?', now: 'What should I do now?', missing: 'What is late or missing?', changed: 'What changed since yesterday?', week: 'What is due in the next seven days?', free: 'When am I free?', tomorrow: 'What should I prepare for tomorrow?', why: 'Why is this first?',
}
const MATCH: [Question, RegExp][] = [
  ['why', /^why\b/], ['tomorrow', /\btomorrow\b/], ['changed', /\bchanged?\b|\bnew since\b|\bwhat(?:'|’)?s new\b|\bwhat is new\b/], ['missing', /\bmissing\b|\blate\b|\boverdue\b|\bbehind\b|\bforg[eo]t/],
  ['free', /\bfree\b|\btime (?:do i|have i|left)\b|\broom\b|\bstudy time\b|\bwhen can i\b/], ['week', /\bweek\b|\bdue\b|\bdeadlines?\b|\bcoming up\b|\bupcoming\b/], ['now', /\bnow\b|\bfirst\b|\bfocus\b|\bnext\b|\bshould i\b|\bstart with\b/], ['today', /\btoday\b|\bmy day\b|\bschedule\b/],
]
const ASKS = /^(?:what|when|which|why|how|where|who|am|do|did|does|is|are|can|could|should|will|show me|tell me|explain)\b/i
/** A line that asks something. `id` is null when only an assistant could answer it. */
export function asks(text: string): { id: Question | null; label: string } | null {
  const t = text.trim().toLowerCase()
  if (t.length < 5 || !(ASKS.test(t) || t.endsWith('?')) || !(t.endsWith('?') || t.split(/\s+/).length > 2)) return null
  const id = MATCH.find(([, re]) => re.test(t))?.[0] ?? null
  return { id, label: id ? QUESTIONS[id] : text.trim() }
}

const n = (k: number, one: string, many = `${one}s`) => `${k === 0 ? 'No' : k} ${k === 1 ? one : many}`
const path = (t: TaskView) => `/today?task=${t.id}`
const line = (t: TaskView, why?: string): Line => ({ title: t.title, when: t.dueText, late: t.late, path: path(t), why })
const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1)

export function answer(id: Question, v: View): Answer {
  const source = `From your tasks, classes and calendar in LifeOS, read at ${clock(v.minute)}.`, say = (head: string, lines: Line[]): Answer => ({ id, head, lines, source })
  const open = v.open(), day = (d: string) => v.day(d).items.filter(i => !i.done && !i.free && !i.past).map((i): Line => ({ title: i.title, when: clockRange(i.start, i.end), why: i.place || undefined, path: i.task ? `/today?task=${i.id}` : undefined }))
  switch (id) {
    case 'now': case 'why': {
      const m = v.moment()
      if (!m.task) return say(m.current ? `${m.current.title} until ${clock(m.current.end)}. No open work needs you now.` : 'No open work needs you now.', [])
      const why = m.why.length ? `${cap(m.why.join(', '))}.` : 'It is the most pressing open work.'
      return say(id === 'why' ? `${m.task.title} comes first.` : m.current ? `${m.current.title} until ${clock(m.current.end)}. After that, ${m.task.title}.` : `Start with ${m.task.title}.`, [line(m.task, `${why} It takes ${m.task.takes}.${m.kind === 'gap' && m.next ? ` There are ${long(m.minutes)} before ${m.next.title}${m.fits ? ', so it fits' : ', so it will not fit whole'}.` : ''}`)])
    }
    case 'today': {
      const items = day(v.D0), d = v.day(), left = d.load.free
      return say(`${n(items.length, 'thing')} still ${items.length === 1 ? 'has' : 'have'} a time today. ${left ? `${long(left)} ${left === 1 ? 'is' : 'are'} free` : 'No time is free'}${d.load.demand ? `, and open work for today needs ${minutesLabel(d.load.demand)}` : ''}.`, [...items, ...d.loose.map(t => line(t))])
    }
    case 'missing': {
      const late = open.filter(t => t.late)
      return say(late.length ? `${n(late.length, 'task')} ${late.length === 1 ? 'is' : 'are'} late.` : 'Nothing is late.', late.map(t => line(t)))
    }
    case 'week': {
      const end = addDays(v.D0, 7), due = open.filter(t => t.due && !t.late && t.due <= end).sort((a, b) => a.due!.localeCompare(b.due!) || (a.dueTime ?? 1440) - (b.dueTime ?? 1440))
      return say(`${n(due.length, 'deadline')} in the next seven days.`, due.map(t => line(t)))
    }
    case 'free': {
      const days = Array.from({ length: 7 }, (_, i) => v.day(addDays(v.D0, i))), lines = days.flatMap(d => (d.gaps.length ? [{ title: v.dayName(d.iso), when: `${minutesLabel(d.load.free)} free`, why: d.gaps.filter(g => g.end - g.start >= 30).slice(0, 4).map(g => clockRange(g.start, g.end)).join(', ') || undefined }] : []))
      return say(days[0].load.free >= 30 ? `${cap(long(days[0].load.free))} free today.` : 'Nothing worth using is free today.', lines)
    }
    case 'tomorrow': {
      const d1 = addDays(v.D0, 1), items = day(d1), due = open.filter(t => t.due === d1), first = items[0]
      return say(first ? `Tomorrow starts with ${first.title}, ${first.when}.` : 'Nothing has a time tomorrow.', [...items, ...due.map(t => line(t)), ...v.day(d1).loose.filter(t => t.due !== d1).map(t => line(t))])
    }
    case 'changed': {
      const since = addDays(v.D0, -1), at = (iso: string) => localDate(iso, v.tz)
      const made = v.db.tasks.filter(t => !t.parent_id && at(t.created_at) >= since && !t.completed_at), done = v.db.tasks.filter(t => !t.parent_id && t.status === 'completed' && t.completed_at && at(t.completed_at) >= since), events = v.db.events.filter(e => at(e.created_at) >= since)
      return say(`Since ${formatDate(since, { weekday: 'long' })}: ${lower(n(made.length, 'new task'))}, ${lower(n(events.length, 'new event'))}, ${lower(n(done.length, 'task'))} finished.`.replace(/: No/, ': no').replace(/, No/g, ', no'),
        [...made.map(t => line(v.taskView(t), 'New')), ...events.map((e): Line => ({ title: e.title, when: 'New in the calendar' })), ...done.map((t): Line => ({ title: t.title, when: 'Finished', path: `/today?task=${t.id}` }))])
    }
  }
}
