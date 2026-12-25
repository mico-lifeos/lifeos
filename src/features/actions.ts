// Everything that can be done to a piece of work, each with one sentence that says what happened and an Undo that puts the exact old values back.
import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBackend, useSettings, useWrite } from '../data/store'
import { STAGE_LABEL, toStage, type Stage } from '../domain/academics'
import type { CalItem } from '../domain/calendar'
import { clock, localDate, localMinutes, localTime, minutesLabel, relativeDay, today, hhmm, zoned } from '../domain/dates'
import { loggedOn } from '../domain/habits'
import { stableId } from '../domain/ids'
import type { Move } from '../domain/level'
import type { Proposal } from '../domain/plan'
import { nextTaskOccurrence } from '../domain/recurrence'
import { DEFAULT_LADDER, review } from '../domain/study'
import { SOURCE, type Shown } from '../domain/sources'
import { isOpen, isOverdue, safeUrl } from '../domain/tasks'
import type { AcademicRequirement, Assessment, Habit, HabitLog, ISODate, InboxItem, SourceItem, StudyTopic, Subject, Tables, Task } from '../domain/types'
import { lower } from '../domain/view'
import { arrive, swing } from '../app/motion'
import { toast } from '../ui/toast'

/** What a new occurrence takes from the one before it; the same columns as complete_task in the database. */
const COPIED = ['kind', 'title', 'notes', 'priority', 'category_id', 'project_id', 'subject_id', 'topic_id', 'estimate_min', 'recurrence', 'series_id', 'links', 'sort_order'] as const
/** A long title is cut, so the message and its Undo stay readable. */
export const quoted = (s: string) => `“${s.length > 48 ? `${s.slice(0, 46).trimEnd()}…` : s}”`
const plural = (n: number, one = 'task') => `${n} ${one}${n === 1 ? '' : 's'}`

export function useTaskActions() {
  const write = useWrite()
  const backend = useBackend()
  const qc = useQueryClient()
  const { timezone: tz, default_estimate, review_ladder } = useSettings()

  return useMemo(() => {
    const d0 = () => today(tz)
    const dayName = (d: ISODate) => lower(relativeDay(d, d0()))
    const undo = (run: () => unknown) => ({ label: 'Undo', run: () => void run() })

    /** Saves changes to one or more tasks as one step. Undo gives back exactly the fields that were touched. */
    async function change(list: [Task, Partial<Task>][], message: string) {
      const saved = (await Promise.all(list.map(async ([t, p]) => ((await write.update('tasks', t.id, p)) ? ([t, p] as const) : null)))).filter(x => x !== null)
      if (!saved.length) return false
      toast({ message: saved.length < list.length ? `${saved.length} of ${list.length} saved` : message, action: undo(() => {
        for (const [t, p] of saved) void write.update('tasks', t.id, Object.fromEntries(Object.keys(p).map(k => [k, t[k as keyof Task]])) as Partial<Task>, { force: true })
      }) })
      return true
    }

    /** Keeps what the owner decided about something from outside. One that a page only showed, from a far week, is kept from now on. */
    async function note(i: SourceItem, patch: Partial<SourceItem>, force = false) {
      if (qc.getQueryData<SourceItem[]>(['table', 'source_items'])?.some(x => x.id === i.id)) return !!(await write.update('source_items', i.id, patch, { force }))
      const { user_id: _u, created_at: _c, updated_at: _t, subject: _s, ...row } = i as Shown
      return !!(await write.insert('source_items', [{ ...row, ...patch }]))
    }
    const reopen = (t: Task) => write.update('tasks', t.id, { status: 'todo', completed_at: null })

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
          await write.update('tasks', t.id, { status: t.status === 'completed' ? 'todo' : t.status, completed_at: null }, { force: true })
          if (created) await write.remove('tasks', [created.id])
        }),
      })
    }

    async function toggle(t: Task) {
      if (t.status === 'completed') { if (await reopen(t)) toast({ message: `${quoted(t.title)} is open again` }) }
      else await complete(t)
    }

    /** Deletes tasks (with subtasks and requirement detail). Undo restores the snapshot. */
    async function remove(tasks: Task[]) {
      const all = qc.getQueryData<Task[]>(['table', 'tasks']) ?? []
      const ids = new Set(tasks.map(t => t.id))
      const subs = all.filter(t => t.parent_id && ids.has(t.parent_id) && !ids.has(t.id))
      const reqs = (qc.getQueryData<AcademicRequirement[]>(['table', 'academic_requirements']) ?? []).filter(r => ids.has(r.task_id))
      const ok = await write.remove('tasks', [...ids])
      if (!ok) return false
      toast({
        message: tasks.length === 1 ? `Deleted ${quoted(tasks[0].title)}` : `Deleted ${plural(tasks.length)}`,
        action: undo(async () => {
          const strip = <T extends object>(r: T) => { const { user_id: _u, created_at: _c, updated_at: _m, ...rest } = r as Record<string, unknown>; return rest as Partial<T> }
          const parents = tasks.map(strip)
          if (await write.insert('tasks', parents)) {
            if (subs.length) await write.insert('tasks', subs.map(strip))
            if (reqs.length) await write.insert('academic_requirements', reqs.map(strip))
          }
        }),
      })
      return true
    }

    /** The length a placed task takes: its estimate, else the length its time had, else the usual one. */
    const lengthOf = (t: Task) => t.estimate_min ?? (t.scheduled_start && t.scheduled_end ? Math.round((+new Date(t.scheduled_end) - +new Date(t.scheduled_start)) / 60_000) : default_estimate)
    const at = (d: ISODate, m: number, len: number) => { const start = zoned(d, hhmm(m), tz); return { scheduled_start: start, scheduled_end: new Date(+new Date(start) + len * 60_000).toISOString() } }

    return {
      toggle, complete, reopen, remove, change,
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
        if (next.start_at !== was.start_at && await write.update('events', i.sourceId, next)) toast({ message: `${quoted(i.title)} is set for ${dayName(d)}, ${clock(m)}`, action: undo(() => write.update('events', i.sourceId, was, { force: true })) })
      },
      setLength: (t: Task, n: number) => write.update('tasks', t.id, { estimate_min: n, ...(t.scheduled_start && { scheduled_end: new Date(+new Date(t.scheduled_start) + n * 60_000).toISOString() }) }),
      keepPlan: (blocks: Proposal[]) => (arrive(blocks.map(b => b.task.id)), change)(blocks.map(b => [b.task, { scheduled_start: b.start, scheduled_end: b.end, focus_date: d0() }]), blocks.length === 1 ? `${quoted(blocks[0].task.title)} has a time now` : `${plural(blocks.length)} have a time now`),
      keepMoves: (moves: Move[]) => change(moves.map(m => [m.task, { focus_date: m.to, scheduled_start: null, scheduled_end: null }]), `${plural(moves.length)} moved to days with room`),
      async stage(t: Task, req: AcademicRequirement | undefined, s: Stage) {
        const ch = toStage(s, t, req, new Date().toISOString())
        if (!(await write.update('tasks', t.id, ch.task))) return
        if (req) await write.update('academic_requirements', t.id, ch.req); else await write.insert('academic_requirements', [{ task_id: t.id, ...ch.req }])
        toast({ message: `${quoted(t.title)}: ${STAGE_LABEL[s].toLowerCase()}`, action: undo(async () => {
          await write.update('tasks', t.id, { status: t.status, completed_at: t.completed_at }, { force: true })
          if (req) await write.update('academic_requirements', t.id, { submission_state: req.submission_state, submitted_at: req.submitted_at }, { force: true }); else await write.remove('academic_requirements', [t.id])
        }) })
      },
      async target(s: Subject, v: number) {
        const n = Math.max(1, Math.min(100, Math.round(v)))
        if (n !== s.target_percent && await write.update('subjects', s.id, { target_percent: n })) toast({ message: `Target set to ${n}%`, action: undo(() => write.update('subjects', s.id, { target_percent: s.target_percent }, { force: true })) })
      },
      /** Out of the tabs and menus, or back again. Its records stay. */
      async shelve(s: Subject, on: boolean) {
        if (await write.update('subjects', s.id, { archived: on })) toast({ message: on ? `${quoted(s.name)} is archived` : `${quoted(s.name)} is back`, action: undo(() => write.update('subjects', s.id, { archived: !on }, { force: true })) })
      },
      /** A mark given, changed or taken back. The day it was given stays, or is today. */
      async score(a: Assessment, score: number | null) {
        const old = { score: a.score, graded_on: a.graded_on }
        if (await write.update('assessments', a.id, { score, graded_on: score === null ? a.graded_on : a.graded_on ?? d0() }))
          toast({ message: score === null ? `${quoted(a.title)} is open again` : `${quoted(a.title)}: ${score} of ${Number(a.max_score)}`, action: undo(() => write.update('assessments', a.id, old, { force: true })) })
      },
      /** Takes records without records of their own away, and puts the same ones back on Undo. */
      async drop<K extends 'assessments' | 'grading_categories' | 'study_topics' | 'events' | 'terms'>(table: K, rows: Tables[K][], message: string) {
        if (rows.length && await write.remove(table, rows.map(r => r.id))) toast({ message, action: undo(() => write.insert(table, rows.map(r => { const { created_at: _c, updated_at: _u, ...rest } = r; return rest }) as never)) })
      },
      async recall(t: StudyTopic, outcome: 'good' | 'again') {
        const n = review(t, outcome, d0(), review_ladder?.length ? review_ladder : DEFAULT_LADDER)
        if (await write.update('study_topics', t.id, n)) toast({ message: n.next_review_on ? `${quoted(t.title)} comes back ${dayName(n.next_review_on)}` : `${quoted(t.title)} is mastered`,
          action: undo(() => write.update('study_topics', t.id, { status: t.status, step: t.step, last_reviewed_on: t.last_reviewed_on, next_review_on: t.next_review_on }, { force: true })) })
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
        toast({ message: t ? `Linked to ${quoted(t.title)}` : `${quoted(i.title)} is no longer linked`, action: undo(() => note(i, { task_id: i.task_id }, true)) })
        return true
      },
      async hide(i: Shown | SourceItem, hidden: boolean) {
        if (await note(i, { hidden })) toast({ message: `${quoted(i.title)} ${hidden ? 'is hidden' : 'shows again'}`, action: undo(() => note(i, { hidden: !hidden }, true)) })
      },
    }
  }, [write, backend, qc, tz, default_estimate, review_ladder])
}
export type Actions = ReturnType<typeof useTaskActions>
