// Questions LifeOS answers from its own records, without any AI: the same question gives the same answer, and each answer says where it comes from.
import { duties, lateSaid, newsSince, testsSaid, type Outer } from './briefing'
import { nameOf, type CalItem } from './calendar'
import { parseCapture } from './capture'
import { addDays, clock, clockRange, formatDate, formatTime, localDate, long, minutesLabel, zoned } from './dates'
import { SOURCE, daysOf, freshness, isDone, present, visible } from './sources'
import type { ISODate } from './types'
import { hoursOf, lower, type ItemView, type TaskView, type View } from './view'
import { because, cap, cut } from './words'

export type Question = 'today' | 'now' | 'missing' | 'changed' | 'week' | 'free' | 'tomorrow' | 'why' | 'original' | 'next' | 'day'
export interface Line { title: string; when: string; why?: string; path?: string; late?: boolean; /** The original at its source, and the source by its name. */ url?: string; from?: string }
export interface Answer { id: Question | null; head: string; lines: Line[]; source: string }
export const QUESTIONS: Record<Question, string> = {
  today: 'How does today look?', now: 'What should I do now?', missing: 'What is late or missing?', changed: 'What changed since yesterday?', week: 'What is due in the next seven days?', free: 'When am I free?', tomorrow: 'What should I prepare for tomorrow?', why: 'Why is this first?', original: 'Where is the original?',
  next: 'When is my next class or exam?', day: 'What does that day hold?',
}
/** Said when no rule here fits the question and no assistant is there to ask. */
export const UNKNOWN: Answer = { id: null, head: 'LifeOS cannot answer that by itself.', lines: [], source: 'It answers from your own records: how today or another day looks, what to do now and why, your next class or exam, what is due, late or new, and when you are free.' }

const TEST = /\b(?:exam(?:ination)?s?|quiz(?:zes)?|midterms?|prelims?|tests?|recitations?|finals?(?! (?:deadline|project|report|paper|plate|draft|output)))\b/
const HELD = /\b(?:class(?:es)?|lectures?|labs?|laborator(?:y|ies)|meetings?|events?|appointments?)\b/
const DUE = /\b(?:due|deadlines?|hand in|submit|turn in)\b/
const DAY = /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.? \d{1,2}(?:st|nd|rd|th)?|(?:on|by|due|before|until|for) (?:1[0-2]|0?[1-9])\/(?:3[01]|[12]\d|0?[1-9]))\b/
const both = (a: RegExp, b: RegExp) => ({ test: (t: string) => a.test(t) && b.test(t) }), PLACED = new RegExp(`${TEST.source}|${HELD.source}`)
const MATCH: [Question, { test(t: string): boolean }][] = [
  ['why', /^why\b/], ['original', /\boriginal\b|\b(?:open|link|source)\b.*\b(?:assignment|event|classroom|calendar)\b|\bshow me the (?:assignment|event)\b/], ['day', both(DUE, /\b(?:today|tonight|tomorrow)\b/)], ['free', both(/\b(?:free|study time)\b/, /\btomorrow\b/)], ['tomorrow', /\btomorrow\b/], ['changed', /\bchanged?\b|\bnew since\b|\bwhat(?:'|’)?s new\b|\bwhat is new\b/], ['missing', /\bmissing\b|\blate\b|\boverdue\b|\bbehind\b|\bforg[eo]t/],
  ['next', both(/\b(?:where|room)\b/, PLACED)], ['free', /\bfree\b|\btime (?:do i|have i|left)\b|\broom\b|\bstudy time\b|\bwhen can i\b/], ['day', DAY], ['today', both(/\b(?:today|tonight)\b/, PLACED)], ['now', /\bnow\b|\bshould i\b/], ['next', PLACED],
  ['week', /\bweek\b|\bdue\b|\bdeadlines?\b|\bcoming up\b|\bupcoming\b/], ['now', /\bfirst\b|\bfocus\b|\bstart with\b|^(?!when\b|where\b|who\b).*\bnext\b/], ['today', /\btoday\b|\bmy day\b|\bschedule\b/],
]
// “Do the laundry tomorrow” and “Will signing on Friday” are things to do: such a word asks only when someone or something follows it.
const ASKS = /^(?:(?:what|when|which|why|how|where|who|am|did|does|is|are|could|should|show me|tell me)\b|(?:do|will|can) (?:i|we|you|they|he|she|it|there|this|these|everything|anything)\b|explain (?:why|what|how)\b)/i
/** A line that asks something. `id` is null when only an assistant could answer it. */
export function asks(text: string): { id: Question | null; label: string } | null {
  const t = text.trim().toLowerCase()
  if (t.length < 5 || !(ASKS.test(t) || t.endsWith('?')) || !(t.endsWith('?') || t.split(/\s+/).length > 2)) return null
  const id = MATCH.find(([, re]) => re.test(t))?.[0] ?? null
  return { id, label: id && id !== 'next' && id !== 'day' && !(id === 'free' && (DAY.test(t) || /\btomorrow\b/.test(t))) ? QUESTIONS[id] : text.trim() }
}

const n = (k: number, one: string, many = `${one}s`) => `${k === 0 ? 'No' : k} ${k === 1 ? one : many}`
const path = (t: TaskView) => `/today?task=${t.id}`
const line = (t: TaskView, why?: string): Line => ({ title: t.title, when: t.dueText, late: t.late, path: path(t), why })
const row = (i: ItemView): Line => ({ title: i.title, when: hoursOf(i), why: i.place || undefined, path: i.task ? `/today?task=${i.id}` : undefined, url: i.item?.url, from: i.item?.from })

const SMALL = new Set(['show', 'open', 'original', 'assignment', 'event', 'link', 'source', 'classroom', 'google', 'calendar', 'where', 'what', 'from', 'with', 'this', 'that', 'the', 'for', 'and'])
/** Words of a question about the next class or exam that name nothing, and words that name only a kind. */
const FILL = new Set('when where what which who how many long much next last first and the for with this that have has are was will can does did you your they there any all our out time times room start starts begin begins held happen happens take takes place day days week weeks month today tomorrow tonight upcoming coming soon tell show class meeting event appointment exam examination'.split(' '))
const KINDS = new Set('lecture lab laboratory quiz quizze test midterm prelim final recitation'.split(' '))
const wordsOf = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).map(w => (w.length > 3 ? w.replace(/(ss)es$/, '$1').replace(/([^s])s$/, '$1') : w))

/** `out`: what is known from Google Calendar and Classroom. `text`: the question as it was typed, where it may name a thing or a day. */
export function answer(id: Question, v: View, out: Outer = { items: [], states: [] }, text = ''): Answer {
  const age = freshness(out.states, v.now, v.tz), blind = age.blind.join(' and '), known = age.sure ? '' : ' that LifeOS knows of'
  const source = [`From your tasks, classes and calendar in LifeOS, read at ${clock(v.minute)}.`, ...age.sources.map(h => h.text)].join(' '), say = (head: string, lines: Line[]): Answer => ({ id, head, lines, source })
  const near = (d: ISODate) => lower(v.dayName(d)), onDay = (d: ISODate) => (/^(today|tomorrow)$/.test(near(d)) ? near(d) : `on ${near(d)}`), asked = text.toLowerCase()
  const day = (d: ISODate) => v.day(d).items.filter(i => !i.done && !i.free && !i.past).map(row)
  /** What a day holds without a time: exams first. */
  const whole = (d: ISODate): Line[] => { const x = v.day(d); return [...x.exams.map((t): Line => ({ title: t.name, when: 'no time given', path: path(t) })), ...x.allDay.map((i): Line => ({ title: nameOf(i), when: 'all day', url: i.url, from: i.from }))] }
  /** Exams are named in the sentence, also when the day starts with something else or nobody gave their time. */
  const named = (d: ISODate, first?: string) => {
    const tests = v.exams(d, d).filter(x => x.title !== first)
    return tests.length ? `${tests.length < 3 ? tests.map(x => x.title).join(' and ') : cap(testsSaid(tests.map(x => x.title)))} ${tests.length === 1 ? 'is' : 'are'} ${onDay(d)}${tests.length > 1 ? '' : tests[0].at === null ? ', with no time given' : ` at ${clock(tests[0].at)}`}. ` : ''
  }
  switch (id) {
    case 'now': case 'why': {
      const m = v.moment(), cur = m.current && `${m.current.title} ${m.current.openEnd ? `since ${clock(m.current.start)}` : `until ${clock(m.current.end)}`}`
      if (!m.task) return say(cur ? `${cur}. No open work needs you now.` : 'No open work needs you now.', [])
      const why = m.why.length ? `${because(m.why)}.` : 'It is the most pressing open work.'
      return say(id === 'why' ? `${m.task.title} comes first.` : cur ? `${cur}. After that, ${m.task.title}.` : `Start with ${m.task.title}.`, [line(m.task, `${why} It takes ${m.task.takes}.${m.kind === 'gap' && m.next ? ` There are ${long(m.minutes)} before ${m.next.title}${m.fits ? ', so it fits' : ', so it will not fit whole'}.` : ''}`)])
    }
    case 'today': {
      const items = day(v.D0), d = v.day(), left = d.load.free
      return say(`${named(v.D0)}${items.length ? `${n(items.length, 'thing')} still ${items.length === 1 ? 'has' : 'have'}` : 'Nothing more has'} a time today. ${left ? `${cap(long(left))} ${left === 1 ? 'is' : 'are'} free` : 'No time is free'}${d.load.demand ? `, and open work for today needs ${minutesLabel(d.load.demand)}` : ''}.`, [...whole(v.D0), ...items, ...d.loose.map(t => line(t))])
    }
    case 'missing': {
      const { all } = duties(v, out), late = all.filter(d => d.late), unclear = all.filter(d => d.unclear)
      return say(`${late.length ? lateSaid(late, String) : `Nothing${known} is late`}${blind ? `, but ${blind} ${age.blind.length === 1 ? 'is' : 'are'} not up to date` : unclear.length ? `, and for ${unclear.length === 1 ? 'one' : unclear.length} it is not known` : ''}.`, [...late, ...unclear].map(d => d.line))
    }
    case 'week': {
      const end = addDays(v.D0, 7), due = duties(v, out).all.filter(d => d.day && !d.late && !d.handed && d.by >= +v.now && d.day <= end)
      return say(`${counted(due)} in the next seven days${blind ? `; ${blind} ${age.blind.length === 1 ? 'is' : 'are'} not up to date` : ''}.`, due.map(d => d.line))
    }
    case 'free': {
      const only = /\btomorrow\b/.test(asked) || DAY.test(asked) ? theDay() : null, days = only ? [v.day(only)] : Array.from({ length: 7 }, (_, i) => v.day(addDays(v.D0, i))), lines = days.flatMap(d => (d.gaps.length ? [{ title: v.dayName(d.iso), when: `${minutesLabel(d.load.free)} free`, why: d.gaps.filter(g => g.end - g.start >= 30).slice(0, 4).map(g => clockRange(g.start, g.end)).join(', ') || undefined }] : []))
      return say(days[0].load.free >= 30 ? `${cap(long(days[0].load.free))} free ${onDay(days[0].iso)}.` : `Nothing worth using is free ${onDay(days[0].iso)}.`, lines)
    }
    case 'tomorrow': case 'day': {
      const d = id === 'tomorrow' ? addDays(v.D0, 1) : theDay()
      if (!d) return say('LifeOS could not read which day you mean.', [])
      const all = duties(v, out).all.filter(x => x.day && !x.handed)
      if (id === 'day' && DUE.test(asked)) {
        const till = /\b(?:by|before|until|till)\b/.test(asked), due = all.filter(x => (till ? !x.late && x.by >= +v.now && x.day! <= d : x.day === d))
        return say(`${counted(due)} ${till ? `until ${near(d)}` : onDay(d)}.`, due.map(x => x.line))
      }
      if (d === v.D0) return answer('today', v, out, text)
      const items = day(d), due = all.filter(x => x.day === d && !x.exam), first = items[0]
      return say(`${named(d, first?.title)}${first ? `${v.dayName(d)} starts with ${first.title}, ${first.when}.` : `Nothing has a time ${onDay(d)}.`}`, [...whole(d), ...items, ...due.map(x => x.line), ...v.day(d).loose.filter(t => !due.some(x => x.task?.id === t.id)).map(t => line(t))])
    }
    case 'next': return coming()
    case 'changed': {
      const since = addDays(v.D0, -1), at = (iso: string) => localDate(iso, v.tz)
      const made = v.db.tasks.filter(t => !t.parent_id && at(t.created_at) >= since && !t.completed_at), done = v.db.tasks.filter(t => !t.parent_id && t.status === 'completed' && t.completed_at && at(t.completed_at) >= since), events = v.db.events.filter(e => at(e.created_at) >= since)
      const from = Date.parse(zoned(since, '00:00', v.tz)), { work, events: moved } = newsSince(v, duties(v, out, from), from), outer = [...work, ...moved].map(x => ({ ...x.line, why: x.line.why && cap(x.line.why) }))
      return say(`Since ${formatDate(since, { weekday: 'long' })}: ${lower(n(made.length, 'new task'))}, ${lower(n(events.length, 'new event'))}, ${lower(n(done.length, 'task'))} finished${outer.length ? `, ${n(outer.length, 'change')} from outside` : ''}.`.replace(/: No/, ': no').replace(/, No/g, ', no'),
        [...outer, ...made.map(t => line(v.taskView(t), 'New')), ...events.map((e): Line => ({ title: e.title, when: 'New in the calendar' })), ...done.map((t): Line => ({ title: t.title, when: 'Finished', path: `/today?task=${t.id}` }))])
    }
    case 'original': {
      const words = asked.split(/[^a-z0-9]+/).filter(w => w.length > 2 && !SMALL.has(w)), t0 = +v.now, when = (i: typeof all[number]) => Date.parse(i.due_at ?? i.start_at ?? zoned(daysOf(i, v.tz)?.[0] ?? '9999-12-30', '23:59', v.tz))
      const all = visible(out.items, out.states).filter(i => present(i) && i.url && !(i.kind === 'work' && isDone(i.status))), of = (i: typeof all[number]) => { const has = i.title.toLowerCase().split(/[^a-z0-9]+/); return words.filter(w => has.includes(w)).length }
      const most = Math.max(0, ...all.map(of)), hits = (most ? all.filter(i => of(i) === most) : all.filter(i => when(i) >= t0)).sort((a, b) => when(a) - when(b)).slice(0, 5)
      const lines = hits.map((i): Line => { const d = daysOf(i, v.tz)?.[0], at = i.due_at ?? i.start_at; return { title: cut(i.title), when: d ? `${i.kind === 'work' ? 'due ' : ''}${lower(v.dayName(d))}${at ? `, ${formatTime(at, v.tz)}` : ''}` : 'no deadline given', url: i.url!, from: SOURCE[i.source] } })
      return say(!lines.length ? 'LifeOS knows no assignment or event with a link to its original.' : most ? `The original is in ${lines[0].from}.` : 'These come next, each with its original.', lines)
    }
  }

  /** The day that the question names. */
  function theDay(): ISODate | null {
    return /\btomorrow\b/.test(asked) ? addDays(v.D0, 1) : /\b(?:today|tonight)\b/.test(asked) ? v.D0 : parseCapture(text, { tz: v.tz, now: v.now, subjects: [], projects: [], categories: [] }).date ?? null
  }
  /** “9 deadlines, 1 exam and 1 quiz”: an exam is not something to hand in. */
  function counted(due: ReturnType<typeof duties>['all']) {
    const tests = due.filter(d => d.exam).map(d => d.title), work = due.length - tests.length
    return tests.length ? testsSaid(tests, String, n(work, 'deadline')) : `${n(work, 'deadline')}${work ? '' : known}`
  }
  /** The next class, meeting or exam. One that the question names by subject or title comes before the others. */
  function coming(): Answer {
    const exam = TEST.test(asked), kind = /\b(?:class(?:es)?|lectures?|labs?|laborator(?:y|ies))\b/.test(asked) ? 'class' : 'event', quiz = /\bquiz/, all = /\btests?\b/.test(asked)
    const noun = exam ? (quiz.test(asked) ? 'quiz' : 'exam') : kind, reach = exam ? 'in the next 60 days' : 'in the next two weeks'
    type Row = { hay: string[]; day: ISODate; at: number | null; end: string | null; place: string; line: Line }
    const subject = (s: string | null) => { const x = v.db.subjects.find(r => r.id === s); return x ? `${x.name} ${x.code ?? ''}` : '' }, when = (d: ISODate, at: string) => `${near(d)}, ${at}`, spot = (i: CalItem | null) => v.db.events.find(e => e.id === i?.sourceId)?.location || i?.place || ''
    const rows: Row[] = exam
      ? v.exams(v.D0, addDays(v.D0, 60)).filter(x => all || quiz.test(x.title.toLowerCase()) === quiz.test(asked)).map(x => ({ hay: wordsOf(`${x.title} ${subject(x.subject)}`), day: x.day, at: x.at, end: null, place: spot(x.item), line: { title: x.title, when: when(x.day, x.at === null ? 'no time given' : clock(x.at)), why: spot(x.item) || v.db.subjects.find(s => s.id === x.subject)?.name,
        ...(x.task ? { path: path(x.task) } : x.item!.source === 'external' ? { url: x.item!.url, from: x.item!.from } : { path: `/calendar?view=day&on=${x.day}` }) } }))
      : Array.from({ length: 14 }, (_, k) => addDays(v.D0, k)).flatMap(d => v.day(d).items.filter(i => i.kind === kind && !i.done && !i.past).map(i => ({ hay: wordsOf(`${i.title} ${subject(i.item?.subjectId ?? null)}`), day: d, at: i.start, end: i.now ? clock(i.end) : null, place: i.place, line: { ...row(i), when: when(d, hoursOf(i)) } })))
    const words = wordsOf(text).filter(w => w.length > 2 && !FILL.has(w)), of = (r: Row) => words.filter(w => r.hay.includes(w)).length, most = Math.max(0, ...rows.map(of)), hits = most ? rows.filter(r => of(r) === most) : rows
    const strange = words.some(w => !KINDS.has(w)) && !hits.some(r => words.some(w => !KINDS.has(w) && r.hay.includes(w)))
    if (!hits.length) return say(exam ? `No ${noun}${known} is ahead ${reach}.` : `LifeOS has no ${noun} ${reach}.`, [])
    const [a, b] = hits, tell = (r: Row) => `${r.line.title} is ${onDay(r.day)}${r.at === null ? ', with no time given' : ` at ${clock(r.at)}`}${/\b(?:where|room)\b/.test(asked) ? (r.place ? `, ${r.place}` : ', but LifeOS has no place for it') : ''}`, running = !!a.end || (exam && a.day === v.D0 && a.at !== null && a.at <= v.minute)
    const head = running ? `${a.line.title} ${a.end ? `runs until ${a.end}` : `began at ${clock(a.at!)}`}.${b ? ` After that, ${tell(b)}.` : ''}` : `${tell(a)}.`
    return say(`${strange ? `LifeOS found no ${noun} by that name ${reach}. The next one it knows: ` : ''}${head}`, hits.slice(0, exam ? 8 : 6).map(r => r.line))
  }
}
