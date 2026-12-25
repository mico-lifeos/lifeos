// The morning briefing: what today holds, what is due, what changed, what comes first. Worked out from the kept records alone, so the same records
// at the same minute always give the same briefing. No AI, no network, no saving; whatever a source says is shown as text.
import type { Line } from './ask'
import { nameOf } from './calendar'
import { addDays, clock, clockRange, diffDays, formatTime, localMinutes, long, minutesLabel, zoned } from './dates'
import { SOURCE, STATUS, alike, changeSaid, dated, daysOf, drift, freshness, isDone, present, standIns, visible, type Health, type Shown } from './sources'
import { plain } from './syllabus'
import { isOpen } from './tasks'
import type { BriefSettings, Briefing, ISODate, ISOTime, SourceItem, SourceState } from './types'
import { lower, type TaskView, type View } from './view'
import { cut, many, words } from './words'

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

/** LifeOS shows no notes on the device now. The hours may run over midnight. */
export const isQuiet = ({ quiet: q }: Pick<BriefSettings, 'quiet'>, minute: number) => !!q && (q[0] <= q[1] ? minute >= q[0] && minute < q[1] : minute >= q[0] || minute < q[1])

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

const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(', ') || undefined
const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1)
/** At most twelve lines; the last one then says how many are left. */
const most = (l: Line[]): Line[] => (l.length > 12 ? [...l.slice(0, 11), { title: `${l.length - 11} more`, when: '', path: '/tasks' }] : l)
const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

const when = (v: View, d: ISODate, at: ISOTime | null) => `${lower(v.dayName(d))}${at ? `, ${formatTime(at, v.tz)}` : ''}`
const origin = (i: Shown): Partial<Line> => ({ from: SOURCE[i.source], ...(i.url && i.url.length <= 500 && { url: i.url }) })
const course = (v: View, w: Shown) => v.db.subjects.find(s => s.id === w.subject)?.name ?? w.container_name
export interface Outer { items: SourceItem[]; states: SourceState[] }

/** Everything with a deadline, each piece of work once and soonest first: the owner's tasks, and the coursework that no task stands for. Changes after `since` are named in the line. */
export function duties(v: View, { items, states }: Outer, since = Infinity) {
  const { tz, now, db } = v, t0 = +now, shown = visible(items, states), works = shown.filter(i => i.kind === 'work' && present(i)), stand = standIns(works, db.tasks, tz), of = new Map<string, Shown>()
  for (const w of works) { const t = stand.get(w.id); if (t && isOpen(t)) of.set(t.id, w) }
  /** What is new about a piece of coursework. */
  const mark = (w: Shown) => (w.changed_at && Date.parse(w.changed_at) > since ? changeSaid(w, tz) : '')
  const readAt = (w: Shown) => Date.parse(states.find(s => s.source === w.source && s.account === w.account)?.ok_at ?? '') || 0
  /** Late only when the source was read after the deadline. A source that was not asked since then does not know. */
  function standing(w: Shown) {
    const day = daysOf(w, tz)?.[0] ?? null, by = day ? Date.parse(w.due_at ?? zoned(day, '23:59', tz)) : Infinity, over = by < t0, handed = isDone(w.status), late = w.status === 'missing' || (over && w.status === 'assigned' && readAt(w) >= by)
    return { day, by, handed, late, unclear: over && !late && !handed }
  }
  const all: Duty[] = db.tasks.filter(t => isOpen(t) && !t.parent_id).flatMap((raw): Duty[] => {
    const t = v.taskView(raw), w = of.get(t.id) ?? null, s = w && standing(w), whole = t.dueTime === null || t.dueTime === 1439, mine = t.due ? Date.parse(raw.due_at ?? zoned(t.due, '23:59', tz)) : Infinity
    if (mine === Infinity && !(s && (s.day || s.late))) return []
    const theirs = !!s && s.by < mine, by = Math.min(mine, s?.by ?? Infinity), handed = !!s?.handed, late = !handed && (t.late || !!s?.late), day = theirs ? s.day : t.due, other = w && !handed ? drift(w, raw, tz) : null, title = t.moment ? nameOf({ kind: 'exam', title: t.title }) : t.title
    return [{ title, day, by, late, handed, unclear: !late && !!s?.unclear, exam: t.moment, task: t, item: w, line: {
      title: cut(title), when: t.late ? t.dueText : !day ? 'no deadline given' : late || by < t0 ? `was due ${dated(day, theirs ? w!.due_at : raw.due_at, tz)}` : when(v, day, theirs ? w!.due_at : whole ? null : raw.due_at), late: late || undefined, path: `/today?task=${t.id}`,
      why: join(t.area.name, w && (handed ? `${STATUS[w.status]}, still open in LifeOS` : w.status !== 'assigned' && STATUS[w.status]), t.waiting && 'waiting', w && !handed && mark(w), other && `${SOURCE[w!.source]} says ${other.says}`), ...(w && origin(w)) } }]
  })
  for (const w of works) {
    const t = stand.get(w.id), s = standing(w)
    if (s.handed || (t && (isOpen(t) || w.source === 'classroom_list')) || (!s.day && !s.late) || (s.unclear && s.by < t0 - 7 * DAY)) continue
    all.push({ title: w.title, ...s, exam: false, task: null, item: w, line: { title: cut(w.title), when: !s.day ? 'no deadline given' : s.by < t0 ? `was due ${dated(s.day, w.due_at, tz)}` : `${when(v, s.day, w.due_at)}${w.due_at ? '' : ', no time given'}`, late: s.late || undefined,
      why: join(course(v, w), t && 'done in LifeOS', s.unclear ? 'not known whether it was handed in' : (w.status !== 'assigned' || !!t) && STATUS[w.status], mark(w)), ...origin(w) } })
  }
  all.sort((a, b) => a.by - b.by || a.title.localeCompare(b.title))
  return { all, shown, works, stand, standing, mark }
}

/** Coursework that is new or has another deadline since then, and events of the next seven days that were added, moved, changed or cancelled. */
export function newsSince(v: View, d: ReturnType<typeof duties>, since: number) {
  const { D0, tz } = v, t0 = +v.now, horizon = addDays(D0, 7), fresh = (iso: string | null) => !!iso && Date.parse(iso) > since, near = (x: [ISODate, ISODate] | null) => !!x && x[1] >= D0 && x[0] <= horizon
  const work = d.works.filter(w => !isDone(w.status) && d.mark(w)).map(w => ({ w, ...d.standing(w) })).filter(x => x.by >= t0).sort((a, b) => a.by - b.by).map(({ w, day }) => { const t = d.stand.get(w.id)
    return { id: w.id, day, line: { title: cut(w.title), when: day ? `due ${when(v, day, w.due_at)}${w.due_at ? '' : ', no time given'}` : 'no deadline given', why: join(course(v, w), d.mark(w), t && 'in your tasks'), path: t && `/today?task=${t.id}`, ...origin(w) } as Line } })
  const span = (i: Shown) => { const [a, b] = daysOf(i, tz)!, on = (x: ISODate) => lower(v.dayName(x)); return i.start_at ? `${on(a)}, ${formatTime(i.start_at, tz)} to ${formatTime(i.end_at!, tz)}` : a === b ? `${on(a)}, all day` : `${on(a)} to ${on(b)}` }
  const events = d.shown.flatMap((e): { day: ISODate; line: Line }[] => {
    const gone = fresh(e.gone_at), days = daysOf(e, tz)
    if (e.kind === 'work') return gone && !isDone(e.status) && near(days) ? [{ day: days![0], line: { title: cut(e.title), when: when(v, days![0], e.due_at), why: join(course(v, e), changeSaid(e, tz)) } }] : []
    if (!(gone || (fresh(e.changed_at) && !e.gone_at)) || !(near(days) || near(daysOf({ ...e, ...e.was } as Shown, tz)))) return []
    const why = changeSaid(e, tz)
    return why ? [{ day: days![0], line: { title: cut(e.title), when: span(e), why, ...(gone ? { from: SOURCE[e.source] } : origin(e)) } }] : []
  }).sort((a, b) => a.day.localeCompare(b.day))
  return { work, events }
}

/** `v` must already hold the outside events; `items` and `states` say what is known about them. `past`: earlier briefings, to tell what is news. */
export function makeBriefing(v: View, { items, states, past }: Outer & { past: Pick<Briefing, 'day' | 'made_at'>[] }): { state: 'ready' | 'partial'; content: BriefContent } {
  const { D0, tz, now, db } = v, t0 = +now, today = v.day(), last = past.flatMap(b => (b.day < D0 && b.made_at ? [Date.parse(b.made_at)] : [])), since = Math.max(...last, t0 - 7 * DAY)
  const { used, sources, sure, blind } = freshness(states, now, tz), found = duties(v, { items, states }, since), { all } = found
  const on = (d: ISODate) => lower(v.dayName(d)), onDay = (d: ISODate) => `/calendar?view=day${d === D0 ? '' : `&on=${d}`}`, horizon = addDays(D0, 7)
  const late = all.filter(d => d.late || d.by < t0), due = all.filter(d => !d.late && d.by >= t0 && d.by <= t0 + DAY), lateN = late.filter(d => d.late).length, dueNow = due.filter(d => !d.handed)
  const { work, events } = newsSince(v, found, since), told = new Set([...late, ...due].map(d => d.item?.id)), news = work.filter(w => !told.has(w.id)), soon = news.filter(w => !w.day || w.day <= horizon)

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
  const m = v.moment(), lead = m.task, leadDuty = lead && all.find(d => d.task?.id === lead.id), outer = [...late.filter(d => d.late), ...dueNow].filter(d => !d.task)
  const lines: Line[] = [...outer.filter(d => d.by < (leadDuty?.by ?? Infinity)).map(d => d.line), ...(lead ? [{ title: cut(lead.title), when: lead.dueText, why: join(...m.why.map((r, i) => (i ? r[0].toLowerCase() + r.slice(1) : r))), late: lead.late || undefined, path: `/today?task=${lead.id}` }] : []), ...[...late.filter(d => d.late), ...dueNow].filter(d => !d.exam).map(d => d.line),
    ...v.open().filter(t => t.group === 'Today').map((t): Line => ({ title: cut(t.title), when: t.dueText, why: t.area.name || undefined, path: `/today?task=${t.id}` }))]
  const key = (l: Line) => l.path ?? l.url ?? l.title, first = lines.filter((l, i) => lines.findIndex(x => key(x) === key(l)) === i).slice(0, 3)
  const recall = v.recall(), prepare = all.filter(d => d.exam && !d.handed && d.by > t0 + DAY && d.day! <= horizon).map((d): Line => { const n = recall.filter(t => t.subject_id === d.task!.raw.subject_id).length; return { ...d.line, why: join(d.line.why, n > 0 && `${many(n, 'topic')} to recall`) } })

  // ---------------------------------------------------------------- room and the week
  const { free, demand, assumed, over } = today.load, best = [...today.gaps].sort((a, b) => b.end - b.start - (a.end - a.start))[0], are = (n: number) => (n === 1 || n === 60 ? 'is' : 'are')
  const room = [
    free >= 15 && best ? `${cap(long(free))} ${are(free)} free until ${clock(v.S.plan_end)}${today.gaps.length > 1 ? `, the longest stretch from ${clock(best.start)} to ${clock(best.end)}` : ''}.` : 'No free time is left in your planning hours.',
    demand > 0 && `Open work for today needs ${long(demand)}${assumed ? `; ${many(assumed, 'task has', 'tasks have')} no estimate and ${assumed === 1 ? 'counts' : 'count'} as ${minutesLabel(v.S.default_estimate)}${assumed === 1 ? '' : ' each'}` : ''}.`,
    over > 0 && `That is ${long(over)} more than fits.`,
  ].filter((s): s is string => !!s)
  const days = v.outlook(7).days.slice(0, 7).map(d => { const mine = all.filter(x => x.day === d.iso && x.by >= t0 && !x.late && !x.handed); return { day: d.iso, due: mine.length, exams: mine.filter(x => x.exam).map(x => cut(x.title, 80)), over: d.over > 0 } })
  const total = days.reduce((n, d) => n + d.due, 0), full = [...days].sort((a, b) => b.due - a.due || a.day.localeCompare(b.day))[0], heavy = days.filter(d => d.over)
  const known = sure ? '' : ' that LifeOS knows of'
  const week = { say: `${total ? `${words(total)} deadline${total === 1 ? '' : 's'}` : `No deadline${known}`} in the next seven days${total > 1 && full.due > 1 && full.due < total ? `, ${lower(words(full.due)).toLowerCase()} of them ${/^(today|tomorrow)$/.test(on(full.day)) ? '' : 'on '}${on(full.day)}` : ''}.${heavy.length ? ` ${cap(list(heavy.map(d => on(d.day))))} ${heavy.length === 1 ? 'holds' : 'hold'} more work than fits.` : ''}`, days }

  // ---------------------------------------------------------------- the sentences at the top
  const ahead = today.items.filter(i => !i.task && !i.idea && !i.past && !i.done), next = ahead.find(i => !i.now && !i.free) ?? null, running = ahead.find(i => i.now && !i.free), exam = dueNow.find(d => d.exam && d.day === D0), one = dueNow[0], old = late.find(d => d.late)
  const say = [
    running ? `${running.title} runs until ${clock(running.end)}.` : next ? `Your ${today.items.some(i => i.past && !i.task) ? 'next' : 'first'} commitment is at ${clock(next.start)}: ${cut(next.title, 90)}.` : today.items.some(i => !i.task && !i.idea) ? 'Nothing with a fixed time is left today.' : 'Today has no fixed times.',
    exam ? `${cut(exam.title, 90)} is ${exam.line.when.replace(', ', ' at ')}${lateN ? `, and ${lateN === 1 ? 'one piece of work is' : `${many(lateN, '', 'pieces')} of work are`} late` : dueNow.length > 1 ? `, and ${dueNow.length === 2 ? 'one more deadline falls' : `${dueNow.length - 1} more deadlines fall`} in the next 24 hours` : ''}.`
      : dueNow.length ? `${dueNow.length === 1 ? `${cut(one.title, 90)} is due ${one.line.when.replace(/, no time given$/, '').replace(', ', ' at ')}` : `${words(dueNow.length)} deadlines fall in the next 24 hours`}${lateN ? `, and ${lateN === 1 ? 'one piece of work is' : `${words(lateN).toLowerCase()} pieces of work are`} late` : ''}.`
      : lateN ? `${lateN === 1 ? `${cut(old!.title, 90)} is late` : `${words(lateN)} pieces of work are late`}; nothing else${known} is due in the next 24 hours.` : `Nothing${known} is due in the next 24 hours.`,
    blind.length > 0 && `${list(blind)} ${blind.length === 1 ? 'is' : 'are'} not up to date, so something may be missing here.`,
  ].filter((s): s is string => !!s)

  return { state: blind.length ? 'partial' : 'ready', content: {
    v: 1, day: D0, say, sure, again: used.some((s, i) => s.enabled && !sources[i].sure && sources[i].act === 'try again'), sources,
    agenda: most(ahead.map((i): Line => ({ title: cut(i.title), when: i.start < 0 ? `until ${clock(i.end)}` : clockRange(i.start, i.end), why: join(cut(i.place, 80), !alike(i.area.name, i.title) && i.area.name, i.conflict && 'overlaps another'), path: i.external ? undefined : onDay(D0), url: i.item?.url, from: i.item?.from }))),
    allDay: most(today.allDay.map((i): Line => ({ title: cut(nameOf(i)), when: i.endDate > D0 ? `until ${on(i.endDate)}` : 'all day', path: i.source === 'external' ? undefined : onDay(D0), url: i.url, from: i.from }))),
    due: most(due.map(d => d.line)), late: most(late.map(d => d.line)), news: most(soon.map(w => w.line)), later: news.length - soon.length, changes: most([...classes, ...overlaps, ...events.map(c => c.line)]), first, prepare, room, week } }
}
/** Days since a briefing was made, for the ones that may be let go. */
export const oldBriefs = (rows: Briefing[], today: ISODate, keep = 30) => rows.filter(b => diffDays(b.day, today) > keep).map(b => b.id)
