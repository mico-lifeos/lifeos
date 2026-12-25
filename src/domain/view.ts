// What the screens show, worked out from the records, the clock and the settings. Pure: no React, no saving, nothing from a network.
// Every rule (next action, planning, levelling, grades, repeats) stays in its own module; this file only joins them into flat views.
import { STAGE_LABEL, stageOf } from './academics'
import { loadSentence } from './brief'
import { itemsInRange, layoutDay, markConflicts, nameOf, timedOn, type CalItem, type CalendarView } from './calendar'
import { addDays, clock, diffDays, formatDate, hhmm, localDate, localMinutes, minutesLabel, relativeDay, startOfWeek, zoned } from './dates'
import { computeGrades } from './grades'
import { cadence, dueToday, goalProgress, loggedOn, weekStatus } from './habits'
import { estimateAccuracy, projectProgress } from './insights'
import { ahead, applyMoves, level, workDay } from './level'
import { busySlots, dayLoad, freeSlots, needed, nextAction, planDay, windowFor, type Proposal, type Slot } from './plan'
import { describe } from './recurrence'
import { withoutDoubles } from './sources'
import { isDue } from './study'
import { compareTasks, dueDay, isOpen, isOverdue } from './tasks'
import type { ISODate, TableName, Tables, Task } from './types'

export const WORLD_TABLES = ['tasks', 'events', 'subjects', 'projects', 'categories', 'milestones', 'goals', 'habits', 'habit_logs', 'focus_sessions', 'academic_requirements', 'assessments', 'grading_categories', 'study_topics', 'inbox_items', 'terms'] as const satisfies readonly TableName[]
export type WorldData = { [T in (typeof WORLD_TABLES)[number]]: Tables[T][] }
export interface ViewSettings { default_calendar_view: CalendarView; plan_start: number; plan_end: number; default_estimate: number; daily_limit: number; week_start: number }
export interface World { data: WorldData; now: Date; tz: string; settings: ViewSettings; /** Read-only items of connected calendars. */ external?: CalItem[]; /** How much longer work takes than estimated; 1 = as estimated. */ pace?: number; /** Put aside with “Not now”: not suggested, still listed. */ skip?: ReadonlySet<string> }

export const GROUPS = ['Late', 'Today', 'Tomorrow', 'Next 7 days', 'Later', 'No day yet', 'Waiting', 'Done'] as const
export type Group = (typeof GROUPS)[number]
/** “Today” in the middle of a sentence. */
export const lower = (s: string) => s.replace(/^(Today|Tomorrow|Yesterday)/, m => m.toLowerCase())
/** An exam, quiz or recitation happens at a moment; the work for it is another task. */
const MOMENTS = ['exam', 'quiz', 'recitation']

export function view({ data: db, now, tz, settings: S, external = [], pace = 1, skip }: World) {
  const D0 = localDate(now, tz), minute = localMinutes(now, tz)
  const by = <T extends { id: string }>(rows: T[]) => new Map(rows.map(r => [r.id, r]))
  const group = <T, K>(rows: T[], key: (r: T) => K) => { const m = new Map<K, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]) } return m }
  const subjectOf = by(db.subjects), projectOf = by(db.projects), categoryOf = by(db.categories), taskOf = by(db.tasks), eventOf = by(db.events)
  const reqOf = new Map(db.academic_requirements.map(r => [r.task_id, r])), stepsOf = group(db.tasks.filter(t => t.parent_id), t => t.parent_id!)
  const top = db.tasks.filter(t => !t.parent_id)
  const rank = compareTasks(now, tz), wanted = skip?.size ? db.tasks.filter(t => !skip.has(t.id)) : db.tasks

  const day_ = (d: ISODate) => (diffDays(D0, d) > 6 || d < D0 ? formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' }) : relativeDay(d, D0))
  function area(subject: string | null, project: string | null, category: string | null) {
    const s = subject && subjectOf.get(subject), p = project && projectOf.get(project), c = category && categoryOf.get(category)
    return p ? { id: p.id, name: p.name, kind: 'project' as const, color: null } : s ? { id: s.id, name: s.name, kind: 'subject' as const, color: s.color } : c ? { id: c.id, name: c.name, kind: 'category' as const, color: c.color } : { id: '', name: '', kind: 'none' as const, color: null }
  }

  const seen = new Map<string, ReturnType<typeof makeTask>>()
  function makeTask(t: Task) {
    const due = dueDay(t, tz), late = isOverdue(t, now, tz), lateBy = late && due ? diffDays(due, D0) : 0
    const placed = t.scheduled_start ? localDate(t.scheduled_start, tz) : null, start = t.scheduled_start ? localMinutes(t.scheduled_start, tz) : null
    const minutes = t.scheduled_start && t.scheduled_end ? Math.round((+new Date(t.scheduled_end) - +new Date(t.scheduled_start)) / 60_000) : t.estimate_min ?? S.default_estimate
    const dueTime = t.due_at ? localMinutes(t.due_at, tz) : null, req = reqOf.get(t.id), stage = req ? stageOf(t, req) : null, day = workDay(t, D0, tz)
    const when = (d: ISODate) => lower(d < D0 ? relativeDay(d, D0) : day_(d))
    return {
      id: t.id, raw: t, title: t.title, notes: t.notes ?? '', done: !isOpen(t), waiting: t.status === 'waiting', started: t.status === 'in_progress', priority: t.priority,
      area: area(t.subject_id, t.project_id, t.category_id), est: t.estimate_min, minutes, takes: t.estimate_min ? minutesLabel(t.estimate_min) : `about ${minutesLabel(S.default_estimate)}`,
      due, dueTime, late, lateBy, day, placed, start, end: start === null ? null : start + minutes,
      dueText: !due ? 'no deadline' : late ? (lateBy > 0 ? `${lateBy} day${lateBy > 1 ? 's' : ''} late` : `was due at ${clock(dueTime!)}`) : `due ${when(due)}${dueTime !== null && dueTime !== 1439 ? `, ${clock(dueTime)}` : ''}`,
      whenText: start !== null && placed! >= D0 ? `${when(placed!)}, ${clock(start)}` : t.focus_date && t.focus_date >= D0 ? when(t.focus_date) : '',
      steps: (stepsOf.get(t.id) ?? []).slice().sort((a, b) => a.sort_order - b.sort_order).map(x => ({ id: x.id, title: x.title, done: !isOpen(x) })),
      repeat: t.recurrence ? describe(t.recurrence) : '', type: req?.requirement_type ?? null, moment: !!req && MOMENTS.includes(req.requirement_type), stage, stageLabel: stage ? STAGE_LABEL[stage] : '',
      group: (!isOpen(t) ? 'Done' : t.status === 'waiting' ? 'Waiting' : late ? 'Late' : !day ? 'No day yet' : day === D0 ? 'Today' : day === addDays(D0, 1) ? 'Tomorrow' : diffDays(D0, day) < 7 ? 'Next 7 days' : 'Later') as Group,
    }
  }
  const taskView = (t: Task) => { let v = seen.get(t.id); if (!v) seen.set(t.id, (v = makeTask(t))); return v }

  const items = (from: ISODate, to: ISODate) => { const own = itemsInRange(db.events, db.tasks, from, to, tz); return markConflicts([...own, ...withoutDoubles(external.filter(i => i.date <= to && i.endDate >= from), own)]) }
  function itemView(i: CalItem & { lane?: number; lanes?: number }, d: ISODate) {
    const e = i.source === 'event' ? eventOf.get(i.sourceId) : undefined, t = i.source === 'task' ? taskOf.get(i.sourceId) : undefined
    const start = i.startMin!, end = i.endMin!
    return { key: i.key, id: i.sourceId, item: i as CalItem | null, task: i.source === 'task', external: i.source === 'external', kind: i.kind as string, title: nameOf(i), start, end, len: end - start, lane: i.lane ?? 0, lanes: i.lanes ?? 1,
      place: e?.location || i.place || '', area: t ? area(t.subject_id, t.project_id, t.category_id) : area(i.subjectId, null, i.categoryId),
      done: !!i.done, free: !!i.free, past: d < D0 || (d === D0 && end <= minute), now: d === D0 && start <= minute && end > minute, conflict: !!i.conflict, repeats: i.recurring, idea: false, why: '' }
  }

  /** One day: what is fixed, what is placed, what is free, and what still has no time. */
  function day(d: ISODate = D0, ideas: Proposal[] = []) {
    const all = items(d, d), timed = layoutDay(timedOn(all, d).filter(i => i.kind !== 'deadline' && i.endMin !== undefined)).map(i => itemView(i, d))
    const extra = ideas.map(p => { const start = localMinutes(p.start, tz); return { key: `i:${p.task.id}`, id: p.task.id, item: null, task: true, external: false, kind: 'idea', title: p.task.title, start, end: start + p.minutes, len: p.minutes, lane: 0, lanes: 1, place: '',
      area: area(p.task.subject_id, p.task.project_id, p.task.category_id), done: false, free: false, past: false, now: false, conflict: false, repeats: false, idea: true, why: p.why } })
    const free = (win: Slot) => freeSlots(busySlots(all, d, win).concat(extra.map(x => ({ start: x.start, end: x.end }))).sort((a, b) => a.start - b.start), win)
    const mine = top.filter(t => isOpen(t) && t.status !== 'waiting' && workDay(t, D0, tz) === d)
    const ahead_ = (t: Task) => !!t.scheduled_start && !!t.scheduled_end && (localDate(t.scheduled_start, tz) > D0 || (localDate(t.scheduled_start, tz) === D0 && new Date(t.scheduled_end) > now))
    return {
      iso: d, today: d === D0, past: d < D0, items: [...timed, ...extra].sort((a, b) => a.start - b.start || a.end - b.end),
      /** Due that day, without what already stands in the day with a time. */
      due: top.filter(t => isOpen(t) && dueDay(t, tz) === d).map(taskView).filter(t => t.placed !== d || t.start === null),
      /** Coursework from outside that is due that day and that no task here stands for. */
      course: all.filter(i => i.kind === 'deadline' && i.source === 'external'),
      allDay: all.filter(i => i.allDay && i.kind !== 'deadline'), load: dayLoad(db.tasks, all, d, now, tz, S, pace), start: S.plan_start, end: S.plan_end,
      gaps: free({ ...windowFor(d, now, tz, S), ...(d === D0 && { start: Math.min(S.plan_end, Math.max(S.plan_start, minute)) }) }), open: free({ start: S.plan_start, end: S.plan_end }),
      /** Work for that day that has no time yet. */
      loose: mine.filter(t => !ahead_(t) && !(MOMENTS.includes(reqOf.get(t.id)?.requirement_type ?? '') && !t.estimate_min)).sort(rank).map(taskView),
    }
  }

  /** What the user should know this minute. */
  function moment() {
    const d = day(), live = d.items.filter(i => !i.done && !i.free), pick = nextAction(wanted, items(D0, D0), now, tz, S.default_estimate, pace)
    const task = pick ? taskView(pick.task) : null, cur = live.find(i => i.now && !i.task) ?? live.find(i => i.now) ?? null, next = live.find(i => i.start > minute) ?? null
    // `same`: what the day holds next is the task itself, once it has a time. Then one sentence is enough.
    const base = { task, why: pick?.why ?? [], next, current: cur, same: !!task && (cur ?? next)?.id === task.id, tomorrow: day(addDays(D0, 1)).items.find(i => !i.done) ?? null, fits: false }
    if (!db.tasks.length && !db.events.length && !external.length) return { ...base, kind: 'empty' as const, minutes: 0 }
    if (cur) return { ...base, kind: 'in' as const, minutes: cur.end - minute }
    if (minute >= S.plan_end && !next) return { ...base, kind: 'over' as const, minutes: 0 }
    const minutes = (next ? next.start : S.plan_end) - minute
    return { ...base, kind: next ? ('gap' as const) : ('open' as const), minutes, fits: !!pick && needed(pick.task, S.default_estimate, pace) <= minutes }
  }

  const lines = (days = 14, from = D0) => ahead({ tasks: db.tasks, items: items(from, addDays(from, days)), reqs: db.academic_requirements, from, days, now, tz, settings: S })
  /** Work against room, day by day, with the headline for it. `moves` = the levelling that would help; nothing is saved until it is kept. */
  function outlook(days = 14, preview = false, from = D0) {
    const before = lines(days, from), moves = level(before, D0, tz), after = preview ? applyMoves(before, moves) : before
    return { say: loadSentence(after, D0, preview ? moves.length : null), days: after.map(l => ({ iso: l.day, total: l.total, capacity: l.capacity, committed: l.committed, over: l.over, work: l.work.map(w => ({ id: w.task.id, title: w.task.title, minutes: w.minutes, assumed: w.assumed, placed: w.placed })), exams: l.moments.map(t => ({ id: t.id, title: t.title })) })), moves }
  }

  const subject = (id: string) => {
    const s = subjectOf.get(id); if (!s) return null
    const marks = db.assessments.filter(a => a.subject_id === id), cats = db.grading_categories.filter(c => c.subject_id === id).sort((a, b) => a.sort_order - b.sort_order)
    const grade = computeGrades(cats, marks, s.grading_method, s.target_percent), work = top.filter(t => t.subject_id === id).map(taskView)
    const week = startOfWeek(D0, S.week_start), classes = db.events.filter(e => e.subject_id === id && e.kind === 'class')
    return { id, raw: s, name: s.name, code: s.code, target: s.target_percent, grade, marks, cats: grade.categories.map(c => ({ ...c, marks: marks.filter(m => m.category_id === c.id) })), loose: marks.filter(m => !cats.some(c => c.id === m.category_id)),
      work: work.filter(t => !t.done).sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9')), handed: work.filter(t => t.done),
      topics: db.study_topics.filter(t => t.subject_id === id).sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)).map(t => ({ id: t.id, raw: t, title: t.title, due: isDue(t, D0), next: t.status === 'mastered' ? 'mastered' : t.next_review_on ? lower(t.next_review_on < D0 ? 'today' : day_(t.next_review_on)) : 'not started' })),
      classes, meets: items(week, addDays(week, 6)).filter(i => i.kind === 'class' && i.subjectId === id && !i.allDay).map(i => `${formatDate(i.date, { weekday: 'short' })} ${clock(i.startMin!)}`) }
  }
  const project = (id: string) => {
    const p = projectOf.get(id); if (!p) return null
    const all = top.filter(t => t.project_id === id), open = all.filter(isOpen).sort(rank).map(taskView)
    return { id, raw: p, name: p.name, deadline: p.deadline ? lower(day_(p.deadline)) : '', late: !!p.deadline && p.deadline < D0 && p.status !== 'completed', progress: projectProgress(p, db.milestones, db.tasks), open, done: all.filter(t => t.status === 'completed').length, next: open.find(t => !t.waiting) ?? null,
      milestones: db.milestones.filter(m => m.project_id === id).sort((a, b) => a.sort_order - b.sort_order).map(m => ({ id: m.id, raw: m, title: m.title, done: !!m.completed_at, due: m.due_date ? lower(day_(m.due_date)) : '' })) }
  }

  return {
    D0, minute, now, tz, S, pace, db, dayName: day_, area, taskView, task: (id: string) => { const t = taskOf.get(id); return t ? taskView(t) : null }, items, day, moment, outlook, subject, project,
    /** An instant from a day and minutes after midnight. */ at: (d: ISODate, m: number) => zoned(d, hhmm(m), tz),
    week: (d: ISODate = D0) => { const m = startOfWeek(d, S.week_start); return Array.from({ length: 7 }, (_, i) => day(addDays(m, i))) },
    proposals: () => planDay({ tasks: wanted, items: items(D0, D0), day: D0, now, tz, settings: S, factor: pace }),
    subjects: db.subjects.filter(s => !s.archived).sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at)),
    projects: db.projects.filter(p => p.status !== 'archived' && p.status !== 'completed').sort((a, b) => (a.deadline ?? '9').localeCompare(b.deadline ?? '9') || a.name.localeCompare(b.name)),
    habits: () => db.habits.filter(h => !h.archived).sort((a, b) => a.sort_order - b.sort_order).map(h => { const w = weekStatus(h, db.habit_logs, D0, S.week_start); return { id: h.id, raw: h, name: h.name, cadence: cadence(h), due: dueToday(h, db.habit_logs, D0, S.week_start), today: !!loggedOn(h, db.habit_logs, D0), ...w } }),
    goals: () => db.goals.filter(g => g.status !== 'dropped').map(g => ({ id: g.id, raw: g, title: g.title, progress: goalProgress(g, db.projects, db.milestones, db.tasks) })),
    /** Open work, the most pressing first. */
    open: () => top.filter(t => isOpen(t) && t.status !== 'waiting').sort(rank).map(taskView),
    /** What could fill a stretch of that length: no time of its own yet, and not an exam that happens at its own moment. */
    fitting: (minutes: number, most = 5) => top.filter(t => isOpen(t) && t.status !== 'waiting' && !(t.scheduled_end && new Date(t.scheduled_end) > now) && !MOMENTS.includes(reqOf.get(t.id)?.requirement_type ?? '') && needed(t, S.default_estimate, pace) <= minutes).sort(rank).slice(0, most).map(taskView),
    inbox: () => db.inbox_items.filter(i => !i.processed_at).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    recall: () => db.study_topics.filter(t => isDue(t, D0) && !subjectOf.get(t.subject_id)?.archived),
    accuracy: () => estimateAccuracy(db.tasks, db.focus_sessions),
    doneToday: () => top.filter(t => t.completed_at && localDate(t.completed_at, tz) === D0).sort((a, b) => b.completed_at!.localeCompare(a.completed_at!)).map(taskView),
    counts: () => { const v = top.filter(isOpen).map(taskView); return { late: v.filter(t => t.late).length, open: v.filter(t => !t.waiting).length, today: v.filter(t => t.group === 'Late' || t.group === 'Today').length, waiting: v.filter(t => t.waiting).length } },
  }
}
export type View = ReturnType<typeof view>
export type TaskView = ReturnType<View['taskView']>
export type DayView = ReturnType<View['day']>
export type ItemView = DayView['items'][number]
export type SubjectView = NonNullable<ReturnType<View['subject']>>

/** The hours shown: the planning hours, wider when something starts earlier or ends later. */
export function frame(days: DayView[]): [number, number] {
  let a = Math.min(...days.map(d => d.start)), b = Math.max(...days.map(d => d.end))
  for (const d of days) for (const i of d.items) { a = Math.min(a, Math.floor(i.start / 60) * 60); b = Math.max(b, Math.ceil(Math.min(i.end, 1440) / 60) * 60) }
  return [Math.max(0, a), b]
}
