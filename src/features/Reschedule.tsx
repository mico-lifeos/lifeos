// Moves deadlines without opening the editor. A list that acts on change would move everything at the first arrow key on Windows,
// so the choices are buttons in a dialog: nothing happens before one is pressed.
import { useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { useSettings, useWrite } from '../data/store'
import { addDays, formatDate, isISODate, localTime, relativeDay, today, weekday, zoned } from '../domain/dates'
import type { ISODate, Task } from '../domain/types'
import { Dialog, Field } from '../ui/ui'
import { toast } from '../ui/toast'

/** The new deadline on a day; a timed deadline keeps its time of day. */
export const moveDue = (t: Pick<Task, 'due_at'>, day: ISODate | null, tz: string): Pick<Task, 'due_date' | 'due_at'> =>
  t.due_at && day ? { due_date: null, due_at: zoned(day, localTime(t.due_at, tz), tz) } : { due_date: day, due_at: null }

export function Reschedule({ tasks, label, compact }: { tasks: Task[]; label: string; compact?: boolean }) {
  const write = useWrite()
  const { timezone: tz } = useSettings()
  const [open, setOpen] = useState(false)
  const [other, setOther] = useState('')
  const d0 = today(tz)
  const saturday = addDays(d0, ((6 - weekday(d0) + 7) % 7) || 7), monday = addDays(d0, ((8 - weekday(d0)) % 7) || 7)
  const days: [string, ISODate][] = [['Today', d0], ['Tomorrow', addDays(d0, 1)], ['Saturday', saturday], ['Next Monday', monday], ['In a week', addDays(d0, 7)]]

  async function move(day: ISODate | null) {
    setOpen(false)
    const done = (await Promise.all(tasks.map(async t => ((await write.update('tasks', t.id, moveDue(t, day, tz))) ? t : null)))).filter(t => t !== null)
    if (!done.length) return
    toast({ message: `${done.length === 1 ? `“${done[0].title}”` : `${done.length} tasks`} ${day ? `moved to ${relativeDay(day, d0).toLowerCase() === 'today' ? 'today' : relativeDay(day, d0)}` : 'no longer has a deadline'}`,
      action: { label: 'Undo', run: () => { for (const t of done) void write.update('tasks', t.id, { due_date: t.due_date, due_at: t.due_at }, { force: true }) } } })
  }
  return <>
    <button type="button" className={compact ? 'icon-btn sm' : 'btn btn-sm'} title={label} aria-label={label} aria-haspopup="dialog" onClick={() => { setOther(''); setOpen(true) }}>
      <CalendarClock size={15} aria-hidden="true" />{!compact && 'Move all'}</button>
    {open && <Dialog open onClose={() => setOpen(false)} title={label}>
      <div className="choices">
        {days.map(([l, d], i) => <button key={l} type="button" className="btn" data-focus={i === 1 || undefined} onClick={() => void move(d)}><span>{l}</span><span className="small muted">{formatDate(d, { weekday: 'short', month: 'short', day: 'numeric' })}</span></button>)}
        <button type="button" className="btn" onClick={() => void move(null)}>No deadline</button>
      </div>
      <form className="choice-other" onSubmit={e => { e.preventDefault(); if (isISODate(other)) void move(other) }}>
        <Field label="Another day"><input className="input" type="date" value={other} onChange={e => setOther(e.target.value)} /></Field>
        <button className="btn" disabled={!isISODate(other)}>Move</button>
      </form>
    </Dialog>}
  </>
}
