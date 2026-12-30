// Moves deadlines without opening the editor. A list that acts on change would move everything at the first arrow key on Windows,
// so the choices are buttons in a dialog: nothing happens before one is pressed.
import { useState } from 'react'
import { useSettings } from '../data/store'
import { addDays, formatDate, isISODate, localTime, relativeDay, today, weekday, zoned } from '../domain/dates'
import type { ISODate, Task } from '../domain/types'
import { lower } from '../domain/view'
import { Dialog, Field } from '../ui/ui'
import { useTaskActions } from './actions'

/** The new deadline on a day; a timed deadline keeps its time of day. */
export const moveDue = (t: Pick<Task, 'due_at'>, day: ISODate | null, tz: string): Pick<Task, 'due_date' | 'due_at'> =>
  t.due_at && day ? { due_date: null, due_at: zoned(day, localTime(t.due_at, tz), tz) } : { due_date: day, due_at: null }

/** `short`: what the button shows when its full name would repeat the line it stands on. */
export function Reschedule({ tasks, label, short }: { tasks: Task[]; label: string; short?: string }) {
  const { change } = useTaskActions()
  const { timezone: tz } = useSettings()
  const [open, setOpen] = useState(false)
  const [other, setOther] = useState('')
  const d0 = today(tz)
  const saturday = addDays(d0, ((6 - weekday(d0) + 7) % 7) || 7), monday = addDays(d0, ((8 - weekday(d0)) % 7) || 7)
  const days: [string, ISODate][] = [['Today', d0], ['Tomorrow', addDays(d0, 1)], ['Saturday', saturday], ['Next Monday', monday], ['In a week', addDays(d0, 7)]]

  const move = (day: ISODate | null) => {
    setOpen(false)
    const one = tasks.length === 1
    return change(tasks.map(t => [t, moveDue(t, day, tz)]), `${one ? `“${tasks[0].title}”` : `${tasks.length} tasks`} ${day ? `moved to ${lower(relativeDay(day, d0))}` : `${one ? 'has' : 'have'} no deadline now`}`)
  }
  return <>
    <button type="button" className="text" aria-haspopup="dialog" aria-label={label} onClick={() => { setOther(''); setOpen(true) }}>{short ?? label}</button>
    {open && <Dialog open small onClose={() => setOpen(false)} title={label}>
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
