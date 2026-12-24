import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { dayIn, formatTime, localDate, minutesLabel } from '../domain/dates'
import { isOverdue, safeUrl, subtaskProgress } from '../domain/tasks'
import type { AcademicRequirement, Project, Subject, Task } from '../domain/types'
import { CheckButton } from '../ui/ui'
import { openTask } from './editors'
import { useTaskActions } from './actions'

const SUBMISSION: Record<string, string> = { not_submitted: 'Not submitted', submitted: 'Submitted', confirmed: 'Submission confirmed', graded: 'Graded' }
export const swatch = (color: string) => <i className="swatch" style={{ background: `var(--${color})` }} aria-hidden="true" />

/** One line of work: what, where it belongs, when it is due and how long it takes. Opening it shows everything else beside the page. */
export function TaskRow({ task, all, tz, now, subjects, projects, reqs, selectable, selected, onSelect, hideDue, side, pace }: {
  task: Task; all: Task[]; tz: string; now: Date; subjects?: Subject[]; projects?: Project[]; reqs?: AcademicRequirement[]
  selectable?: boolean; selected?: boolean; onSelect?: (on: boolean) => void; hideDue?: boolean; side?: ReactNode
  /** Minutes at the user's usual pace, when that differs from the estimate. */
  pace?: number
}) {
  const actions = useTaskActions()
  const done = task.status === 'completed'
  const overdue = isOverdue(task, now, tz)
  const [subDone, subTotal] = subtaskProgress(task.id, all)
  const subject = subjects?.find(s => s.id === task.subject_id), project = projects?.find(p => p.id === task.project_id), req = reqs?.find(r => r.task_id === task.id)
  const d0 = localDate(now, tz), day = (d: string) => dayIn(d, d0)
  const due = task.due_at ? `${day(localDate(task.due_at, tz))}, ${formatTime(task.due_at, tz)}` : task.due_date ? day(task.due_date) : null
  const link = task.links.map(l => safeUrl(l.url)).find(Boolean)
  const planned = !done && task.scheduled_start && localDate(task.scheduled_start, tz) >= d0

  return (
    <li className={`task ${done ? 'done' : ''} ${selected ? 'selected' : ''} ${selectable ? 'pickable' : ''}`}>
      {selectable && <input type="checkbox" className="pick" aria-label={`Select ${task.title}`} checked={!!selected} onChange={e => onSelect?.(e.target.checked)} />}
      <CheckButton checked={done} priority={task.priority} label={`${done ? 'Reopen' : 'Complete'} ${task.title}`} onChange={() => actions.toggle(task)} />
      <button type="button" className="task-main" onClick={() => openTask(task.id)}>
        <span className="task-title">{task.title}</span>
        <span className="task-meta">
          {due && !hideDue && <span className={overdue ? 'text-red' : ''}>{overdue ? `Overdue, was due ${due}` : `Due ${due}`}</span>}
          {task.priority >= 3 && !done && <span className={task.priority === 4 ? 'text-red' : 'strong'}>{task.priority === 4 ? 'Urgent' : 'High priority'}</span>}
          {subject && <span>{swatch(subject.color)}{subject.code ?? subject.name}</span>}
          {project && <span>{project.name}</span>}
          {planned && !side && <span>Set for {day(localDate(task.scheduled_start!, tz))}, {formatTime(task.scheduled_start!, tz)}</span>}
          {subTotal > 0 && <span>{subDone} of {subTotal} steps</span>}
          {task.recurrence && <span>Repeats</span>}
          {task.focus_date === d0 && !done && !planned && <span>Chosen for today</span>}
          {task.status === 'waiting' && <span>Waiting</span>}
          {task.status === 'in_progress' && <span>Started</span>}
          {req && (task.status === 'completed' || req.submission_state !== 'not_submitted') && <span className={req.submission_state === 'not_submitted' ? 'text-orange' : ''}>{SUBMISSION[req.submission_state]}</span>}
        </span>
      </button>
      <div className="task-side">
        {side}
        {link && <a className="icon-btn sm" href={link} target="_blank" rel="noopener noreferrer" aria-label={`Open link for ${task.title}`}><ExternalLink size={15} /></a>}
        {!done && task.estimate_min && <span className="fig"><span className="sr-only">Takes </span>{minutesLabel(pace ?? task.estimate_min)}{pace && <small className="muted"> at your pace</small>}</span>}
      </div>
    </li>
  )
}
