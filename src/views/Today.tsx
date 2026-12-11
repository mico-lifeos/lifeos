import { Fragment, useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { BookOpen, CalendarPlus, Plus, Star, StarOff } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, diffDays, formatDate, formatTime, localDate, relativeDay, today, weekday } from '../domain/dates'
import { itemsInRange, itemsOn } from '../domain/calendar'
import { compareTasks, dueDay, isOpen, isOverdue } from '../domain/tasks'
import { isDue, review } from '../domain/study'
import { href } from '../app/router'
import { TaskRow } from '../features/TaskRow'
import { openEvent, openTask } from '../features/editors'
import { Card, Empty, ErrorState, Loading } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'

// The composed entrance plays once per tab session, never on every revisit of Today.
const SEEN = 'lifeos.seen.today'
let entered = false

export default function Today() {
  const { data, ready, error, refetch } = useTables('tasks', 'events', 'projects', 'subjects', 'academic_requirements', 'study_topics', 'milestones')
  const { timezone: tz, review_ladder, display_name } = useSettings()
  const write = useWrite()
  const now = useNow()
  const d0 = today(tz, now)
  const [quick, setQuick] = useState('')
  const [enter] = useState(() => !entered && !sessionStorage.getItem(SEEN))
  useEffect(() => { if (ready) { entered = true; sessionStorage.setItem(SEEN, '1') } }, [ready])

  const v = useMemo(() => {
    const top = data.tasks.filter(t => !t.parent_id)
    const open = top.filter(isOpen)
    const cmp = compareTasks(now, tz)
    const focus = open.filter(t => t.focus_date === d0).sort(cmp)
    const overdue = open.filter(t => isOverdue(t, now, tz) && t.focus_date !== d0).sort(cmp)
    const dueToday = open.filter(t => !isOverdue(t, now, tz) && dueDay(t, tz) === d0 && t.focus_date !== d0).sort(cmp)
    const upcoming = open.filter(t => { const d = dueDay(t, tz); return d && d > d0 && diffDays(d0, d) <= 7 }).sort(cmp)
    const schedule = itemsOn(itemsInRange(data.events, data.tasks, d0, d0, tz), d0)
      .sort((a, b) => Number(b.allDay) - Number(a.allDay) || (a.startMin ?? 0) - (b.startMin ?? 0))
    const doneToday = top.filter(t => t.status === 'completed' && t.completed_at && localDate(t.completed_at, tz) === d0)
    const nextActions = data.projects.filter(p => p.status === 'active').map(p => ({
      project: p, next: open.filter(t => t.project_id === p.id).sort(cmp)[0],
    }))
    const reviews = data.study_topics.filter(t => isDue(t, d0))
    const exams = data.tasks.filter(t => isOpen(t) && t.kind === 'requirement' && data.academic_requirements.some(r => r.task_id === t.id && r.requirement_type === 'exam'))
      .filter(t => { const d = dueDay(t, tz); return d && d >= d0 && diffDays(d0, d) <= 21 })
    const plannedToday = focus.length + overdue.length + dueToday.length
    const week = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(d0, i + 1)
      return { day, count: upcoming.filter(t => dueDay(t, tz) === day).length }
    })
    return { focus, overdue, dueToday, upcoming, schedule, doneToday, nextActions, reviews, exams, plannedToday, week }
  }, [data, now, tz, d0])

  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading today" />

  const rowProps = { all: data.tasks, tz, now, subjects: data.subjects, projects: data.projects, reqs: data.academic_requirements }
  const hour = Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }).format(now))
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const nextItem = v.schedule.find(i => !i.allDay && !i.done && !!i.start && new Date(i.start) >= now)

  async function quickAdd(e: FormEvent) {
    e.preventDefault()
    const title = quick.trim()
    if (!title) return
    if (await write.insert('tasks', [{ title, due_date: d0, focus_date: d0 }])) { setQuick(''); toast({ message: 'Added to today' }) }
  }
  const unfocus = (id: string) => write.update('tasks', id, { focus_date: null })
  const focusOn = (id: string) => write.update('tasks', id, { focus_date: d0 })
  const toOverdue = () => {
    const h = document.getElementById('overdue')?.querySelector('h2')
    if (!h) return
    const calm = document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches
    h.setAttribute('tabindex', '-1')
    h.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    h.focus({ preventScroll: true })
  }

  return (
    <div className={`bento ${enter ? 'enter' : ''}`}>
      <section className="card hero" aria-labelledby="today-title">
        <div className="hero-top">
          <div style={{ minWidth: 0 }}>
            <h1 id="today-title">{greeting}{display_name ? `, ${display_name}` : ''}</h1>
            <p className="hero-date">{formatDate(d0, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
            {nextItem ? (
              <p className="hero-next"><span className="pulse" aria-hidden="true" />Next at {formatTime(nextItem.start!, tz)}: <strong>{nextItem.title}</strong></p>
            ) : v.focus[0] ? (
              <p className="hero-next"><span className="pulse" aria-hidden="true" />Top priority: <strong>{v.focus[0].title}</strong></p>
            ) : null}
            <div className="hero-actions">
              <button className="btn btn-primary" onClick={() => openTask(undefined, { due_date: d0 })}><Plus size={16} aria-hidden="true" />Task</button>
              <button className="btn" onClick={() => openEvent(undefined, { start_date: null })}><CalendarPlus size={16} aria-hidden="true" />Event</button>
            </div>
          </div>
          <ProgressRing done={v.doneToday.length} total={v.doneToday.length + v.plannedToday} />
        </div>

        <div className="stats" role="group" aria-label="Today at a glance">
          {v.overdue.length > 0
            ? <button type="button" className="stat is-alert" onClick={toOverdue}>
                <b>{v.overdue.length}</b><span><i style={{ ['--k' as string]: 'var(--red)' }} />Overdue</span></button>
            : <div className="stat"><b>0</b><span><i style={{ ['--k' as string]: 'var(--green)' }} />Overdue</span></div>}
          <div className="stat"><b>{v.plannedToday}</b><span><i style={{ ['--k' as string]: 'var(--accent)' }} />For today</span></div>
          <div className="stat"><b>{v.doneToday.length}</b><span><i style={{ ['--k' as string]: 'var(--green)' }} />Done today</span></div>
          <a className="stat" href={href('/tasks')}><b>{v.upcoming.length}</b><span><i style={{ ['--k' as string]: 'var(--secondary)' }} />Due this week</span></a>
        </div>
      </section>

      <div className="stack main-col">
        <Card title="Today’s priorities" count={v.focus.length || undefined} className="lit">
          <form className="quick-add" onSubmit={quickAdd}>
            <input className="input" value={quick} onChange={e => setQuick(e.target.value)} placeholder="Add a priority for today" aria-label="Add a priority for today" />
            <button className="btn" disabled={!quick.trim()}>Add</button>
          </form>
          {v.focus.length ? (
            <ul className="list">
              {v.focus.map(t => <TaskRow key={t.id} task={t} {...rowProps} side={<button className="icon-btn sm" aria-label={`Remove ${t.title} from today’s priorities`} title="Remove from today’s priorities" onClick={() => unfocus(t.id)}><StarOff size={15} /></button>} />)}
            </ul>
          ) : <p className="small muted">Pick the few things that matter most today. Star tasks below, or add one above.</p>}
        </Card>

        {v.overdue.length > 0 && (
          <Card title="Overdue" count={v.overdue.length} id="overdue">
            <ul className="list">{v.overdue.map(t => <FocusableRow key={t.id} t={t} on={focusOn} rowProps={rowProps} />)}</ul>
          </Card>
        )}

        <Card title="Due today" count={v.dueToday.length || undefined}>
          {v.dueToday.length ? <ul className="list">{v.dueToday.map(t => <FocusableRow key={t.id} t={t} on={focusOn} rowProps={rowProps} hideDue />)}</ul>
            : <Empty title="Nothing else due today" />}
        </Card>

        <Card title="Upcoming deadlines" count="Next 7 days" actions={<a className="btn btn-sm btn-ghost" href={href('/tasks')}>All tasks</a>}>
          <WeekBars week={v.week} />
          {v.upcoming.length ? <ul className="list">{v.upcoming.slice(0, 10).map(t => <FocusableRow key={t.id} t={t} on={focusOn} rowProps={rowProps} />)}</ul>
            : <Empty title="No deadlines this week" />}
        </Card>
      </div>

      <div className="stack side-col">
        <Card title="Schedule" actions={<a className="btn btn-sm btn-ghost" href={href('/calendar')}>Calendar</a>}>
          {v.schedule.length ? (
            <ul className="timeline">
              {v.schedule.map(i => {
                const past = !i.allDay && !!i.end && new Date(i.end) < now
                return (
                  <Fragment key={i.key}>
                    {i === nextItem && <li className="tl-now" aria-hidden="true"><span>{formatTime(now.toISOString(), tz)}</span><i /></li>}
                    <li className={`tl-item ${past ? 'is-past' : ''}`}>
                      <span className="tl-time">{i.allDay ? 'All day' : i.start ? formatTime(i.start, tz) : ''}</span>
                      <button className={`tl-body k-${i.kind} ${i.done ? 'done' : ''}`}
                        onClick={() => (i.source === 'task' ? openTask(i.sourceId) : openEvent(i.sourceId, undefined, i.occurrence))}>
                        <span style={{ display: 'block', fontWeight: 500 }}>{i.title}</span>
                        <span className="small muted">
                          {i.kind === 'deadline' ? 'Deadline' : i.kind === 'block' ? 'Planned work' : i.kind === 'class' ? 'Class' : i.kind === 'exam' ? 'Exam' : 'Event'}
                          {i.end && i.kind !== 'deadline' && ` · until ${formatTime(i.end, tz)}`}{i.conflict && ' · overlaps'}
                        </span>
                      </button>
                    </li>
                  </Fragment>
                )
              })}
            </ul>
          ) : <Empty title="Nothing scheduled" />}
        </Card>

        {v.reviews.length > 0 && (
          <Card title="Reviews due" count={v.reviews.length}>
            <ul className="list">
              {v.reviews.map(t => (
                <li key={t.id} className="task" style={{ gridTemplateColumns: 'auto 1fr auto' }}>
                  <BookOpen size={18} className="muted" aria-hidden="true" />
                  <span><span className="task-title">{t.title}</span><span className="task-meta">{data.subjects.find(s => s.id === t.subject_id)?.code ?? ''}</span></span>
                  <span className="row">
                    <button className="btn btn-sm" onClick={() => write.update('study_topics', t.id, review(t, 'again', d0, review_ladder))}>Again</button>
                    <button className="btn btn-sm btn-primary" onClick={() => write.update('study_topics', t.id, review(t, 'good', d0, review_ladder))}>Reviewed</button>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {v.exams.length > 0 && (
          <Card title="Upcoming exams">
            <ul className="list">{v.exams.map(t => (
              <li key={t.id} className="task" style={{ gridTemplateColumns: '1fr auto' }}>
                <button className="task-main" onClick={() => openTask(t.id)}><span className="task-title">{t.title}</span>
                  <span className="task-meta">{data.subjects.find(s => s.id === t.subject_id)?.name}</span></button>
                <span className="badge tone-red">{relativeDay(dueDay(t, tz)!, d0)}</span>
              </li>))}
            </ul>
          </Card>
        )}

        <Card title="Project next actions" actions={<a className="btn btn-sm btn-ghost" href={href('/projects')}>Projects</a>}>
          {v.nextActions.length ? (
            <ul className="list">
              {v.nextActions.map(({ project, next }) => (
                <li key={project.id} className="task" style={{ gridTemplateColumns: '1fr' }}>
                  <a href={href(`/projects/${project.id}`)} className="task-main" style={{ color: 'inherit', textDecoration: 'none' }}>
                    <span className="task-title">{project.name}</span>
                    <span className={`task-meta ${next ? '' : 'text-orange'}`}>{next ? `Next: ${next.title}` : 'No next action defined'}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : <Empty title="No active projects" />}
        </Card>

        <Card title="Done today" count={v.doneToday.length}>
          {v.doneToday.length ? <ul className="list">{v.doneToday.map(t => <TaskRow key={t.id} task={t} {...rowProps} hideDue />)}</ul>
            : <p className="small muted">Completed tasks show up here.</p>}
        </Card>
      </div>
    </div>
  )
}

/** Share of today's tasks (priorities, overdue, due today) already completed today. */
function ProgressRing({ done, total }: { done: number; total: number }) {
  const gid = useId()
  const r = 52, c = 2 * Math.PI * r
  const pct = total ? done / total : 0
  const label = total ? `${done} of ${total} tasks for today done` : 'No tasks planned for today'
  return (
    <div className="ring" role="img" aria-label={label}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <defs><linearGradient id={gid} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style={{ stopColor: 'var(--glint)' }} /><stop offset=".5" style={{ stopColor: 'var(--primary)' }} /><stop offset="1" style={{ stopColor: 'var(--secondary)' }} /></linearGradient></defs>
        <circle className="track" cx="60" cy="60" r={r} fill="none" strokeWidth="9" />
        {pct > 0 && <circle className="value" cx="60" cy="60" r={r} fill="none" stroke={`url(#${gid})`} strokeWidth="9" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />}
      </svg>
      <div className="ring-label" aria-hidden="true">
        {total ? <><b>{Math.round(pct * 100)}<small>%</small></b><span>{done} of {total} done</span></> : <><b>–</b><span>Nothing planned</span></>}
      </div>
    </div>
  )
}

/** Deadlines per day for the next seven days; the busiest day is lit. */
function WeekBars({ week }: { week: { day: string; count: number }[] }) {
  const max = Math.max(...week.map(w => w.count))
  const peak = max > 0 ? week.findIndex(w => w.count === max) : -1
  const name = (d: string) => formatDate(d, { weekday: 'short' })
  const summary = week.map(w => `${name(w.day)} ${w.count}`).join(', ')
  return (
    <div className="weekbars" role="img" aria-label={`Deadlines over the next 7 days: ${summary}`}>
      {week.map((w, i) => (
        <span key={w.day} className={`col ${weekday(w.day) % 6 === 0 ? 'is-weekend' : ''}`} aria-hidden="true">
          <span className={`bar ${w.count ? '' : 'empty'} ${i === peak ? 'peak' : ''}`}
            style={{ height: `${w.count ? 18 + (w.count / max) * 82 : 6}%`, animationDelay: `${i * 30}ms` }}>
            {w.count > 0 && <b>{w.count}</b>}
          </span>
          <small>{name(w.day)}</small>
        </span>
      ))}
    </div>
  )
}

function FocusableRow({ t, on, rowProps, hideDue }: { t: Parameters<typeof TaskRow>[0]['task']; on: (id: string) => unknown; rowProps: Omit<Parameters<typeof TaskRow>[0], 'task'>; hideDue?: boolean }) {
  return <TaskRow task={t} {...rowProps} hideDue={hideDue}
    side={<button className="icon-btn sm" aria-label={`Add ${t.title} to today’s priorities`} title="Add to today’s priorities" onClick={() => on(t.id)}><Star size={15} /></button>} />
}
