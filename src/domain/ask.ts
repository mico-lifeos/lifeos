// Questions LifeOS answers from its own records, without any AI: the same question gives the same answer, and each answer says where it comes from.
import { duties, newsSince, type Outer } from './briefing'
import { addDays, clock, clockRange, formatDate, formatTime, localDate, long, minutesLabel, zoned } from './dates'
import { SOURCE, daysOf, freshness, isDone, present, visible } from './sources'
import { lower, type TaskView, type View } from './view'
import { cut } from './words'

export type Question = 'today' | 'now' | 'missing' | 'changed' | 'week' | 'free' | 'tomorrow' | 'why' | 'original'
export interface Line { title: string; when: string; why?: string; path?: string; late?: boolean; /** The original at its source, and the source by its name. */ url?: string; from?: string }
export interface Answer { id: Question; head: string; lines: Line[]; source: string }
export const QUESTIONS: Record<Question, string> = {
  today: 'How does today look?', now: 'What should I do now?', missing: 'What is late or missing?', changed: 'What changed since yesterday?', week: 'What is due in the next seven days?', free: 'When am I free?', tomorrow: 'What should I prepare for tomorrow?', why: 'Why is this first?', original: 'Where is the original?',
}
const MATCH: [Question, RegExp][] = [
  ['why', /^why\b/], ['original', /\boriginal\b|\b(?:open|link|source)\b.*\b(?:assignment|event|classroom|calendar)\b|\bshow me the (?:assignment|event)\b/], ['tomorrow', /\btomorrow\b/], ['changed', /\bchanged?\b|\bnew since\b|\bwhat(?:'|’)?s new\b|\bwhat is new\b/], ['missing', /\bmissing\b|\blate\b|\boverdue\b|\bbehind\b|\bforg[eo]t/],
  ['free', /\bfree\b|\btime (?:do i|have i|left)\b|\broom\b|\bstudy time\b|\bwhen can i\b/], ['week', /\bweek\b|\bdue\b|\bdeadlines?\b|\bcoming up\b|\bupcoming\b/], ['now', /\bnow\b|\bfirst\b|\bfocus\b|\bnext\b|\bshould i\b|\bstart with\b/], ['today', /\btoday\b|\bmy day\b|\bschedule\b/],
]
// “Do the laundry tomorrow” and “Will signing on Friday” are things to do: such a word asks only when someone or something follows it.
const ASKS = /^(?:(?:what|when|which|why|how|where|who|am|did|does|is|are|could|should|show me|tell me)\b|(?:do|will|can) (?:i|we|you|they|he|she|it|there|this|these|everything|anything)\b|explain (?:why|what|how)\b)/i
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

const SMALL = new Set(['show', 'open', 'original', 'assignment', 'event', 'link', 'source', 'classroom', 'google', 'calendar', 'where', 'what', 'from', 'with', 'this', 'that', 'the', 'for', 'and'])

/** `out`: what is known from Google Calendar and Classroom. `text`: the question as it was typed, where it may name a thing. */
export function answer(id: Question, v: View, out: Outer = { items: [], states: [] }, text = ''): Answer {
  const age = freshness(out.states, v.now, v.tz), blind = age.blind.join(' and '), known = age.sure ? '' : ' that LifeOS knows of'
  const source = [`From your tasks, classes and calendar in LifeOS, read at ${clock(v.minute)}.`, ...age.sources.map(h => h.text)].join(' '), say = (head: string, lines: Line[]): Answer => ({ id, head, lines, source })
  const day = (d: string) => v.day(d).items.filter(i => !i.done && !i.free && !i.past).map((i): Line => ({ title: i.title, when: clockRange(i.start, i.end), why: i.place || undefined, path: i.task ? `/today?task=${i.id}` : undefined, url: i.item?.url, from: i.item?.from }))
  switch (id) {
    case 'now': case 'why': {
      const m = v.moment()
      if (!m.task) return say(m.current ? `${m.current.title} until ${clock(m.current.end)}. No open work needs you now.` : 'No open work needs you now.', [])
      const why = m.why.length ? `${cap(m.why.join(', '))}.` : 'It is the most pressing open work.'
      return say(id === 'why' ? `${m.task.title} comes first.` : m.current ? `${m.current.title} until ${clock(m.current.end)}. After that, ${m.task.title}.` : `Start with ${m.task.title}.`, [line(m.task, `${why} It takes ${m.task.takes}.${m.kind === 'gap' && m.next ? ` There are ${long(m.minutes)} before ${m.next.title}${m.fits ? ', so it fits' : ', so it will not fit whole'}.` : ''}`)])
    }
    case 'today': {
      const items = day(v.D0), d = v.day(), left = d.load.free
      return say(`${items.length ? `${n(items.length, 'thing')} still ${items.length === 1 ? 'has' : 'have'}` : 'Nothing more has'} a time today. ${left ? `${long(left)} ${left === 1 ? 'is' : 'are'} free` : 'No time is free'}${d.load.demand ? `, and open work for today needs ${minutesLabel(d.load.demand)}` : ''}.`, [...items, ...d.loose.map(t => line(t))])
    }
    case 'missing': {
      const { all } = duties(v, out), late = all.filter(d => d.late), unclear = all.filter(d => d.unclear), own = late.every(d => d.task)
      const head = late.length ? `${own ? n(late.length, 'task') : n(late.length, 'piece of work', 'pieces of work')} ${late.length === 1 ? 'is' : 'are'} late` : `Nothing${known} is late`
      return say(`${head}${blind ? `, but ${blind} ${age.blind.length === 1 ? 'is' : 'are'} not up to date` : unclear.length ? `, and for ${unclear.length === 1 ? 'one' : unclear.length} it is not known` : ''}.`, [...late, ...unclear].map(d => d.line))
    }
    case 'week': {
      const end = addDays(v.D0, 7), due = duties(v, out).all.filter(d => d.day && !d.late && !d.handed && d.by >= +v.now && d.day <= end)
      return say(`${n(due.length, 'deadline')}${due.length ? '' : known} in the next seven days${blind ? `; ${blind} ${age.blind.length === 1 ? 'is' : 'are'} not up to date` : ''}.`, due.map(d => d.line))
    }
    case 'free': {
      const days = Array.from({ length: 7 }, (_, i) => v.day(addDays(v.D0, i))), lines = days.flatMap(d => (d.gaps.length ? [{ title: v.dayName(d.iso), when: `${minutesLabel(d.load.free)} free`, why: d.gaps.filter(g => g.end - g.start >= 30).slice(0, 4).map(g => clockRange(g.start, g.end)).join(', ') || undefined }] : []))
      return say(days[0].load.free >= 30 ? `${cap(long(days[0].load.free))} free today.` : 'Nothing worth using is free today.', lines)
    }
    case 'tomorrow': {
      const d1 = addDays(v.D0, 1), items = day(d1), due = duties(v, out).all.filter(d => d.day === d1 && !d.handed), first = items[0]
      return say(first ? `Tomorrow starts with ${first.title}, ${first.when}.` : 'Nothing has a time tomorrow.', [...items, ...due.map(d => d.line), ...v.day(d1).loose.filter(t => !due.some(d => d.task?.id === t.id)).map(t => line(t))])
    }
    case 'changed': {
      const since = addDays(v.D0, -1), at = (iso: string) => localDate(iso, v.tz)
      const made = v.db.tasks.filter(t => !t.parent_id && at(t.created_at) >= since && !t.completed_at), done = v.db.tasks.filter(t => !t.parent_id && t.status === 'completed' && t.completed_at && at(t.completed_at) >= since), events = v.db.events.filter(e => at(e.created_at) >= since)
      const from = Date.parse(zoned(since, '00:00', v.tz)), { work, events: moved } = newsSince(v, duties(v, out, from), from), outer = [...work, ...moved].map(x => ({ ...x.line, why: x.line.why && cap(x.line.why) }))
      return say(`Since ${formatDate(since, { weekday: 'long' })}: ${lower(n(made.length, 'new task'))}, ${lower(n(events.length, 'new event'))}, ${lower(n(done.length, 'task'))} finished${outer.length ? `, ${n(outer.length, 'change')} from outside` : ''}.`.replace(/: No/, ': no').replace(/, No/g, ', no'),
        [...outer, ...made.map(t => line(v.taskView(t), 'New')), ...events.map((e): Line => ({ title: e.title, when: 'New in the calendar' })), ...done.map((t): Line => ({ title: t.title, when: 'Finished', path: `/today?task=${t.id}` }))])
    }
    case 'original': {
      const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !SMALL.has(w)), t0 = +v.now, when = (i: typeof all[number]) => Date.parse(i.due_at ?? i.start_at ?? zoned(daysOf(i, v.tz)?.[0] ?? '9999-12-30', '23:59', v.tz))
      const all = visible(out.items, out.states).filter(i => present(i) && i.url && !(i.kind === 'work' && isDone(i.status))), of = (i: typeof all[number]) => { const has = i.title.toLowerCase().split(/[^a-z0-9]+/); return words.filter(w => has.includes(w)).length }
      const most = Math.max(0, ...all.map(of)), hits = (most ? all.filter(i => of(i) === most) : all.filter(i => when(i) >= t0)).sort((a, b) => when(a) - when(b)).slice(0, 5)
      const lines = hits.map((i): Line => { const d = daysOf(i, v.tz)?.[0], at = i.due_at ?? i.start_at; return { title: cut(i.title), when: d ? `${i.kind === 'work' ? 'due ' : ''}${lower(v.dayName(d))}${at ? `, ${formatTime(at, v.tz)}` : ''}` : 'no deadline given', url: i.url!, from: SOURCE[i.source] } })
      return say(!lines.length ? 'LifeOS knows no assignment or event with a link to its original.' : most ? `The original is in ${lines[0].from}.` : 'These come next, each with its original.', lines)
    }
  }
}
