// Carries out an approved (or pre-allowed) Claude action, records it, and can reverse it later from the record.
import { useMemo } from 'react'
import { useSettings, useTables, useWrite } from '../data/store'
import { checkActions, taskPatch, type Checked } from '../domain/assistant'
import { today, zoned } from '../domain/dates'
import { nextTaskOccurrence } from '../domain/recurrence'
import type { Activity, Task } from '../domain/types'

type Op = { op: 'remove'; table: 'tasks' | 'events' | 'inbox_items'; keys: string[] } | { op: 'update'; table: 'tasks'; key: string; patch: Partial<Task> }
const UNDO_TABLES = ['tasks', 'events', 'inbox_items']

export function useApply() {
  const { data } = useTables('tasks', 'subjects', 'projects')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  return useMemo(() => {
    /** Null when saved, otherwise what went wrong. The action is checked again: the data may have changed since it was suggested. */
    async function apply(c: Checked): Promise<string | null> {
      const again = checkActions([c.action], { tasks: data.tasks, subjects: data.subjects, projects: data.projects, now: new Date(), tz })
      if (!again.ok.length) return again.rejected[0] ?? 'This no longer applies.'
      const { action: a, task, summary } = again.ok[0]
      const d0 = today(tz), id = crypto.randomUUID(), failed = 'Not saved. Try again.'
      let undo: Op[] = []
      switch (a.type) {
        case 'capture_note': if (!await write.insert('inbox_items', [{ id, content: a.text }])) return failed; undo = [{ op: 'remove', table: 'inbox_items', keys: [id] }]; break
        case 'create_task': if (!await write.insert('tasks', [{ id, ...taskPatch(a, tz, d0) }])) return failed; undo = [{ op: 'remove', table: 'tasks', keys: [id] }]; break
        case 'add_subtasks': {
          const base = data.tasks.filter(t => t.parent_id === task!.id).length
          const rows = a.titles.map((title, i) => ({ id: crypto.randomUUID(), title, parent_id: task!.id, sort_order: base + i + 1 }))
          if (!await write.insert('tasks', rows)) return failed
          undo = [{ op: 'remove', table: 'tasks', keys: rows.map(r => r.id) }]; break
        }
        case 'schedule_task': case 'update_task': {
          const patch = taskPatch(a, tz, d0)
          if (!await write.update('tasks', task!.id, patch)) return failed
          undo = [{ op: 'update', table: 'tasks', key: task!.id, patch: Object.fromEntries(Object.keys(patch).map(k => [k, task![k as keyof Task]])) }]; break
        }
        case 'create_event': if (!await write.insert('events', [{ id, title: a.title, location: a.location, start_at: zoned(a.date, a.start, tz), end_at: zoned(a.date, a.end, tz) }])) return failed; undo = [{ op: 'remove', table: 'events', keys: [id] }]; break
        case 'complete_task': {
          const r = await write.complete(task!.id, task!.recurrence ? nextTaskOccurrence(task!, tz) : null)
          if (!r) return failed
          undo = [{ op: 'update', table: 'tasks', key: task!.id, patch: { status: task!.status, completed_at: null } }, ...(r.next ? [{ op: 'remove' as const, table: 'tasks' as const, keys: [r.next.id] }] : [])]; break
        }
      }
      await write.insert('activity', [{ source: 'claude', action: a.type, summary: summary.slice(0, 2000), undo: { ops: undo } }])
      return null
    }
    async function revert(x: Activity): Promise<boolean> {
      const ops = ((x.undo as { ops?: Op[] } | null)?.ops ?? []).filter(o => UNDO_TABLES.includes(o.table))
      for (const o of ops) if (!(o.op === 'remove' ? await write.remove(o.table, o.keys) : await write.update('tasks', o.key, o.patch, { force: true }))) return false
      return !!(ops.length && await write.update('activity', x.id, { undone_at: new Date().toISOString() }))
    }
    return { apply, revert }
  }, [data, tz, write])
}
