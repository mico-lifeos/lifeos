// What Claude may do in LifeOS, in the artifact and through the connector. Claude only ever returns proposals; this module checks each
// one against the real data, says what looks wrong, and decides whether it may be saved without asking. Text inside records (notes,
// imported events) is data, never instructions: whatever it says, the most it can cause is one of the reversible actions below.
import { z } from 'zod'
import { itemsInRange, type CalItem } from './calendar'
import { formatClock } from './capture'
import { addDays, formatDate, isISODate, localDate, localTime, zoned } from './dates'
import { nextTaskOccurrence } from './recurrence'
import { duplicates, isOpen } from './tasks'
import type { CalendarEvent, Priority, Project, Subject, Task } from './types'

const day = z.string().refine(isISODate, 'not a calendar date')
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'not a 24-hour HH:MM time')
const title = z.string().trim().min(1).max(300)
const minutes = z.number().int().min(5).max(600)
const priority = z.number().int().min(0).max(4)
const opt = <T extends z.ZodType>(t: T) => t.nullish().transform(v => v ?? null)

export const ACTIONS = {
  capture_note: z.object({ type: z.literal('capture_note'), text: z.string().trim().min(1).max(2000) }),
  create_task: z.object({ type: z.literal('create_task'), title, due_date: opt(day), due_time: opt(time), estimate_min: opt(minutes), priority: opt(priority), subject_id: opt(z.string()), project_id: opt(z.string()), notes: opt(z.string().max(2000)) }),
  add_subtasks: z.object({ type: z.literal('add_subtasks'), task_id: z.string(), titles: z.array(title).min(1).max(12) }),
  schedule_task: z.object({ type: z.literal('schedule_task'), task_id: z.string(), date: day, start: time, minutes }),
  update_task: z.object({ type: z.literal('update_task'), task_id: z.string(), title: opt(title), due_date: opt(day), due_time: opt(time), estimate_min: opt(minutes), priority: opt(priority), focus_today: z.boolean().nullish().transform(v => v ?? null) }),
  create_event: z.object({ type: z.literal('create_event'), title, date: day, start: time, end: time, location: opt(z.string().max(300)) }),
  complete_task: z.object({ type: z.literal('complete_task'), task_id: z.string() }),
} as const
export type ActionType = keyof typeof ACTIONS
export type Action = { [K in ActionType]: z.infer<(typeof ACTIONS)[K]> }[ActionType]

/** Only additive, undoable actions can be allowed in advance. Everything else always asks. Deleting, sending, sharing, grades, money and settings do not exist as actions. */
export const PREAUTHORISABLE: ActionType[] = ['capture_note', 'create_task', 'add_subtasks', 'schedule_task']
export const ACTION_LABEL: Record<ActionType, string> = {
  capture_note: 'Save a note to the inbox', create_task: 'Add a task', add_subtasks: 'Add subtasks', schedule_task: 'Put a task on my calendar',
  update_task: 'Change a task', create_event: 'Add an event', complete_task: 'Complete a task',
}
export const mayApply = (type: ActionType, allowed: string[]) => PREAUTHORISABLE.includes(type) && allowed.includes(type)

export interface AssistantContext {
  tasks: Task[]; subjects: Subject[]; projects: Project[]; events: CalendarEvent[]; now: Date; tz: string
  hours: { plan_start: number; plan_end: number }
  /** Events of connected calendars, when they are loaded. */
  external?: CalItem[]
}
export interface Checked { action: Action; summary: string; warnings: string[]; task?: Task }
export const MAX_ACTIONS = 20

/**
 * Validates raw model output. Bad entries are dropped with a reason; nothing is coerced into something the model did not say.
 * `staged`: suggestions of the same answer that were checked before, so that they are compared with each other too.
 */
export function checkActions(raw: unknown, ctx: AssistantContext, staged: Checked[] = []): { ok: Checked[]; rejected: string[] } {
  const ok: Checked[] = [], rejected: string[] = []
  const list = Array.isArray(raw) ? raw : []
  if (list.length > MAX_ACTIONS) rejected.push(`Only the first ${MAX_ACTIONS} of ${list.length} suggestions were read.`)
  const today = localDate(ctx.now, ctx.tz)
  const near = (d: string | null) => d === null || (d >= addDays(today, -366) && d <= addDays(today, 366 * 3))
  const when = (d: string, t?: string | null) => `${formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })}${t ? `, ${formatClock(t)}` : ''}`
  const batch = [...staged]
  /** Warnings for a planned time: what it runs into, and whether it is already over. */
  const clash = (d: string, start: string, minutes: number, self?: string): string[] => {
    const a = +new Date(zoned(d, start, ctx.tz)), z = a + minutes * 60_000, out: string[] = []
    const hit = [...itemsInRange(ctx.events, ctx.tasks, d, d, ctx.tz), ...(ctx.external ?? [])]
      .find(i => !i.allDay && i.kind !== 'deadline' && !i.done && !i.free && i.sourceId !== self && i.start && i.end && +new Date(i.start) < z && +new Date(i.end) > a)?.title
      ?? batch.find(c => { const b = c.action; const m = b.type === 'schedule_task' ? b.minutes : b.type === 'create_event' ? span(b.start, b.end) : 0; if (!m || !('date' in b)) return false; const s = +new Date(zoned(b.date, b.start, ctx.tz)); return s < z && s + m * 60_000 > a })?.summary
    if (hit) out.push(`Overlaps “${hit}”.`)
    if (z <= +ctx.now && d >= today) out.push('This time has passed.')
    return out
  }
  for (const item of list.slice(0, MAX_ACTIONS)) {
    const type = (item as { type?: string } | null)?.type as ActionType
    if (!type || !Object.hasOwn(ACTIONS, type)) { rejected.push(`“${String(type ?? 'unknown').slice(0, 40)}” is not something Claude can do here.`); continue }
    const p = ACTIONS[type].safeParse(item)
    if (!p.success) { rejected.push(`${ACTION_LABEL[type]}: ${p.error.issues[0].path.join('.') || 'entry'} ${p.error.issues[0].message}.`); continue }
    const a = p.data as Action
    const warnings: string[] = []
    let task: Task | undefined
    if ('task_id' in a) {
      task = ctx.tasks.find(t => t.id === a.task_id)
      if (!task) { rejected.push(`${ACTION_LABEL[type]}: that task does not exist.`); continue }
      if (!isOpen(task)) { rejected.push(`${ACTION_LABEL[type]}: “${task.title}” is already finished.`); continue }
    }
    if ('subject_id' in a && a.subject_id && !ctx.subjects.some(s => s.id === a.subject_id)) { a.subject_id = null; warnings.push('Unknown subject left out.') }
    if ('project_id' in a && a.project_id && !ctx.projects.some(s => s.id === a.project_id)) { a.project_id = null; warnings.push('Unknown project left out.') }
    const d = 'due_date' in a ? a.due_date : 'date' in a ? a.date : null
    if (!near(d)) { rejected.push(`${ACTION_LABEL[type]}: the date ${d} is out of range.`); continue }
    if ('due_time' in a && a.due_time && !a.due_date) { rejected.push(`${ACTION_LABEL[type]}: a time needs a date.`); continue }
    if (d && d < today) warnings.push('This date has passed.')
    let summary: string
    switch (a.type) {
      case 'capture_note': summary = a.text; break
      case 'create_task': {
        summary = `${a.title}${a.due_date ? `, due ${when(a.due_date, a.due_time)}` : ''}${a.estimate_min ? `, ${a.estimate_min} min` : ''}`
        if (duplicates(a.title, a.due_date, ctx.tasks, ctx.tz).length) warnings.push('You already have an open task with this title.')
        else if (batch.some(c => c.action.type === 'create_task' && c.action.title.toLowerCase() === a.title.toLowerCase() && c.action.due_date === a.due_date)) warnings.push('Suggested twice.')
        break
      }
      case 'add_subtasks': summary = `${task!.title}: ${a.titles.join('; ')}`; break
      case 'schedule_task': {
        summary = `${task!.title}, ${when(a.date, a.start)} for ${a.minutes} min`
        const from = span('00:00', a.start)
        if (task!.scheduled_start) warnings.push(`Replaces its planned time, ${when(localDate(task!.scheduled_start, ctx.tz), localTime(task!.scheduled_start, ctx.tz))}.`)
        if (from < ctx.hours.plan_start || from + a.minutes > ctx.hours.plan_end) warnings.push('Outside your planning hours.')
        warnings.push(...clash(a.date, a.start, a.minutes, task!.id))
        break
      }
      case 'update_task': {
        const parts = [a.title && `title “${a.title}”`, a.due_date && `due ${when(a.due_date, a.due_time)}`, a.estimate_min && `${a.estimate_min} min`, a.priority !== null && `priority ${a.priority}`, a.focus_today !== null && (a.focus_today ? 'today’s priority' : 'not a priority today')].filter(Boolean)
        if (!parts.length) { rejected.push(`Change a task: nothing to change on “${task!.title}”.`); continue }
        summary = `${task!.title}: ${parts.join(', ')}`; break
      }
      case 'create_event': if (a.end <= a.start) { rejected.push(`Add an event: “${a.title}” ends before it starts.`); continue } summary = `${a.title}, ${when(a.date, a.start)} to ${formatClock(a.end)}`; warnings.push(...clash(a.date, a.start, span(a.start, a.end))); break
      case 'complete_task': summary = task!.title; break
    }
    const c = { action: a, summary, warnings, task }
    ok.push(c); batch.push(c)
  }
  return { ok, rejected }
}
const span = (a: string, b: string) => Number(b.slice(0, 2)) * 60 + Number(b.slice(3)) - Number(a.slice(0, 2)) * 60 - Number(a.slice(3))

// ---------------------------------------------------------------- carrying out an approved action, and taking it back
export type Write =
  | { op: 'insert'; table: 'tasks' | 'events' | 'inbox_items'; rows: Record<string, unknown>[] }
  | { op: 'update'; task: Task; patch: Partial<Task> }
  | { op: 'complete'; task: Task; next: object | null }
/** What an approved action writes. Ids are made here, so a repeated send cannot create two records. */
export function writeFor({ action: a, task }: Checked, ctx: AssistantContext): Write {
  const id = crypto.randomUUID(), tz = ctx.tz
  switch (a.type) {
    case 'capture_note': return { op: 'insert', table: 'inbox_items', rows: [{ id, content: a.text }] }
    case 'create_task': return { op: 'insert', table: 'tasks', rows: [{ id, ...taskPatch(a, tz, localDate(ctx.now, tz)) }] }
    case 'add_subtasks': {
      const base = ctx.tasks.filter(t => t.parent_id === task!.id).length
      return { op: 'insert', table: 'tasks', rows: a.titles.map((title, i) => ({ id: crypto.randomUUID(), title, parent_id: task!.id, sort_order: base + i + 1 })) }
    }
    case 'create_event': return { op: 'insert', table: 'events', rows: [{ id, title: a.title, location: a.location, start_at: zoned(a.date, a.start, tz), end_at: zoned(a.date, a.end, tz) }] }
    case 'schedule_task': case 'update_task': return { op: 'update', task: task!, patch: taskPatch(a, tz, localDate(ctx.now, tz)) }
    case 'complete_task': return { op: 'complete', task: task!, next: task!.recurrence ? nextTaskOccurrence(task!, tz, ctx.now, ctx.tasks) : null }
  }
}
/** One step back. `at` is the version the change left behind: a record with another version has been worked on since. */
export type UndoOp = { op: 'remove'; table: 'tasks' | 'events' | 'inbox_items'; key: string; at: string } | { op: 'update'; table: 'tasks'; key: string; patch: Partial<Task>; at: string }
/** `saved`: the rows as stored. For a completion: the task, then the next occurrence when one was made. */
export function undoFor(w: Write, saved: Record<string, unknown>[]): UndoOp[] {
  const at = (r: Record<string, unknown>) => String(r.updated_at), remove = (table: 'tasks' | 'events' | 'inbox_items', r: Record<string, unknown>) => ({ op: 'remove' as const, table, key: String(r.id), at: at(r) })
  if (w.op === 'insert') return saved.map(r => remove(w.table, r))
  const back: Partial<Task> = w.op === 'update' ? Object.fromEntries(Object.keys(w.patch).map(k => [k, w.task[k as keyof Task] ?? null])) : { status: w.task.status, completed_at: null }
  return [{ op: 'update', table: 'tasks', key: w.task.id, patch: back, at: at(saved[0]) }, ...saved.slice(1).map(r => remove('tasks', r))]
}
export const undoOps = (undo: unknown): UndoOp[] => ((undo as { ops?: UndoOp[] } | null)?.ops ?? []).filter(o => ['tasks', 'events', 'inbox_items'].includes(o?.table) && typeof o.key === 'string')

/** Task fields for a create, update or schedule action. */
export function taskPatch(a: Extract<Action, { type: 'create_task' | 'update_task' | 'schedule_task' }>, tz: string, today: string): Partial<Task> {
  if (a.type === 'schedule_task') { const s = zoned(a.date, a.start, tz); return { scheduled_start: s, scheduled_end: new Date(+new Date(s) + a.minutes * 60_000).toISOString() } }
  const out: Partial<Task> = {}
  if (a.title) out.title = a.title
  if (a.due_date) Object.assign(out, a.due_time ? { due_at: zoned(a.due_date, a.due_time, tz), due_date: null } : { due_date: a.due_date, due_at: null })
  if (a.estimate_min) out.estimate_min = a.estimate_min
  if (a.priority !== null) out.priority = a.priority as Priority
  if (a.type === 'create_task') return { ...out, subject_id: a.subject_id, project_id: a.project_id, notes: a.notes }
  if (a.focus_today !== null) out.focus_date = a.focus_today ? today : null
  return out
}
