// The morning briefing: what today holds, what is due, what changed, what comes first. Worked out from the kept records alone, so the same records
// at the same minute always give the same briefing. No AI, no network, no saving; whatever a source says is shown as text.
import type { Line } from './ask'
import { nameOf } from './calendar'
import { addDays, clock, clockRange, diffDays, formatDate, formatTime, localMinutes, long, minutesLabel, zoned } from './dates'
import { SOURCE, STATUS, alike, daysOf, drift, health, isDone, present, standIns, visible, type Health, type Shown } from './sources'
import { plain } from './syllabus'
import { isOpen } from './tasks'
import type { BriefSettings, Briefing, ISODate, ISOTime, SourceItem, SourceState } from './types'
import { lower, type TaskView, type View } from './view'
import { many, words } from './words'

const HOUR = 3_600_000, DAY = 24 * HOUR
/** A run that has not finished after three minutes has crashed; a failed one waits 5, 10, 20, 40, then 60 minutes; five runs a day at most. */
const STUCK = 180_000, TRIES = 5, pause = (tries: number) => Math.min(60, 5 * 2 ** (tries - 1)) * 60_000

/** Whether today's briefing should be made now. `row` is today's, if it exists: one row a day is the lock. A missed time is caught up the same day. */
export function briefDue(brief: BriefSettings, row: Pick<Briefing, 'state' | 'tries' | 'tried_at' | 'content'> | null, now: Date, tz: string): boolean {
  if (!brief.on || localMinutes(now, tz) < brief.at) return false
  if (!row) return true
  const ago = +now - Date.parse(row.tried_at)
  if (row.state === 'ready' || row.tries >= TRIES) return false
  return row.state === 'making' ? ago > STUCK : (row.state === 'failed' || row.content?.again === true) && ago >= pause(row.tries)
}

export interface BriefContent extends Record<string, unknown> {
  v: 1; day: ISODate
  /** What matters most, in one to three sentences. */ say: string[]
  /** Classes and appointments still ahead today. */ agenda: Line[]; allDay: Line[]
  /** Unfinished and due within 24 hours. */ due: Line[]
  /** Past the deadline or marked missing; never also in `due`. */ late: Line[]
  /** Coursework that is new or has another deadline since the last briefing: due within seven days, or without a date. */ news: Line[]
  /** How many more of those are due after that. */ later: number
  /** Events added, moved, cancelled or overlapping; classes whose times differ. */ changes: Line[]
  first: Line[]; /** Exams of the next seven days. */ prepare: Line[]
  room: string[]; week: { say: string; days: { day: ISODate; due: number; exams: string[]; over: boolean }[] }
  /** Every source with its age. */ sources: Health[]
  /** Everything that is switched on was read to the end within twelve hours. */ sure: boolean
  /** A source failed in a way that may pass, so another run makes sense. */ again: boolean
}

interface Duty { title: string; day: ISODate | null; /** The last moment for it. */ by: number; late: boolean; /** The deadline passed, but nobody knows whether it was handed in. */ unclear: boolean; handed: boolean; exam: boolean; task: TaskView | null; item: Shown | null; line: Line }

const cut = (s: string, max = 160) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s)
const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(', ') || undefined
const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1)
/** At most twelve lines; the last one then says how many are left. */
const most = (l: Line[]): Line[] => (l.length > 12 ? [...l.slice(0, 11), { title: `${l.length - 11} more`, when: '', path: '/tasks' }] : l)
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** `v` must already hold the outside events; `items` and `states` say what is known about them. `past`: earlier briefings, to tell what is news. */
export function makeBriefing(v: View, { items, states, past }: { items: SourceItem[]; states: SourceState[]; past: Pick<Briefing, 'day' | 'made_at'>[] }): { state: 'ready' | 'partial'; content: BriefContent } {
  const { D0, tz, now, db } = v, t0 = +now, today = v.day(), last = past.flatMap(b => (b.day < D0 && b.made_at ? [Date.parse(b.made_at)] : [])), since = Math.max(...last, t0 - 7 * DAY)
  const live = states.some(s => s.source === 'google_classroom' && s.enabled && s.ok_at), used = states.filter(s => s.containers.some(c => c.on) && !(live && s.source === 'classroom_list'))
  const sources = used.map(s => health(s, now, tz, used.filter(x => x.source === s.source).length > 1)), sure = sources.every(h => h.sure), blind = [...new Set(used.flatMap((s, i) => (s.enabled && s.source !== 'classroom_list' && !sources[i].sure ? [SOURCE[s.source]] : [])))]

  const on = (d: ISODate) => lower(v.dayName(d)), when = (d: ISODate, at: ISOTime | null) => `${on(d)}${at ? `, ${formatTime(at, tz)}` : ''}`
  const dated = (d: ISODate, at: ISOTime | null) => `${formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })}${at ? `, ${formatTime(at, tz)}` : ''}`
  const fresh = (iso: string | null) => !!iso && Date.parse(iso) > since, onDay = (d: ISODate) => `/calendar?view=day${d === D0 ? '' : `&on=${d}`}`
  const origin = (i: Shown): Partial<Line> => ({ from: SOURCE[i.source], ...(i.url && i.url.length <= 500 && { url: i.url }) })
  const course = (w: Shown) => db.subjects.find(s => s.id === w.subject)?.name ?? w.container_name

  // ---------------------------------------------------------------- everything with a deadline, each piece of work once
  const shown = visible(items, states), works = shown.filter(i => i.kind === 'work' && present(i)), stand = standIns(works, db.tasks, tz), of = new Map<string, Shown>()
  for (const w of works) { const t = stand.get(w.id); if (t && isOpen(t)) of.set(t.id, w) }
  /** What is new about a piece of coursework since the last briefing. */
  const mark = (w: Shown) => {
    if (!fresh(w.changed_at)) return ''
    if (!w.was) return 'new'
    if (!('due_at' in w.was || 'due_date' in w.was)) return ''
    const old = daysOf({ ...w, due_at: null, due_date: null, ...w.was } as Shown, tz)
    return old ? `was due ${dated(old[0], (w.was.due_at as string | null) ?? null)}` : 'had no deadline before'
  }
  const readAt = (w: Shown) => Date.parse(states.find(s => s.source === w.source && s.account === w.account)?.ok_at ?? '') || 0
  /** Late only when the source was read after the deadline. A source that was not asked since then does not know. */
  function standing(w: Shown) {
    const day = daysOf(w, tz)?.[0] ?? null, by = day ? Date.parse(w.due_at ?? zoned(day, '23:59', tz)) : Infinity, over = by < t0, handed = isDone(w.status), late = w.status === 'missing' || (over && w.status === 'assigned' && readAt(w) >= by)
    return { day, by, handed, late, unclear: over && !late && !handed }
  }
  const duties: Duty[] = db.tasks.filter(t => isOpen(t) && !t.parent_id).flatMap((raw): Duty[] => {
    const t = v.taskView(raw), w = of.get(t.id) ?? null, s = w && standing(w), whole = t.dueTime === null || t.dueTime === 1439, mine = t.due ? Date.parse(raw.due_at ?? zoned(t.due, '23:59', tz)) : Infinity
    if (mine === Infinity && !(s && (s.day || s.late))) return []
    const theirs = !!s && s.by < mine, by = Math.min(mine, s?.by ?? Infinity), handed = !!s?.handed, late = !handed && (t.late || !!s?.late), day = theirs ? s.day : t.due, other = w && !handed ? drift(w, raw, tz) : null, title = t.moment ? nameOf({ kind: 'exam', title: t.title }) : t.title
    return [{ title, day, by, late, handed, unclear: !late && !!s?.unclear, exam: t.moment, task: t, item: w, line: {
      title: cut(title), when: t.late ? t.dueText : !day ? 'no deadline given' : late || by < t0 ? `was due ${dated(day, theirs ? w!.due_at : raw.due_at)}` : when(day, theirs ? w!.due_at : whole ? null : raw.due_at), late: late || undefined, path: `/today?task=${t.id}`,
      why: join(t.area.name, w && (handed ? `${STATUS[w.status]}, still open in LifeOS` : w.status !== 'assigned' && STATUS[w.status]), t.waiting && 'waiting', w && !handed && mark(w), other && `${SOURCE[w!.source]} says ${other.says}`), ...(w && origin(w)) } }]
  })
  for (const w of works) {
    const t = stand.get(w.id), s = standing(w)
    if (s.handed || (t && (isOpen(t) || w.source === 'classroom_list')) || (!s.day && !s.late) || (s.unclear && s.by < t0 - 7 * DAY)) continue
    duties.push({ title: w.title, ...s, exam: false, task: null, item: w, line: { title: cut(w.title), when: !s.day ? 'no deadline given' : s.by < t0 ? `was due ${dated(s.day, w.due_at)}` : `${when(s.day, w.due_at)}${w.due_at ? '' : ', no time given'}`, late: s.late || undefined,
      why: join(course(w), t && 'done in LifeOS', s.unclear ? 'not known whether it was handed in' : (w.status !== 'assigned' || !!t) && STATUS[w.status], mark(w)), ...origin(w) } })
  }
  duties.sort((a, b) => a.by - b.by || a.title.localeCompare(b.title))
  const late = duties.filter(d => d.late || d.by < t0), due = duties.filter(d => !d.late && d.by >= t0 && d.by <= t0 + DAY), lateN = late.filter(d => d.late).length, dueNow = due.filter(d => !d.handed)

  // ---------------------------------------------------------------- what is new
  const told = new Set([...late, ...due].map(d => d.item?.id)), horizon = addDays(D0, 7)
  const news = works.filter(w => !isDone(w.status) && !told.has(w.id) && mark(w)).map(w => ({ w, ...standing(w) })).filter(x => x.by >= t0).sort((a, b) => a.by - b.by), soon = news.filter(x => !x.day || x.day <= horizon)
  const newsLine = ({ w, day }: (typeof news)[number]): Line => { const t = stand.get(w.id); return { title: cut(w.title), when: day ? `due ${when(day, w.due_at)}${w.due_at ? '' : ', no time given'}` : 'no deadline given', why: join(course(w), mark(w), t && 'in your tasks'), path: t && `/today?task=${t.id}`, ...origin(w) } }

  const span = (i: Shown) => { const [a, b] = daysOf(i, tz)!; return i.start_at ? `${on(a)}, ${formatTime(i.start_at, tz)} to ${formatTime(i.end_at!, tz)}` : a === b ? `${on(a)}, all day` : `${on(a)} to ${on(b)}` }
  const near = (d: [ISODate, ISODate] | null) => !!d && d[1] >= D0 && d[0] <= horizon
  const changed = shown.flatMap((e): { day: ISODate; line: Line }[] => {
    const gone = fresh(e.gone_at), was = e.was, days = daysOf(e, tz)
    if (e.kind === 'work') return gone && !isDone(e.status) && near(days) ? [{ day: days![0], line: { title: cut(e.title), when: when(days![0], e.due_at), why: join(course(e), `no longer listed in ${SOURCE[e.source]}`) } }] : []
    const before = { ...e, ...was } as Shown, old = daysOf(before, tz), moved = was && ['start_at', 'end_at', 'start_date', 'end_date'].some(k => k in was)
    if (!(gone || (fresh(e.changed_at) && !e.gone_at)) || !(near(days) || near(old))) return []
    const why = gone ? 'no longer in the calendar' : e.status === 'cancelled' ? 'cancelled' : !was ? 'added' : 'gone_at' in was || was.status === 'cancelled' ? 'back on' : moved ? `was ${dated(old![0], before.start_at)}` : 'location' in was ? (e.location ? `now at ${cut(e.location, 80)}` : 'no place given any more') : 'title' in was ? `was called “${cut(String(was.title), 60)}”` : ''
    return why ? [{ day: days![0], line: { title: cut(e.title), when: span(e), why, ...(gone ? { from: SOURCE[e.source] } : origin(e)) } }] : []
  }).sort((a, b) => a.day.localeCompare(b.day))

  // The timetable in LifeOS and the outside calendar name different times for the same class.
  const apart = new Set<string>(), classes = Array.from({ length: 7 }, (_, i) => addDays(D0, i)).flatMap(d => {
    const all = d === D0 ? today.items : v.day(d).items
    return all.filter(c => c.kind === 'class' && !c.external && !c.past).flatMap((c): Line[] => {
      const s = db.subjects.find(x => x.id === c.item?.subjectId), o = all.find(x => x.external && (alike(x.title, c.title) || (!!s && [s.name, s.code].some(k => plain(k).length > 2 && plain(x.title).includes(plain(k))))))
      if (!o) return []
      apart.add(`${c.key}\n${o.key}`)
      return [{ title: cut(c.title), when: `${on(d)}, ${clockRange(c.start, c.end)}`, why: `${o.item?.from ?? 'the calendar'} says ${clockRange(o.start, o.end)}`, path: onDay(d), url: o.item?.url, from: o.item?.from }]
    })
  })
  const busy = today.items.filter(i => !i.done && !i.free && !i.past && !i.idea), overlaps = busy.flatMap((a, i) => busy.slice(i + 1).flatMap((b): Line[] => (b.start < a.end && a.start < b.end && !apart.has(`${a.key}\n${b.key}`) && !apart.has(`${b.key}\n${a.key}`) ? [{ title: `${cut(a.title, 70)} and ${cut(b.title, 70)}`, when: `today, ${clockRange(Math.max(a.start, b.start), Math.min(a.end, b.end))}`, why: 'at the same time', path: onDay(D0) }] : [])))

  // ---------------------------------------------------------------- what comes first
  const m = v.moment(), lead = m.task, leadDuty = lead && duties.find(d => d.task?.id === lead.id), outer = [...late.filter(d => d.late), ...dueNow].filter(d => !d.task)
  const lines: Line[] = [...outer.filter(d => d.by < (leadDuty?.by ?? Infinity)).map(d => d.line), ...(lead ? [{ title: cut(lead.title), when: lead.dueText, why: join(...m.why), late: lead.late || undefined, path: `/today?task=${lead.id}` }] : []), ...[...late.filter(d => d.late), ...dueNow].filter(d => !d.exam).map(d => d.line),
    ...v.open().filter(t => t.group === 'Today').map((t): Line => ({ title: cut(t.title), when: t.dueText, why: t.area.name || undefined, path: `/today?task=${t.id}` }))]
  const key = (l: Line) => l.path ?? l.url ?? l.title, first = lines.filter((l, i) => lines.findIndex(x => key(x) === key(l)) === i).slice(0, 3)
  const recall = v.recall(), prepare = duties.filter(d => d.exam && !d.handed && d.by > t0 + DAY && d.day! <= horizon).map((d): Line => { const n = recall.filter(t => t.subject_id === d.task!.raw.subject_id).length; return { ...d.line, why: join(d.line.why, n > 0 && `${many(n, 'topic')} to recall`) } })

  // ---------------------------------------------------------------- room and the week
  const { free, demand, assumed, over } = today.load, best = [...today.gaps].sort((a, b) => b.end - b.start - (a.end - a.start))[0], are = (n: number) => (n === 1 || n === 60 ? 'is' : 'are')
  const room = [
    free >= 15 && best ? `${cap(long(free))} ${are(free)} free until ${clock(v.S.plan_end)}${today.gaps.length > 1 ? `, the longest stretch from ${clock(best.start)} to ${clock(best.end)}` : ''}.` : 'No free time is left in your planning hours.',
    demand > 0 && `Open work for today needs ${long(demand)}${assumed ? `; ${many(assumed, 'task has', 'tasks have')} no estimate and ${assumed === 1 ? 'counts' : 'count'} as ${minutesLabel(v.S.default_estimate)}${assumed === 1 ? '' : ' each'}` : ''}.`,
    over > 0 && `That is ${long(over)} more than fits.`,
  ].filter((s): s is string => !!s)
  const days = v.outlook(7).days.slice(0, 7).map(d => { const mine = duties.filter(x => x.day === d.iso && x.by >= t0 && !x.late && !x.handed); return { day: d.iso, due: mine.length, exams: mine.filter(x => x.exam).map(x => cut(x.title, 80)), over: d.over > 0 } })
  const total = days.reduce((n, d) => n + d.due, 0), full = [...days].sort((a, b) => b.due - a.due || a.day.localeCompare(b.day))[0], heavy = days.filter(d => d.over)
  const known = sure ? '' : ' that LifeOS knows of'
  const week = { say: `${total ? `${words(total)} deadline${total === 1 ? '' : 's'}` : `No deadline${known}`} in the next seven days${total > 1 && full.due > 1 && full.due < total ? `, ${lower(words(full.due)).toLowerCase()} of them ${/^(today|tomorrow)$/.test(on(full.day)) ? '' : 'on '}${on(full.day)}` : ''}.${heavy.length ? ` ${cap(list(heavy.map(d => on(d.day))))} ${heavy.length === 1 ? 'holds' : 'hold'} more work than fits.` : ''}`, days }

  // ---------------------------------------------------------------- the sentences at the top
  const ahead = today.items.filter(i => !i.task && !i.idea && !i.past && !i.done), next = ahead.find(i => !i.now && !i.free) ?? null, running = ahead.find(i => i.now && !i.free), exam = dueNow.find(d => d.exam && d.day === D0), one = dueNow[0], old = late.find(d => d.late)
  const say = [
    running ? `${running.title} runs until ${clock(running.end)}.` : next ? `Your ${today.items.some(i => i.past && !i.task) ? 'next' : 'first'} commitment is at ${clock(next.start)}: ${cut(next.title, 90)}.` : today.items.some(i => !i.task && !i.idea) ? 'Nothing with a fixed time is left today.' : 'Today has no fixed times.',
    exam ? `${cut(exam.title, 90)} is ${exam.line.when.replace(', ', ' at ')}${lateN ? `, and ${lateN === 1 ? 'one piece of work is' : `${many(lateN, '', 'pieces')} of work are`} late` : dueNow.length > 1 ? `, and ${dueNow.length === 2 ? 'one more deadline falls' : `${dueNow.length - 1} more deadlines fall`} in the next 24 hours` : ''}.`
      : dueNow.length ? `${dueNow.length === 1 ? `${cut(one.title, 90)} is due ${one.line.when.replace(/, no time given$/, '').replace(', ', ' at ')}` : `${words(dueNow.length)} deadlines fall in the next 24 hours`}${lateN ? `, and ${lateN === 1 ? 'one piece of work is' : `${lateN} pieces of work are`} late` : ''}.`
      : lateN ? `${lateN === 1 ? `${cut(old!.title, 90)} is late` : `${words(lateN)} pieces of work are late`}; nothing else${known} is due in the next 24 hours.` : `Nothing${known} is due in the next 24 hours.`,
    blind.length > 0 && `${list(blind)} ${blind.length === 1 ? 'is' : 'are'} not up to date, so something may be missing here.`,
  ].filter((s): s is string => !!s)

  return { state: blind.length ? 'partial' : 'ready', content: {
    v: 1, day: D0, say, sure, again: used.some((s, i) => s.enabled && !sources[i].sure && sources[i].act === 'try again'), sources,
    agenda: most(ahead.map((i): Line => ({ title: cut(i.title), when: i.start < 0 ? `until ${clock(i.end)}` : clockRange(i.start, i.end), why: join(cut(i.place, 80), !alike(i.area.name, i.title) && i.area.name, i.conflict && 'overlaps another'), path: i.external ? undefined : onDay(D0), url: i.item?.url, from: i.item?.from }))),
    allDay: most(today.allDay.map((i): Line => ({ title: cut(nameOf(i)), when: i.endDate > D0 ? `until ${on(i.endDate)}` : 'all day', path: i.source === 'external' ? undefined : onDay(D0), url: i.url, from: i.from }))),
    due: most(due.map(d => d.line)), late: most(late.map(d => d.line)), news: most(soon.map(newsLine)), later: news.length - soon.length, changes: most([...classes, ...overlaps, ...changed.map(c => c.line)]), first, prepare, room, week } }
}
/** Days since a briefing was made, for the ones that may be let go. */
export const oldBriefs = (rows: Briefing[], today: ISODate, keep = 30) => rows.filter(b => diffDays(b.day, today) > keep).map(b => b.id)
