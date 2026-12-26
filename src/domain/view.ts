// What the screens show, worked out from the records, the clock and the settings. Pure: no React, no saving, nothing from a network.
// Every rule (next action, planning, levelling, grades, repeats) stays in its own module; this file only joins them into flat views.
import { STAGE_LABEL, stageOf } from './academics'
import { loadSentence } from './brief'
import { eventItems, examWords, layoutDay, markConflicts, nameOf, taskItems, timedOn, type CalItem, type CalendarView } from './calendar'
import { addDays, clock, clockRange, diffDays, formatDate, hhmm, localDate, localMinutes, minutesLabel, relativeDay, startOfWeek, zoned } from './dates'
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
/** An event from outside whose title says that it is one. */
const EXAM = /\b(?:exam(?:ination)?s?|quiz(?:zes)?|midterms?|prelims?|finals|long test)\b/i
/** “9:00 AM to 11:00 AM”, or “from 9:00 AM” where nobody said when it ends. */
export const hoursOf = (i: { start: number; end: number; openEnd?: boolean }) => (i.openEnd ? `from ${clock(i.start)}` : clockRange(i.start, i.end))

export function view({ data: db, now, tz, settings: S, external = [], pace = 1, skip }: World) {
  const D0 = localDate(now, tz), minute = localMinutes(now, tz)
  const by = <T extends { id: string }>(rows: T[]) => new Map(rows.map(r => [r.id, r]))
  const group = <T, K>(rows: T[], key: (r: T) => K) => { const m = new Map<K, T[]>(); for (const r of rows) { const k = key(r), l = m.get(k); if (l) l.push(r); else m.set(k, [r]) } return m }
  const subjectOf = by(db.subjects), projectOf = by(db.projects), categoryOf = by(db.categories), taskOf = by(db.tasks), eventOf = by(db.events)
  const reqOf = new Map(db.academic_requirements.map(r => [r.task_id, r])), stepsOf = group(db.tasks.filter(t => t.parent_id), t => t.parent_id!)
  const top = db.tasks.filter(t => !t.parent_id)
  const isMoment = (t: Task) => MOMENTS.includes(reqOf.get(t.id)?.requirement_type ?? '')
  /** It takes place at a clock time: a fixed part of its day. */
  const isFixed = (t: Task) => isMoment(t) && !!t.due_at && localMinutes(t.due_at, tz) !== 1439
  /** The time planned for it is the exam itself when it covers the start. */
  const spans = (t: Task) => !!t.due_at && !!t.scheduled_start && !!t.scheduled_end && Date.parse(t.scheduled_start) <= Date.parse(t.due_at) && Date.parse(t.scheduled_end) > Date.parse(t.due_at)
  /** When it is over. Where nobody said how long it takes, two hours for an exam and one for a quiz keep its place. */
  const overAt = (t: Task) => (spans(t) ? Date.parse(t.scheduled_end!) : Date.parse(t.due_at!) + (t.estimate_min ?? (reqOf.get(t.id)!.requirement_type === 'exam' ? 120 : 60)) * 60_000)
  /** An exam is nothing to start, plan or move. Only on a day or at a time chosen before it, it stands for the work for it. */
  function isWork(t: Task) {
    if (!isMoment(t)) return true
    const due = dueDay(t, tz)
    return (!!t.focus_date && t.focus_date >= D0 && (!due || t.focus_date < due)) || (!!t.scheduled_end && Date.parse(t.scheduled_end) > +now && !spans(t))
  }
  // One with a length but no clock time still takes its part of the day.
  const rank = compareTasks(now, tz), wanted = db.tasks.filter(t => isWork(t) && !skip?.has(t.id)), asLoad = db.tasks.filter(t => isWork(t) || (!!t.estimate_min && !isFixed(t)))

  const day_ = (d: ISODate) => (diffDays(D0, d) > 6 || d < D0 ? formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' }) : relativeDay(d, D0))
  function area(subject: string | null, project: string | null, category: string | null) {
    const s = subject && subjectOf.get(subject), p = project && projectOf.get(project), c = category && categoryOf.get(category)
    return p ? { id: p.id, name: p.name, kind: 'project' as const, color: null } : s ? { id: s.id, name: s.name, kind: 'subject' as const, color: s.color } : c ? { id: c.id, name: c.name, kind: 'category' as const, color: c.color } : { id: '', name: '', kind: 'none' as const, color: null }
  }

  const seen = new Map<string, ReturnType<typeof makeTask>>()
  function makeTask(t: Task) {
    const due = dueDay(t, tz), held = isMoment(t), late = isOverdue(t, now, tz) && !(isFixed(t) && +now < overAt(t)), lateBy = late && due ? diffDays(due, D0) : 0
    const placed = t.scheduled_start ? localDate(t.scheduled_start, tz) : null, start = t.scheduled_start ? localMinutes(t.scheduled_start, tz) : null
    const minutes = t.scheduled_start && t.scheduled_end ? Math.round((+new Date(t.scheduled_end) - +new Date(t.scheduled_start)) / 60_000) : t.estimate_min ?? S.default_estimate
    const dueTime = t.due_at ? localMinutes(t.due_at, tz) : null, req = reqOf.get(t.id), stage = req ? stageOf(t, req) : null, day = workDay(t, D0, tz)
    const when = (d: ISODate) => lower(d < D0 ? relativeDay(d, D0) : day_(d))
    return {
      id: t.id, raw: t, title: t.title, /** An exam says that it is one. */ name: held ? nameOf({ kind: 'exam', title: t.title, what: req!.requirement_type }) : t.title, notes: t.notes ?? '', done: !isOpen(t), waiting: t.status === 'waiting', started: t.status === 'in_progress', priority: t.priority,
      area: area(t.subject_id, t.project_id, t.category_id), est: t.estimate_min, minutes, takes: t.estimate_min ? minutesLabel(t.estimate_min) : `about ${minutesLabel(S.default_estimate)}`,
      due, dueTime, late, lateBy, day, placed, start, end: start === null ? null : start + minutes,
      dueText: !due ? (held ? 'no date yet' : 'no deadline') : late ? (held ? `was ${lateBy > 0 ? when(due) : `at ${clock(dueTime!)}`}` : lateBy > 0 ? `${lateBy} day${lateBy > 1 ? 's' : ''} late` : `was due at ${clock(dueTime!)}`) : `${held ? '' : 'due '}${when(due)}${dueTime !== null && dueTime !== 1439 ? `, ${clock(dueTime)}` : ''}`,
      whenText: start !== null && placed! >= D0 ? `${when(placed!)}, ${clock(start)}` : t.focus_date && t.focus_date >= D0 ? when(t.focus_date) : '',
      steps: (stepsOf.get(t.id) ?? []).slice().sort((a, b) => a.sort_order - b.sort_order).map(x => ({ id: x.id, title: x.title, done: !isOpen(x) })),
      repeat: t.recurrence ? describe(t.recurrence) : '', type: req?.requirement_type ?? null, moment: held, stage, stageLabel: stage ? STAGE_LABEL[stage] : '',
      group: (!isOpen(t) ? 'Done' : t.status === 'waiting' ? 'Waiting' : late ? 'Late' : !day ? 'No day yet' : day === D0 ? 'Today' : day === addDays(D0, 1) ? 'Tomorrow' : diffDays(D0, day) < 7 ? 'Next 7 days' : 'Later') as Group,
    }
  }
  const taskView = (t: Task) => { let v = seen.get(t.id); if (!v) seen.set(t.id, (v = makeTask(t))); return v }

  /** The same exam, kept as school work and in the calendar. In doubt they are two: another subject, another start, or other words. */
  function sameExam(t: Task, i: CalItem) {
    const at = isFixed(t) ? localMinutes(t.due_at!, tz) : null, both = at !== null && !i.allDay, mine = !!t.subject_id && t.subject_id === i.subjectId
    if ((t.subject_id && i.subjectId && !mine) || (both && i.startMin !== at)) return false
    const s = both || mine ? subjectOf.get(t.subject_id ?? i.subjectId ?? '') : null
    return (both && mine && i.kind === 'exam') || examWords(t.title, s) === examWords(i.title, s)
  }
  /** Everything with a place in these days. An exam kept as school work is a fixed part of its day, unless the calendar already has it there. */
  function items(from: ISODate, to: ISODate): CalItem[] {
    const own = [...eventItems(db.events, from, to, tz), ...taskItems(db.tasks, from, to, tz)], all = [...own, ...withoutDoubles(external.filter(i => i.date <= to && i.endDate >= from), own)]
    return markConflicts(all.flatMap((i): CalItem[] => {
      const t = i.source === 'task' && !i.done ? taskOf.get(i.sourceId) : undefined
      if (!t || !isFixed(t) || (i.kind === 'block') !== spans(t)) return [i]
      if (all.some(o => o.source !== 'task' && !o.allDay && o.kind !== 'deadline' && o.date === dueDay(t, tz) && (o.kind === 'exam' || o.source === 'external') && sameExam(t, o))) return i.kind === 'block' ? [] : [i]
      if (i.kind === 'block') return [{ ...i, kind: 'exam', title: taskView(t).name }]
      const end = overAt(t)
      return [{ ...i, key: `q:${t.id}`, kind: 'exam', title: taskView(t).name, end: new Date(end).toISOString(), endMin: i.startMin! + Math.round((end - Date.parse(t.due_at!)) / 60_000), endDate: localDate(new Date(end - 1), tz), openEnd: !t.estimate_min }]
    }))
  }
  /** Every exam, quiz and recitation of these days that is not over, each once: kept as school work, in the calendar, or both. */
  function exams(from: ISODate = D0, to: ISODate = addDays(D0, 21)) {
    const tests = top.filter(isMoment), out = tests.filter(t => isOpen(t)).map(taskView).flatMap(t => (t.due && !t.late && t.due >= from && t.due <= to ? [{ key: t.id, day: t.due, at: t.dueTime === 1439 ? null : t.dueTime, title: t.name, subject: t.raw.subject_id, task: t as ReturnType<typeof makeTask> | null, item: null as CalItem | null }] : []))
    for (const i of items(from, to)) {
      if (!(i.source === 'event' ? i.kind === 'exam' : i.source === 'external' && i.kind !== 'deadline' && EXAM.test(i.title)) || (i.end && Date.parse(i.end) <= +now) || tests.some(t => !isOpen(t) && dueDay(t, tz) === i.date && sameExam(t, i))) continue
      const twin = out.find(x => x.task && !x.item && x.day === i.date && sameExam(x.task.raw, i)), at = i.allDay || i.date < from ? null : i.startMin!
      if (twin) { twin.item = i; twin.at ??= at } else out.push({ key: i.key, day: i.date < from ? from : i.date, at, title: nameOf(i), subject: i.subjectId, task: null, item: i })
    }
    return out.sort((a, b) => a.day.localeCompare(b.day) || (a.at ?? 1440) - (b.at ?? 1440))
  }
  function itemView(i: CalItem & { lane?: number; lanes?: number }, d: ISODate) {
    const e = i.source === 'event' ? eventOf.get(i.sourceId) : undefined, t = i.source === 'task' ? taskOf.get(i.sourceId) : undefined
    const start = i.startMin!, end = i.endMin!
    return { key: i.key, id: i.sourceId, item: i as CalItem | null, task: i.source === 'task', external: i.source === 'external', kind: i.kind as string, title: nameOf(i), start, end, len: end - start, lane: i.lane ?? 0, lanes: i.lanes ?? 1,
      place: e?.location || i.place || '', area: t ? area(t.subject_id, t.project_id, t.category_id) : area(i.subjectId, null, i.categoryId),
      done: !!i.done, free: !!i.free, past: d < D0 || (d === D0 && end <= minute), now: d === D0 && start <= minute && end > minute, conflict: !!i.conflict, openEnd: !!i.openEnd, repeats: i.recurring, idea: false, why: '' }
  }

  /** One day: what is fixed, what is placed, what is free, and what still has no time. */
  function day(d: ISODate = D0, ideas: Proposal[] = []) {
    const all = items(d, d), timed = layoutDay(timedOn(all, d).filter(i => i.kind !== 'deadline' && i.endMin !== undefined)).map(i => itemView(i, d))
    const extra = ideas.map(p => { const start = localMinutes(p.start, tz); return { key: `i:${p.task.id}`, id: p.task.id, item: null, task: true, external: false, kind: 'idea', title: p.task.title, start, end: start + p.minutes, len: p.minutes, lane: 0, lanes: 1, place: '',
      area: area(p.task.subject_id, p.task.project_id, p.task.category_id), done: false, free: false, past: false, now: false, conflict: false, openEnd: false, repeats: false, idea: true, why: p.why } })
    const free = (win: Slot) => freeSlots(busySlots(all, d, win).concat(extra.map(x => ({ start: x.start, end: x.end }))).sort((a, b) => a.start - b.start), win)
    const mine = top.filter(t => isWork(t) && isOpen(t) && t.status !== 'waiting' && workDay(t, D0, tz) === d), held = top.filter(t => isMoment(t) && isOpen(t) && dueDay(t, tz) === d)
    const ahead_ = (t: Task) => !!t.scheduled_start && !!t.scheduled_end && (localDate(t.scheduled_start, tz) > D0 || (localDate(t.scheduled_start, tz) === D0 && new Date(t.scheduled_end) > now))
    return {
      iso: d, today: d === D0, past: d < D0, items: [...timed, ...extra].sort((a, b) => a.start - b.start || Number(b.kind === 'exam') - Number(a.kind === 'exam') || a.end - b.end),
      /** Due that day, without what already stands in the day with a time. */
      due: top.filter(t => isOpen(t) && dueDay(t, tz) === d && !held.includes(t)).map(taskView).filter(t => t.placed !== d || t.start === null),
      /** Exams of that day whose time nobody gave, unless the calendar already shows them. */
      exams: held.filter(t => !isFixed(t) && !all.some(i => i.kind === 'exam' && i.source === 'event' && sameExam(t, i))).map(taskView),
      /** Coursework from outside that is due that day and that no task here stands for. */
      course: all.filter(i => i.kind === 'deadline' && i.source === 'external'),
      allDay: all.filter(i => i.allDay && i.kind !== 'deadline' && !(i.kind === 'exam' && held.some(t => isFixed(t) && sameExam(t, i)))), load: dayLoad(asLoad.filter(t => !(isFixed(t) && held.includes(t))), all, d, now, tz, S, pace), start: S.plan_start, end: S.plan_end,
      gaps: free({ ...windowFor(d, now, tz, S), ...(d === D0 && { start: Math.min(S.plan_end, Math.max(S.plan_start, minute)) }) }), open: free({ start: S.plan_start, end: S.plan_end }),
      /** Work for that day that has no time yet. */
      loose: mine.filter(t => !ahead_(t)).sort(rank).map(taskView),
    }
  }

  /** What the user should know this minute. */
  function moment() {
    const d = day(), live = d.items.filter(i => !i.done && !i.free), pick = nextAction(wanted, items(D0, D0), now, tz, S.default_estimate, pace)
    const task = pick ? taskView(pick.task) : null, cur = live.find(i => i.now && i.kind === 'exam') ?? live.find(i => i.now && !i.task) ?? live.find(i => i.now) ?? null, next = live.find(i => i.start > minute) ?? null
    // `same`: what the day holds next is the task itself, once it has a time. Then one sentence is enough.
    const base = { task, why: pick?.why ?? [], next, current: cur, same: !!task && (cur ?? next)?.id === task.id, tomorrow: day(addDays(D0, 1)).items.find(i => !i.done) ?? null, fits: false }
    if (!db.tasks.length && !db.events.length && !external.length) return { ...base, kind: 'empty' as const, minutes: 0 }
    if (cur) return { ...base, kind: 'in' as const, minutes: cur.end - minute }
    if (minute >= S.plan_end && !next) return { ...base, kind: 'over' as const, minutes: 0 }
    const minutes = (next ? next.start : S.plan_end) - minute
    return { ...base, kind: next ? ('gap' as const) : ('open' as const), minutes, fits: !!pick && needed(pick.task, S.default_estimate, pace) <= minutes }
  }

  // An exam with a length counts as work of its day there, so its place in the day must not count again.
  const twice = (i: CalItem) => { const t = i.source === 'task' && i.kind === 'exam' ? taskOf.get(i.sourceId)! : null; return !!t && (t.scheduled_start ? spans(t) : !!t.estimate_min) }
  const lines = (days = 14, from = D0) => ahead({ tasks: db.tasks, items: items(from, addDays(from, days)).filter(i => !twice(i)), reqs: db.academic_requirements, from, days, now, tz, settings: S })
  /** Work against room, day by day, with the headline for it. `moves` = the levelling that would help; nothing is saved until it is kept. */
  function outlook(days = 14, preview = false, from = D0) {
    const before = lines(days, from), moves = level(before, D0, tz), after = preview ? applyMoves(before, moves) : before, tests = exams(from, addDays(from, days))
    return { say: loadSentence(after, D0, preview ? moves.length : null), days: after.map(l => ({ iso: l.day, total: l.total, capacity: l.capacity, committed: l.committed, over: l.over, work: l.work.map(w => ({ id: w.task.id, title: w.task.title, minutes: w.minutes, assumed: w.assumed, placed: w.placed })), exams: tests.filter(x => x.day === l.day).map(x => ({ id: x.key, title: x.title })) })), moves }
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
    D0, minute, now, tz, S, pace, db, dayName: day_, area, taskView, task: (id: string) => { const t = taskOf.get(id); return t ? taskView(t) : null }, items, exams, day, moment, outlook, subject, project,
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
    fitting: (minutes: number, most = 5) => top.filter(t => isOpen(t) && t.status !== 'waiting' && !(t.scheduled_end && new Date(t.scheduled_end) > now) && !isMoment(t) && needed(t, S.default_estimate, pace) <= minutes).sort(rank).slice(0, most).map(taskView),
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
