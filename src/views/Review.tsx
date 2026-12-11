import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { useBackend, useSettings, useTables } from '../data/store'
import { addDays, formatDate, localDate, startOfWeek, today } from '../domain/dates'
import { itemsInRange } from '../domain/calendar'
import { stageOf } from '../domain/academics'
import { compareTasks, dueDay, isOpen, isOverdue } from '../domain/tasks'
import { href } from '../app/router'
import { TaskRow } from '../features/TaskRow'
import { download, exportAll } from '../data/portability'
import { Card, Empty, ErrorState, Loading, PageHead } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'

export default function Review() {
  const { data, ready, error, refetch } = useTables('tasks', 'events', 'projects', 'milestones', 'academic_requirements', 'subjects', 'study_topics', 'inbox_items')
  const settings = useSettings()
  const backend = useBackend()
  const tz = settings.timezone
  const now = useNow()
  const [offset, setOffset] = useState(0)
  const d0 = today(tz, now)
  const from = addDays(startOfWeek(d0, settings.week_start), offset * 7)
  const to = addDays(from, 6)
  const nextFrom = addDays(to, 1), nextTo = addDays(to, 7)
  const inWeek = (iso: string | null) => !!iso && localDate(iso, tz) >= from && localDate(iso, tz) <= to

  const v = useMemo(() => {
    const top = data.tasks.filter(t => !t.parent_id)
    const cmp = compareTasks(now, tz)
    return {
      completed: top.filter(t => t.status === 'completed' && inWeek(t.completed_at)).sort((a, b) => a.completed_at!.localeCompare(b.completed_at!)),
      overdue: top.filter(t => isOverdue(t, now, tz)).sort(cmp),
      nextWeek: top.filter(t => { const d = dueDay(t, tz); return isOpen(t) && d && d >= nextFrom && d <= nextTo }).sort(cmp),
      nextEvents: itemsInRange(data.events, [], nextFrom, nextTo, tz),
      milestones: data.milestones.filter(m => inWeek(m.completed_at)),
      requirements: top.filter(t => t.kind === 'requirement' && t.status !== 'archived' && !['confirmed', 'graded'].includes(stageOf(t, data.academic_requirements.find(r => r.task_id === t.id)))).sort(cmp),
      study: top.filter(t => t.kind === 'study' && t.status === 'completed' && inWeek(t.completed_at)),
      reviewed: data.study_topics.filter(t => t.last_reviewed_on && t.last_reviewed_on >= from && t.last_reviewed_on <= to),
      inbox: data.inbox_items.filter(i => !i.processed_at),
      noNext: data.projects.filter(p => p.status === 'active' && !top.some(t => t.project_id === p.id && isOpen(t))),
    }
  }, [data, from, to, now, tz]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading review" />
  const rowProps = { all: data.tasks, tz, now, subjects: data.subjects, projects: data.projects, reqs: data.academic_requirements }

  async function backup() {
    try {
      download(`lifeos-export-${d0}.json`, JSON.stringify(await exportAll(backend), null, 2), 'application/json')
      toast({ message: 'Backup downloaded. Keep it somewhere private (not in a public repository).' })
    } catch (e) { toast({ tone: 'error', message: `Export failed: ${e instanceof Error ? e.message : e}` }) }
  }

  return (
    <>
      <PageHead title="Weekly review" sub={`${formatDate(from, { month: 'short', day: 'numeric' })} – ${formatDate(to, { month: 'short', day: 'numeric', year: 'numeric' })}`}>
        <button className="icon-btn" aria-label="Previous week" onClick={() => setOffset(o => o - 1)}><ChevronLeft size={18} /></button>
        <button className="btn btn-sm" onClick={() => setOffset(0)} disabled={offset === 0}>This week</button>
        <button className="icon-btn" aria-label="Next week" onClick={() => setOffset(o => o + 1)} disabled={offset >= 0}><ChevronRight size={18} /></button>
      </PageHead>

      <div className="summary" aria-label="Week in numbers">
        <span className="badge tone-green">{v.completed.length} tasks completed</span>
        <span className="badge tone-green">{v.milestones.length} milestones reached</span>
        <span className="badge">{v.study.length} study sessions · {v.reviewed.length} topic reviews</span>
        <span className={`badge ${v.overdue.length ? 'tone-red' : ''}`}>{v.overdue.length} overdue now</span>
        <span className={`badge ${v.inbox.length ? 'tone-orange' : ''}`}>{v.inbox.length} in inbox</span>
      </div>

      <div className="grid-2">
        <div className="stack">
          <Card title="1. Clear the inbox" count={v.inbox.length}>
            {v.inbox.length ? <p className="small">{v.inbox.length} item(s) still to process. <a href={href('/inbox')}>Open Inbox</a></p> : <p className="small muted">Inbox is empty.</p>}
          </Card>
          <Card title="2. Deal with overdue work" count={v.overdue.length}>
            {v.overdue.length ? <ul className="list">{v.overdue.map(t => <TaskRow key={t.id} task={t} {...rowProps} />)}</ul> : <Empty title="Nothing overdue" />}
          </Card>
          <Card title="3. Projects without a next action" count={v.noNext.length}>
            {v.noNext.length ? <ul className="list">{v.noNext.map(p => <li key={p.id} className="task" style={{ gridTemplateColumns: '1fr' }}><a href={href(`/projects/${p.id}`)}>{p.name}</a></li>)}</ul>
              : <p className="small muted">Every active project has a next action.</p>}
          </Card>
          <Card title="4. Next week" count={`${v.nextWeek.length} deadlines · ${v.nextEvents.length} events`}>
            {v.nextWeek.length ? <ul className="list">{v.nextWeek.map(t => <TaskRow key={t.id} task={t} {...rowProps} />)}</ul> : <Empty title="No deadlines next week" />}
            <div className="row" style={{ marginTop: 10 }}>
              <a className="btn btn-sm" href={href('/calendar')}>Open calendar</a>
              <a className="btn btn-sm" href={href('/tasks?due=week')}>Plan tasks</a>
            </div>
          </Card>
          <Card title="5. Back up your data">
            <p className="small muted" style={{ marginBottom: 10 }}>The free database tier has no automatic backups. A weekly export keeps a copy you control.</p>
            <button className="btn" onClick={backup}><Download size={16} aria-hidden="true" />Download JSON backup</button>
          </Card>
        </div>
        <div className="stack">
          <Card title="Completed this week" count={v.completed.length}>
            {v.completed.length ? <ul className="list">{v.completed.map(t => <TaskRow key={t.id} task={t} {...rowProps} hideDue />)}</ul> : <Empty title="No completed tasks this week" />}
          </Card>
          <Card title="Milestones reached" count={v.milestones.length}>
            {v.milestones.length ? <ul className="list">{v.milestones.map(m => <li key={m.id} className="task" style={{ gridTemplateColumns: '1fr' }}>
              <span><span className="task-title">{m.title}</span> <span className="task-meta">{data.projects.find(p => p.id === m.project_id)?.name}</span></span></li>)}</ul>
              : <p className="small muted">None this week.</p>}
          </Card>
          <Card title="Remaining academic requirements" count={v.requirements.length}>
            {v.requirements.length ? <ul className="list">{v.requirements.map(t => <TaskRow key={t.id} task={t} {...rowProps} />)}</ul> : <Empty title="All requirements confirmed or graded" />}
          </Card>
          <Card title="Study" count={`${v.study.length} sessions`}>
            {v.study.length + v.reviewed.length ? <ul className="list">
              {v.study.map(t => <TaskRow key={t.id} task={t} {...rowProps} hideDue />)}
              {v.reviewed.map(t => <li key={t.id} className="task" style={{ gridTemplateColumns: '1fr' }}><span className="small">Reviewed: {t.title}</span></li>)}
            </ul> : <p className="small muted">No study sessions or reviews recorded this week.</p>}
          </Card>
        </div>
      </div>
    </>
  )
}
