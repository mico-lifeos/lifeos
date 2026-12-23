// Moves deadlines in one step. A native select: the system picker on phones, full keyboard support everywhere.
import { CalendarClock } from 'lucide-react'
import { useSettings, useWrite } from '../data/store'
import { addDays, formatDate, localTime, relativeDay, today, weekday, zoned } from '../domain/dates'
import type { ISODate, Task } from '../domain/types'
import { toast } from '../ui/toast'
import { openTask } from './editors'

/** The new deadline on a day; a timed deadline keeps its time of day. */
export const moveDue = (t: Pick<Task, 'due_at'>, day: ISODate | null, tz: string): Pick<Task, 'due_date' | 'due_at'> =>
  t.due_at && day ? { due_date: null, due_at: zoned(day, localTime(t.due_at, tz), tz) } : { due_date: day, due_at: null }

export function Reschedule({ tasks, label, compact }: { tasks: Task[]; label: string; compact?: boolean }) {
  const write = useWrite()
  const { timezone: tz } = useSettings()
  const d0 = today(tz)
  const saturday = addDays(d0, ((6 - weekday(d0) + 7) % 7) || 7), monday = addDays(d0, ((8 - weekday(d0)) % 7) || 7)
  const days: [string, ISODate][] = [['Today', d0], ['Tomorrow', addDays(d0, 1)], ['Saturday', saturday], ['Next Monday', monday], ['In a week', addDays(d0, 7)]]

  async function move(v: string) {
    if (v === 'pick') return openTask(tasks[0].id)
    const day = v === 'none' ? null : v
    const done = (await Promise.all(tasks.map(async t => ((await write.update('tasks', t.id, moveDue(t, day, tz))) ? t : null)))).filter(t => t !== null)
    if (!done.length) return
    toast({ message: `${done.length === 1 ? `“${done[0].title}”` : `${done.length} tasks`} ${day ? `moved to ${relativeDay(day, d0).toLowerCase() === 'today' ? 'today' : relativeDay(day, d0)}` : 'no longer has a deadline'}`,
      action: { label: 'Undo', run: () => { for (const t of done) void write.update('tasks', t.id, { due_date: t.due_date, due_at: t.due_at }, { force: true }) } } })
  }
  return (
    <span className={`reschedule ${compact ? 'icon-btn sm' : 'btn btn-sm'}`} title={label}>
      <CalendarClock size={15} aria-hidden="true" />{!compact && <span aria-hidden="true">Move all</span>}
      <select aria-label={label} value="" onChange={e => { if (e.target.value) void move(e.target.value) }}>
        <option value="" disabled>Move to…</option>
        {days.map(([l, d]) => <option key={l} value={d}>{l} ({formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })})</option>)}
        {tasks.length === 1 && <option value="pick">Pick a date…</option>}
        <option value="none">No deadline</option>
      </select>
    </span>
  )
}
