import { useMemo } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBackend, useSettings, useWrite } from '../data/store'
import { nextTaskOccurrence } from '../domain/recurrence'
import { isOpen } from '../domain/tasks'
import type { AcademicRequirement, Task } from '../domain/types'
import { toast } from '../ui/toast'

/** What a new occurrence takes from the one before it; the same columns as complete_task in the database. */
const COPIED = ['kind', 'title', 'notes', 'priority', 'category_id', 'project_id', 'subject_id', 'topic_id', 'estimate_min', 'recurrence', 'series_id', 'links', 'sort_order'] as const

export function useTaskActions() {
  const write = useWrite()
  const backend = useBackend()
  const qc = useQueryClient()
  const { timezone } = useSettings()

  return useMemo(() => {
    const reopen = (t: Task) => write.update('tasks', t.id, { status: 'todo', completed_at: null })

    async function complete(t: Task) {
      const next = t.recurrence && !t.parent_id ? nextTaskOccurrence(t, timezone, new Date(), qc.getQueryData<Task[]>(['table', 'tasks'])) : null
      const r = await write.complete(t.id, next)
      if (!r) return
      let created = r.next
      if (r.next_skipped) { // that date was taken: normal when the next one is already on the list, but a repeat must never just stop
        const rows = await backend.list('tasks').catch(() => null)
        if (!rows || rows.some(x => x.series_id === r.task.series_id && isOpen(x))) return toast({ message: 'Completed. The next one is already on your list.' })
        const again = nextTaskOccurrence(r.task, timezone, new Date(), rows)
        created = again && ((await write.insert('tasks', [{ ...Object.fromEntries(COPIED.map(k => [k, r.task[k]])), ...again }]))?.[0] ?? null)
      }
      toast({
        message: created ? `Completed. Next: ${created.due_date ?? created.due_at?.slice(0, 10) ?? 'scheduled'}` : 'Completed',
        action: { label: 'Undo', run: async () => {
          await write.update('tasks', t.id, { status: t.status === 'completed' ? 'todo' : t.status, completed_at: null }, { force: true })
          if (created) await write.remove('tasks', [created.id])
        } },
      })
    }

    async function toggle(t: Task) {
      if (t.status === 'completed') { if (await reopen(t)) toast({ message: 'Reopened' }) }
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
        message: tasks.length === 1 ? `Deleted “${tasks[0].title}”` : `Deleted ${tasks.length} tasks`,
        action: { label: 'Undo', run: async () => {
          const strip = <T extends object>(r: T) => { const { user_id: _u, created_at: _c, updated_at: _m, ...rest } = r as Record<string, unknown>; return rest as Partial<T> }
          const parents = tasks.map(strip)
          if (await write.insert('tasks', parents)) {
            if (subs.length) await write.insert('tasks', subs.map(strip))
            if (reqs.length) await write.insert('academic_requirements', reqs.map(strip))
            toast({ message: 'Restored' })
          }
        } },
      })
      return true
    }

    return { toggle, complete, reopen, remove }
  }, [write, backend, qc, timezone])
}
