// Carries out an approved (or pre-allowed) Claude action, records it, and can take it back from the record.
// Everything is read at the moment of saving: the answer may have taken a while, and the plan may have changed meanwhile.
import { useMemo } from 'react'
import { SETTINGS_DEFAULTS, useLatest, useWrite } from '../data/store'
import { checkActions, undoFor, undoOps, writeFor, type AssistantContext, type Checked } from '../domain/assistant'
import type { CalItem } from '../domain/calendar'
import type { Activity, Task } from '../domain/types'
import { ask } from '../ui/ui'

export interface Applied { error?: string; /** Something new to check; nothing was saved. */ warnings?: string[] }

export function useApply() {
  const latest = useLatest()
  const write = useWrite()
  return useMemo(() => {
    const settings = () => ({ ...SETTINGS_DEFAULTS, ...latest('user_settings')[0] })
    const context = (external: CalItem[] = []): AssistantContext => {
      const s = settings()
      return { tasks: latest('tasks'), subjects: latest('subjects'), projects: latest('projects'), events: latest('events'), now: new Date(), tz: s.timezone, hours: s, external }
    }
    /** Needs tasks, events, subjects and projects to be loaded. */
    async function apply(c: Checked, external?: CalItem[]): Promise<Applied> {
      const ctx = context(external), again = checkActions([c.action], ctx)
      if (!again.ok.length) return { error: again.rejected[0] ?? 'This no longer applies.' }
      const now = again.ok[0]
      if (now.warnings.some(w => !c.warnings.includes(w))) return { warnings: now.warnings }
      const w = writeFor(now, ctx)
      let saved: object[] | null
      if (w.op === 'insert') saved = await write.insert(w.table, w.rows as never)
      else if (w.op === 'update') { const r = await write.update('tasks', w.task.id, w.patch); saved = r && [r] }
      else { const r = await write.complete(w.task.id, w.next); saved = r && [r.task, ...(r.next ? [r.next] : [])] }
      if (!saved) return { error: 'Not saved. Try again.' }
      await write.insert('activity', [{ source: 'claude', action: now.action.type, summary: now.summary.slice(0, 2000), undo: { ops: undoFor(w, saved as Record<string, unknown>[]) } }])
      return {}
    }
    /** Takes a recorded change back. Asks first when that would also undo later work. Needs tasks, events and inbox_items to be loaded. */
    async function revert(x: Activity): Promise<boolean | 'kept'> {
      const ops = undoOps(x.undo).map(o => ({ o, row: (latest(o.table) as { id: string; updated_at: string }[]).find(r => r.id === o.key) }))
      if (!ops.length) return false
      const mine = new Set(ops.map(p => p.o.key))
      const edited = ops.some(({ o, row }) => row && row.updated_at !== o.at)
      const more = ops.some(({ o, row }) => row && o.op === 'remove' && o.table === 'tasks' && latest('tasks').some(t => t.parent_id === o.key && !mine.has(t.id)))
      if ((edited || more) && !await ask({ title: 'This was changed since', body: `“${x.summary}” has been worked on after Claude’s change. Undoing it now also ${ops.some(p => p.o.op === 'remove') ? 'deletes what was added or edited' : 'puts back the older values'} since then.`, confirm: 'Undo anyway', danger: true })) return 'kept'
      for (const { o, row } of ops) {
        if (!row) { if (o.op === 'update') return false; continue } // already gone
        if (!(o.op === 'remove' ? await write.remove(o.table, [o.key]) : await write.update('tasks', o.key, o.patch as Partial<Task>, { force: edited }))) return false
      }
      return !!await write.update('activity', x.id, { undone_at: new Date().toISOString() })
    }
    return { apply, revert, context, settings }
  }, [latest, write])
}
