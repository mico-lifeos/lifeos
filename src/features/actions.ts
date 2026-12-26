// Everything that can be done to a piece of work, each with one sentence that says what happened and an Undo that puts the exact old values back.
import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBackend, useSettings, useWrite } from '../data/store'
import { STAGE_LABEL, toStage, type Stage } from '../domain/academics'
import type { CalItem } from '../domain/calendar'
import { clock, localDate, localMinutes, localTime, minutesLabel, relativeDay, today, hhmm, zoned } from '../domain/dates'
import { loggedOn } from '../domain/habits'
import { canonical, stableId } from '../domain/ids'
import type { Move } from '../domain/level'
import type { Proposal } from '../domain/plan'
import { nextTaskOccurrence, taskBaseDate } from '../domain/recurrence'
import { DEFAULT_LADDER, review } from '../domain/study'
import { SOURCE, type Shown } from '../domain/sources'
import { isOpen, isOverdue, safeUrl } from '../domain/tasks'
import { FOREIGN_KEYS, KEY, type AcademicRequirement, type Assessment, type CalendarEvent, type Habit, type HabitLog, type ISODate, type InboxItem, type SourceItem, type StudyTopic, type Subject, type TableName, type Tables, type Task, type TaskStatus } from '../domain/types'
import { lower } from '../domain/view'
import { arrive, swing } from '../app/motion'
import { toast } from '../ui/toast'

/** What a new occurrence takes from the one before it; the same columns as complete_task in the database. */
const COPIED = ['kind', 'title', 'notes', 'priority', 'category_id', 'project_id', 'subject_id', 'topic_id', 'estimate_min', 'recurrence', 'series_id', 'links', 'sort_order'] as const
/** A long title is cut, so the message and its Undo stay readable. */
export const quoted = (s: string) => `“${s.length > 48 ? `${s.slice(0, 46).trimEnd()}…` : s}”`
const plural = (n: number, one = 'task') => `${n} ${one}${n === 1 ? '' : 's'}`
/** A record as it was, ready to be put back. The day it was made stays; the rest is the store's. */
const bare = <T extends object>(r: T) => { const { user_id: _u, updated_at: _m, ...rest } = r as Record<string, unknown>; return rest as Partial<T> }
/** Whether a field still holds what was written. The database writes an instant in its own way. */
const holds = (now: unknown, wrote: unknown) => canonical(now ?? null) === canonical(wrote ?? null)
  || (typeof now === 'string' && typeof wrote === 'string' && /^\d{4}-\d\d-\d\dT/.test(wrote) && +new Date(now) === +new Date(wrote))
type Step<T extends TableName> = { key: string; name: string; was: Partial<Tables[T]>; wrote: Partial<Tables[T]> }
type Link = { from: TableName; column: string; key: string; id: string }

export function useTaskActions() {
  const write = useWrite()
  const backend = useBackend()
  const qc = useQueryClient()
  const { timezone: tz, default_estimate, review_ladder } = useSettings()

  return useMemo(() => {
    const d0 = () => today(tz)
    const dayName = (d: ISODate) => lower(relativeDay(d, d0()))
    const undo = (run: () => unknown) => ({ label: 'Undo', run: () => void run() })
    const rows = <T extends TableName>(t: T) => qc.getQueryData<Tables[T][]>(['table', t]) ?? []
    /** All of a table: what is loaded, else asked for. */
    const every = async <T extends TableName>(t: T): Promise<Tables[T][]> => qc.getQueryData<Tables[T][]>(['table', t]) ?? await backend.list(t).catch(() => [])
    const field = (r: object | undefined, k: string) => (r as Record<string, unknown> | undefined)?.[k]
    const find = (t: TableName, key: string) => (rows(t) as object[]).find(r => field(r, KEY[t]) === key)

    /** Undo of a change: the old values come back where what was written still stands. Anything newer stays, and the owner is told. */
    async function restore<T extends TableName>(table: T, steps: Step<T>[]) {
      const newer = steps.filter(s => { const x = find(table, s.key); return !x || Object.entries(s.wrote).some(([k, v]) => !holds(field(x, k), v)) })
      await Promise.all(steps.filter(s => !newer.includes(s)).map(s => write.update(table, s.key, Object.fromEntries(Object.keys(s.wrote).map(k => [k, field(s.was, k) ?? null])) as Partial<Tables[T]>, { force: true })))
      if (newer.length) toast({ message: steps.length === 1 ? `${quoted(newer[0].name)} was changed after that, so it stays as it is now` : `${newer.length} of ${steps.length} were changed after that and stay as they are now` })
      return !newer.length
    }
    const back = <T extends TableName>(table: T, key: string, name: string, was: Partial<Tables[T]>, wrote: Partial<Tables[T]>) => undo(() => restore(table, [{ key, name, was, wrote }]))

    /** Where other records point at these. Deleting empties such links, so an Undo has to fill them again. */
    const linksTo = async (table: TableName, ids: string[]): Promise<Link[]> => (await Promise.all(FOREIGN_KEYS.filter(([, , to, end]) => to === table && end === 'null').map(async ([from, column]) =>
      (await every(from) as object[]).map(r => ({ from, column, key: field(r, KEY[from]) as string, id: field(r, column) as string })).filter(l => ids.includes(l.id))))).flat()
    /** One that points somewhere else by now is left alone. */
    const relink = (links: Link[]) => Promise.all(links.filter(l => [null, undefined, l.id].includes(field(find(l.from, l.key), l.column) as string | null | undefined)).map(l => write.update(l.from, l.key, { [l.column]: l.id } as never, { force: true, quiet: true })))

    /** Saves changes to one or more tasks as one step. Undo gives back exactly the fields that were touched. */
    async function change(list: [Task, Partial<Task>][], message: string) {
      const saved = (await Promise.all(list.map(async ([t, p]) => ((await write.update('tasks', t.id, p)) ? ([t, p] as const) : null)))).filter(x => x !== null)
      if (!saved.length) return false
      toast({ message: saved.length < list.length ? `${saved.length} of ${list.length} saved` : message, action: undo(() => restore('tasks', saved.map(([t, p]) => ({ key: t.id, name: t.title, was: t, wrote: p })))) })
      return true
    }

    /** Keeps what the owner decided about something from outside. One that a page only showed, from a far week, is kept from now on. */
    async function note(i: SourceItem, patch: Partial<SourceItem>, force = false) {
      if (qc.getQueryData<SourceItem[]>(['table', 'source_items'])?.some(x => x.id === i.id)) return !!(await write.update('source_items', i.id, patch, { force }))
      const { user_id: _u, created_at: _c, updated_at: _t, subject: _s, ...row } = i as Shown
      return !!(await write.insert('source_items', [{ ...row, ...patch }]))
    }

    /** Whether somebody has worked on the next one of a repeat since it was put on the list. */
    const worked = async (n: Task) => +new Date(n.updated_at) - +new Date(n.created_at) > 1000 || rows('tasks').some(t => t.parent_id === n.id) || (await every('focus_sessions')).some(s => s.task_id === n.id)
    /** What follows when a finished task is open again. A repeat has one open task at a time, so the next one waits, unless somebody worked on it. */
    async function opened(t: Task, status: TaskStatus = 'todo') {
      const next = t.series_id && t.completed_at ? rows('tasks').find(x => x.id !== t.id && x.series_id === t.series_id && isOpen(x) && Math.abs(+new Date(x.created_at) - +new Date(t.completed_at!)) < 10_000) : null
      const step: Step<'tasks'> = { key: t.id, name: t.title, was: t, wrote: { status, completed_at: null } }, said = `${quoted(t.title)} is open again`, day = next && taskBaseDate(next, tz)
      if (!next || await worked(next)) return void toast({ message: next ? `${said}. The next one${day ? `, ${dayName(day)},` : ''} stays, because you changed it` : said, action: undo(() => restore('tasks', [step])) })
      if (await write.remove('tasks', [next.id])) toast({ message: `${said}. The next one waits until it is done`, action: undo(async () => { if (await restore('tasks', [step])) await write.insert('tasks', [bare(next)]) }) })
    }

    async function complete(t: Task) {
      const next = t.recurrence && !t.parent_id ? nextTaskOccurrence(t, tz, new Date(), qc.getQueryData<Task[]>(['table', 'tasks'])) : null
      swing(t.id)
      const r = await write.complete(t.id, next)
      if (!r) return
      let created = r.next
      if (r.next_skipped) { // that date was taken: normal when the next one is already on the list, but a repeat must never just stop
        const rows = await backend.list('tasks').catch(() => null)
        if (!rows || rows.some(x => x.series_id === r.task.series_id && isOpen(x))) return void toast({ message: `Done: ${quoted(t.title)}. The next one is already on your list.` })
        const again = nextTaskOccurrence(r.task, tz, new Date(), rows)
        created = again && ((await write.insert('tasks', [{ ...Object.fromEntries(COPIED.map(k => [k, r.task[k]])), ...again }]))?.[0] ?? null)
      }
      const back = created && (created.due_date ?? (created.due_at && localDate(created.due_at, tz)) ?? (created.scheduled_start && localDate(created.scheduled_start, tz)))
      toast({
        message: back ? `Done. ${quoted(t.title)} comes back ${dayName(back)}` : `Done: ${quoted(t.title)}`,
        action: undo(async () => {
          if (field(find('tasks', t.id), 'status') === 'completed') await write.update('tasks', t.id, { status: t.status === 'completed' ? 'todo' : t.status, completed_at: null }, { force: true })
          const next = created && rows('tasks').find(x => x.id === created.id)
          if (next && await worked(next)) toast({ message: `The next ${quoted(t.title)} stays, because you changed it` })
          else if (next) await write.remove('tasks', [next.id])
        }),
      })
    }

    async function toggle(t: Task) {
      if (t.status === 'completed') { if (await write.update('tasks', t.id, { status: 'todo', completed_at: null })) await opened(t) }
      else await complete(t)
    }

    /** Deletes tasks (with subtasks and requirement detail). Undo restores the snapshot, and what pointed at them. */
    async function remove(tasks: Task[]) {
      const ids = new Set(tasks.map(t => t.id))
      const subs = rows('tasks').filter(t => t.parent_id && ids.has(t.parent_id) && !ids.has(t.id))
      const reqs = rows('academic_requirements').filter(r => ids.has(r.task_id)), links = await linksTo('tasks', [...ids, ...subs.map(t => t.id)])
      const ok = await write.remove('tasks', [...ids])
      if (!ok) return false
      toast({
        message: tasks.length === 1 ? `Deleted ${quoted(tasks[0].title)}` : `Deleted ${plural(tasks.length)}`,
        action: undo(async () => {
          if (!await write.insert('tasks', tasks.map(bare))) return
          if (subs.length) await write.insert('tasks', subs.map(bare))
          if (reqs.length) await write.insert('academic_requirements', reqs.map(bare))
          await relink(links)
        }),
      })
      return true
    }

    /** The length a placed task takes: its estimate, else the length its time had, else the usual one. */
    const lengthOf = (t: Task) => t.estimate_min ?? (t.scheduled_start && t.scheduled_end ? Math.round((+new Date(t.scheduled_end) - +new Date(t.scheduled_start)) / 60_000) : default_estimate)
    const at = (d: ISODate, m: number, len: number) => { const start = zoned(d, hhmm(m), tz); return { scheduled_start: start, scheduled_end: new Date(+new Date(start) + len * 60_000).toISOString() } }

    return {
      toggle, complete, opened, remove, change,
      /** The day the work happens; the deadline stays. A late task takes its deadline along. A task with a time keeps its time of day. */
      moveTo(t: Task, d: ISODate | null) {
        if (d && isOverdue(t, new Date(), tz)) return change([[t, { focus_date: d, scheduled_start: null, scheduled_end: null, ...(t.due_at ? { due_date: null, due_at: zoned(d, localTime(t.due_at, tz), tz) } : { due_date: d, due_at: null }) }]], `${quoted(t.title)} is due ${dayName(d)} now`)
        if (d && t.scheduled_start && t.scheduled_end) return change([[t, { focus_date: d, ...at(d, localMinutes(t.scheduled_start, tz), Math.round((+new Date(t.scheduled_end) - +new Date(t.scheduled_start)) / 60_000)) }]], `${quoted(t.title)} moved to ${dayName(d)}`)
        return change([[t, { focus_date: d, scheduled_start: null, scheduled_end: null }]], d ? `${quoted(t.title)} moved to ${dayName(d)}` : `${quoted(t.title)} has no day now`)
      },
      /** Several at once; deadlines stay as they are. */
      moveMany: (ts: Task[], d: ISODate) => change(ts.map(t => [t, { focus_date: d, scheduled_start: null, scheduled_end: null }]), `${plural(ts.length)} set for ${dayName(d)}. Deadlines stay as they are.`),
      /** A time on a day, or none. */
      place: (t: Task, d: ISODate, m: number | null, most = Infinity) => (arrive([t.id]), change)([[t, m === null ? { focus_date: d, scheduled_start: null, scheduled_end: null } : { focus_date: d, ...at(d, m, Math.min(lengthOf(t), most)) }]],
        m === null ? `${quoted(t.title)} has no time now` : `${quoted(t.title)} is set for ${dayName(d)}, ${clock(m)}${most < lengthOf(t) ? `, for ${minutesLabel(most)} of ${minutesLabel(lengthOf(t))}` : ''}`),
      /** An appointment taken to another time; it keeps its length. */
      async moveEvent(i: CalItem, d: ISODate, m: number) {
        const was = { start_at: i.start!, end_at: i.end! }, to = at(d, m, (+new Date(i.end!) - +new Date(i.start!)) / 60_000), next = { start_at: to.scheduled_start, end_at: to.scheduled_end }
        if (next.start_at !== was.start_at && await write.update('events', i.sourceId, next)) toast({ message: `${quoted(i.title)} is set for ${dayName(d)}, ${clock(m)}`, action: back('events', i.sourceId, i.title, was, next) })
      },
      setLength: (t: Task, n: number) => write.update('tasks', t.id, { estimate_min: n, ...(t.scheduled_start && { scheduled_end: new Date(+new Date(t.scheduled_start) + n * 60_000).toISOString() }) }),
      keepPlan: (blocks: Proposal[]) => (arrive(blocks.map(b => b.task.id)), change)(blocks.map(b => [b.task, { scheduled_start: b.start, scheduled_end: b.end, focus_date: d0() }]), blocks.length === 1 ? `${quoted(blocks[0].task.title)} has a time now` : `${plural(blocks.length)} have a time now`),
      keepMoves: (moves: Move[]) => change(moves.map(m => [m.task, { focus_date: m.to, scheduled_start: null, scheduled_end: null }]), `${plural(moves.length)} moved to days with room`),
      async stage(t: Task, req: AcademicRequirement | undefined, s: Stage) {
        const ch = toStage(s, t, req, new Date().toISOString())
        if (!(await write.update('tasks', t.id, ch.task))) return
        if (req) await write.update('academic_requirements', t.id, ch.req); else await write.insert('academic_requirements', [{ task_id: t.id, ...ch.req }])
        toast({ message: `${quoted(t.title)}: ${STAGE_LABEL[s].toLowerCase()}`, action: undo(async () => {
          if (!await restore('tasks', [{ key: t.id, name: t.title, was: t, wrote: ch.task }])) return
          if (req) await write.update('academic_requirements', t.id, { submission_state: req.submission_state, submitted_at: req.submitted_at }, { force: true }); else await write.remove('academic_requirements', [t.id])
        }) })
      },
      async target(s: Subject, v: number) {
        const n = Math.max(1, Math.min(100, Math.round(v)))
        if (n !== s.target_percent && await write.update('subjects', s.id, { target_percent: n })) toast({ message: `Target set to ${n}%`, action: back('subjects', s.id, s.name, s, { target_percent: n }) })
      },
      /** Out of the tabs and menus, or back again. Its records stay. */
      async shelve(s: Subject, on: boolean) {
        if (await write.update('subjects', s.id, { archived: on })) toast({ message: on ? `${quoted(s.name)} is archived` : `${quoted(s.name)} is back`, action: back('subjects', s.id, s.name, { archived: !on }, { archived: on }) })
      },
      /** A mark given, changed or taken back. The day it was given stays, or is today. */
      async score(a: Assessment, score: number | null) {
        const next = { score, graded_on: score === null ? a.graded_on : a.graded_on ?? d0() }
        if (await write.update('assessments', a.id, next))
          toast({ message: score === null ? `${quoted(a.title)} is open again` : `${quoted(a.title)}: ${score} of ${Number(a.max_score)}`, action: back('assessments', a.id, a.title, a, next) })
      },
      /** Takes records without records of their own away. Undo puts the same ones back, and what pointed at them. */
      async drop<K extends 'assessments' | 'grading_categories' | 'study_topics' | 'events' | 'terms'>(table: K, list: Tables[K][], message: string) {
        const ids = list.map(r => r.id), links = await linksTo(table, ids)
        if (!list.length || !await write.remove(table, ids)) return false
        toast({ message, action: undo(async () => { if (await write.insert(table, list.map(bare) as never)) await relink(links) }) })
        return true
      },
      /** One occurrence off its series. */
      async skip(e: CalendarEvent, day: ISODate) {
        if (!await write.update('events', e.id, { exdates: [...e.exdates, day] })) return false
        toast({ message: 'Occurrence removed', action: undo(() => write.update('events', e.id, { exdates: (rows('events').find(x => x.id === e.id) ?? e).exdates.filter(d => d !== day) }, { force: true })) })
        return true
      },
      async recall(t: StudyTopic, outcome: 'good' | 'again') {
        const n = review(t, outcome, d0(), review_ladder?.length ? review_ladder : DEFAULT_LADDER)
        if (await write.update('study_topics', t.id, n)) toast({ message: n.next_review_on ? `${quoted(t.title)} comes back ${dayName(n.next_review_on)}` : `${quoted(t.title)} is mastered`,
          action: back('study_topics', t.id, t.title, t, n) })
      },
      /** The log id comes from the habit and date, so two devices cannot record the same day twice. */
      async habit(h: Habit, logs: HabitLog[], day: ISODate = d0()) {
        const on = loggedOn(h, logs, day), row = { id: stableId('habit', h.id, day), habit_id: h.id, log_date: day, amount: null }, name = quoted(h.name), when = day === d0() ? 'today' : dayName(day)
        if (on) { if (await write.remove('habit_logs', [on.id])) toast({ message: `${name} is not logged ${when}`, action: undo(() => write.insert('habit_logs', [{ ...row, amount: on.amount }])) }) }
        else if (await write.insert('habit_logs', [row])) toast({ message: `${name} logged${when === 'today' ? '' : ` for ${when}`}`, action: undo(() => write.remove('habit_logs', [row.id])) })
      },
      async toTask(i: InboxItem) {
        const id = crypto.randomUUID(), [title, ...rest] = i.content.trim().split('\n')
        if (!(await write.insert('tasks', [{ id, title: title.slice(0, 300), notes: [title.length > 300 ? i.content : rest.join('\n').trim(), i.url].filter(Boolean).join('\n\n') || null }]))) return null
        await write.update('inbox_items', i.id, { processed_at: new Date().toISOString(), outcome: 'task' })
        toast({ message: 'Moved from Inbox to Tasks', action: undo(async () => { await write.update('inbox_items', i.id, { processed_at: null, outcome: null }, { force: true }); await write.remove('tasks', [id]) }) })
        return id
      },
      /** Coursework becomes a task and stays linked to it. */
      async adopt(i: Shown) {
        const id = crypto.randomUUID(), url = safeUrl(i.url)
        if (!(await write.insert('tasks', [{ id, kind: 'requirement', title: i.title.slice(0, 300), subject_id: i.subject, due_at: i.due_at, due_date: i.due_at ? null : i.due_date, links: url ? [{ label: SOURCE[i.source], url }] : [] }]))) return null
        await write.insert('academic_requirements', [{ task_id: id, requirement_type: 'assignment' }])
        await note(i, { task_id: id }, true)
        toast({ message: `${quoted(i.title)} is in your tasks`, action: undo(async () => { await note(i, { task_id: i.task_id }, true); await write.remove('tasks', [id]) }) })
        return id
      },
      /** Says which task stands for a piece of coursework, or that none does. */
      async link(i: Shown, t: Task | null) {
        if (!(await note(i, { task_id: t?.id ?? null }))) return false
        toast({ message: t ? `Linked to ${quoted(t.title)}` : `${quoted(i.title)} is no longer linked`, action: back('source_items', i.id, i.title, i, { task_id: t?.id ?? null }) })
        return true
      },
      async hide(i: Shown | SourceItem, hidden: boolean) {
        if (await note(i, { hidden })) toast({ message: `${quoted(i.title)} ${hidden ? 'is hidden' : 'shows again'}`, action: back('source_items', i.id, i.title, { hidden: !hidden }, { hidden }) })
      },
    }
  }, [write, backend, qc, tz, default_estimate, review_ladder])
}
export type Actions = ReturnType<typeof useTaskActions>
