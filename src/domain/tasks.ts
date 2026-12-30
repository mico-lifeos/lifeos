// Ordinary, deterministic prioritisation. No AI.
// Order: overdue -> due today -> academic requirements due within 2 days -> priority -> earliest deadline -> manual order.
import { diffDays, localDate } from './dates'
import type { ISODate, Task } from './types'

export const isOpen = (t: Pick<Task, 'status'>) => t.status !== 'completed' && t.status !== 'archived'

/** Calendar day of the deadline in the user's zone, or null. */
export const dueDay = (t: Pick<Task, 'due_date' | 'due_at'>, tz: string): ISODate | null =>
  t.due_date ?? (t.due_at ? localDate(t.due_at, tz) : null)

export function isOverdue(t: Pick<Task, 'status' | 'due_date' | 'due_at'>, now: Date, tz: string): boolean {
  if (!isOpen(t)) return false
  if (t.due_at) return new Date(t.due_at).getTime() < now.getTime()
  return !!t.due_date && t.due_date < localDate(now, tz)
}

function deadlineMs(t: Pick<Task, 'due_date' | 'due_at'>) {
  if (t.due_at) return new Date(t.due_at).getTime()
  if (t.due_date) return Date.parse(t.due_date + 'T23:59:59Z')
  return Number.POSITIVE_INFINITY
}

export function rankTask(t: Task, now: Date, tz: string): number {
  if (isOverdue(t, now, tz)) return 0
  const day = dueDay(t, tz)
  const todayDate = localDate(now, tz)
  if (day === todayDate) return 1
  if (t.kind === 'requirement' && day && diffDays(todayDate, day) <= 2) return 2
  return 3
}

export function compareTasks(now: Date, tz: string) {
  return (a: Task, b: Task) =>
    rankTask(a, now, tz) - rankTask(b, now, tz) ||
    b.priority - a.priority ||
    deadlineMs(a) - deadlineMs(b) ||
    a.sort_order - b.sort_order ||
    a.created_at.localeCompare(b.created_at)
}

export type SortKey = 'smart' | 'due' | 'priority' | 'created' | 'title'
export function sortTasks(tasks: Task[], key: SortKey, now: Date, tz: string): Task[] {
  const list = [...tasks]
  switch (key) {
    case 'smart': return list.sort(compareTasks(now, tz))
    case 'due': return list.sort((a, b) => deadlineMs(a) - deadlineMs(b) || b.priority - a.priority)
    case 'priority': return list.sort((a, b) => b.priority - a.priority || deadlineMs(a) - deadlineMs(b))
    case 'created': return list.sort((a, b) => b.created_at.localeCompare(a.created_at))
    case 'title': return list.sort((a, b) => a.title.localeCompare(b.title))
  }
}

export interface TaskFilter {
  query?: string
  status?: 'open' | 'completed' | 'archived' | 'all' | Task['status']
  priority?: number | null
  categoryId?: string | null
  projectId?: string | null
  subjectId?: string | null
  due?: 'any' | 'overdue' | 'today' | 'week' | 'none'
}

export function filterTasks(tasks: Task[], f: TaskFilter, now: Date, tz: string): Task[] {
  const q = f.query?.trim().toLowerCase()
  const todayDate = localDate(now, tz)
  return tasks.filter(t => {
    if (t.parent_id) return false
    const st = f.status ?? 'open'
    if (st === 'open' ? !isOpen(t) : st !== 'all' && t.status !== st) return false
    if (f.priority != null && t.priority !== f.priority) return false
    if (f.categoryId && t.category_id !== f.categoryId) return false
    if (f.projectId && t.project_id !== f.projectId) return false
    if (f.subjectId && t.subject_id !== f.subjectId) return false
    const day = dueDay(t, tz)
    switch (f.due ?? 'any') {
      case 'overdue': if (!isOverdue(t, now, tz)) return false; break
      case 'today': if (day !== todayDate) return false; break
      case 'week': if (!day || diffDays(todayDate, day) < 0 || diffDays(todayDate, day) > 7) return false; break
      case 'none': if (day) return false; break
    }
    if (q && !(t.title.toLowerCase().includes(q) || (t.notes ?? '').toLowerCase().includes(q))) return false
    return true
  })
}

const plainTitle = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Open tasks with the same title (ignoring case and punctuation) and, when given, the same due day. */
export const duplicates = (title: string, due: ISODate | null, tasks: Task[], tz: string) =>
  plainTitle(title) ? tasks.filter(t => isOpen(t) && !t.parent_id && plainTitle(t.title) === plainTitle(title) && (!due || !dueDay(t, tz) || dueDay(t, tz) === due)) : []

/** Progress of a parent task from its subtasks: [done, total]. */
export const subtaskProgress = (parentId: string, all: Task[]): [number, number] => {
  const subs = all.filter(t => t.parent_id === parentId)
  return [subs.filter(s => s.status === 'completed').length, subs.length]
}

/** Only http(s) and mailto links are rendered as clickable; anything else (javascript:, data:) is refused. */
export function safeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const u = new URL(raw.trim())
    return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : null
  } catch { return null }
}
