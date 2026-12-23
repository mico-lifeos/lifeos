// What Claude may do in LifeOS. Claude only ever returns proposals; this module checks each one against the real data
// and decides whether it may be saved without asking. Text inside records (notes, imported events) is data, never instructions:
// whatever it says, the most it can cause is one of the reversible actions below, validated here.
import { z } from 'zod'
import { addDays, isISODate, localDate, zoned } from './dates'
import { dueDay, isOpen } from './tasks'
import type { Priority, Project, Subject, Task } from './types'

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

export interface AssistantContext { tasks: Task[]; subjects: Subject[]; projects: Project[]; now: Date; tz: string }
export interface Checked { action: Action; summary: string; warnings: string[]; task?: Task }
export const MAX_ACTIONS = 20

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Open tasks with the same title (ignoring case and punctuation) and, when given, the same due day. */
export const duplicates = (t: string, due: string | null, tasks: Task[], tz: string) =>
  norm(t) ? tasks.filter(x => isOpen(x) && !x.parent_id && norm(x.title) === norm(t) && (!due || !dueDay(x, tz) || dueDay(x, tz) === due)) : []

/** Validates raw model output. Bad entries are dropped with a reason; nothing is coerced into something the model did not say. */
export function checkActions(raw: unknown, ctx: AssistantContext): { ok: Checked[]; rejected: string[] } {
  const ok: Checked[] = [], rejected: string[] = []
  const list = Array.isArray(raw) ? raw : []
  if (list.length > MAX_ACTIONS) rejected.push(`Only the first ${MAX_ACTIONS} of ${list.length} suggestions were read.`)
  const today = localDate(ctx.now, ctx.tz)
  const near = (d: string | null) => d === null || (d >= addDays(today, -366) && d <= addDays(today, 366 * 3))
  const when = (d: string, t?: string | null) => `${d}${t ? ` ${t}` : ''}`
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
        break
      }
      case 'add_subtasks': summary = `${task!.title}: ${a.titles.join('; ')}`; break
      case 'schedule_task': summary = `${task!.title}, ${when(a.date, a.start)} for ${a.minutes} min`; break
      case 'update_task': {
        const parts = [a.title && `title “${a.title}”`, a.due_date && `due ${when(a.due_date, a.due_time)}`, a.estimate_min && `${a.estimate_min} min`, a.priority !== null && `priority ${a.priority}`, a.focus_today !== null && (a.focus_today ? 'today’s priority' : 'not a priority today')].filter(Boolean)
        if (!parts.length) { rejected.push(`Change a task: nothing to change on “${task!.title}”.`); continue }
        summary = `${task!.title}: ${parts.join(', ')}`; break
      }
      case 'create_event': if (a.end <= a.start) { rejected.push(`Add an event: “${a.title}” ends before it starts.`); continue } summary = `${a.title}, ${a.date} ${a.start}–${a.end}`; break
      case 'complete_task': summary = task!.title; break
    }
    ok.push({ action: a, summary, warnings, task })
  }
  return { ok, rejected }
}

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
