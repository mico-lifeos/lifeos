import type { ReactNode } from 'react'
import { CalendarClock, Clock, Flag, FolderKanban, GraduationCap, Link as LinkIcon, ListChecks, Repeat, Star } from 'lucide-react'
import { formatDateTime, formatTime, localDate, relativeDay } from '../domain/dates'
import { isOverdue, safeUrl, subtaskProgress } from '../domain/tasks'
import type { AcademicRequirement, Project, Subject, Task } from '../domain/types'
import { CheckButton } from '../ui/ui'
import { openTask } from './editors'
import { useTaskActions } from './actions'

const SUBMISSION: Record<string, [string, string]> = {
  not_submitted: ['Not submitted', 'tone-gray'], submitted: ['Submitted', 'tone-blue'], confirmed: ['Confirmed', 'tone-green'], graded: ['Graded', 'tone-purple'],
}

export function TaskRow({ task, all, tz, now, subjects, projects, reqs, selectable, selected, onSelect, hideDue, side }: {
  task: Task; all: Task[]; tz: string; now: Date; subjects?: Subject[]; projects?: Project[]; reqs?: AcademicRequirement[]
  selectable?: boolean; selected?: boolean; onSelect?: (on: boolean) => void; hideDue?: boolean; side?: ReactNode
}) {
  const actions = useTaskActions()
  const done = task.status === 'completed'
  const overdue = isOverdue(task, now, tz)
  const [subDone, subTotal] = subtaskProgress(task.id, all)
  const subject = subjects?.find(s => s.id === task.subject_id)
  const project = projects?.find(p => p.id === task.project_id)
  const req = reqs?.find(r => r.task_id === task.id)
  const todayDate = localDate(now, tz)
  const due = task.due_at ? `${relativeDay(localDate(task.due_at, tz), todayDate)}, ${formatTime(task.due_at, tz)}` : task.due_date ? relativeDay(task.due_date, todayDate) : null
  const link = task.links.map(l => safeUrl(l.url)).find(Boolean)

  return (
    <li className={`task ${done ? 'done' : ''} ${selected ? 'selected' : ''}`}>
      <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
        {selectable && <input type="checkbox" aria-label={`Select ${task.title}`} checked={!!selected} onChange={e => onSelect?.(e.target.checked)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} />}
        <CheckButton checked={done} priority={task.priority} label={`${done ? 'Reopen' : 'Complete'} ${task.title}`} onChange={() => actions.toggle(task)} />
      </div>
      <button type="button" className="task-main" onClick={() => openTask(task.id)}>
        <span className="task-title">{task.title}</span>
        <span className="task-meta">
          {due && !hideDue && <span className={overdue ? 'text-red' : ''}><CalendarClock size={13} aria-hidden="true" />{overdue ? `Overdue · ${due}` : due}</span>}
          {task.scheduled_start && <span><Clock size={13} aria-hidden="true" />{formatDateTime(task.scheduled_start, tz)}</span>}
          {task.priority >= 3 && !done && <span className={task.priority === 4 ? 'text-red' : 'text-orange'}><Flag size={13} aria-hidden="true" />{task.priority === 4 ? 'Urgent' : 'High'}</span>}
          {subject && <span><GraduationCap size={13} aria-hidden="true" />{subject.code ?? subject.name}</span>}
          {project && <span><FolderKanban size={13} aria-hidden="true" />{project.name}</span>}
          {subTotal > 0 && <span><ListChecks size={13} aria-hidden="true" />{subDone}/{subTotal}</span>}
          {task.recurrence && <span title="Repeats"><Repeat size={13} aria-label="Repeats" /></span>}
          {task.focus_date === todayDate && !done && <span title="Today’s priority"><Star size={13} aria-label="Today’s priority" /></span>}
          {task.status === 'waiting' && <span className="badge tone-yellow">Waiting</span>}
          {task.status === 'in_progress' && <span className="badge tone-blue">In progress</span>}
          {req && <span className={`badge ${SUBMISSION[req.submission_state][1]}`}>{SUBMISSION[req.submission_state][0]}</span>}
        </span>
      </button>
      <div className="task-side">
        {link && <a className="icon-btn sm" href={link} target="_blank" rel="noopener noreferrer" aria-label={`Open link for ${task.title}`}><LinkIcon size={15} /></a>}
        {side}
      </div>
    </li>
  )
}
