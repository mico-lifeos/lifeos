import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { formatDate, relativeDay, today } from '../domain/dates'
import { compareTasks, isOpen, safeUrl } from '../domain/tasks'
import type { Link, Milestone, Priority, Project, ProjectStatus, Task } from '../domain/types'
import { PRIORITY_LABEL } from '../domain/types'
import { href, navigate } from '../app/router'
import { TaskRow } from '../features/TaskRow'
import { openTask } from '../features/editors'
import { Card, CheckButton, Dialog, Empty, ErrorState, Field, Loading, PageHead, Progress, Segmented } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'

const STATUS: [ProjectStatus, string][] = [['active', 'Active'], ['planned', 'Planned'], ['on_hold', 'On hold'], ['completed', 'Completed'], ['archived', 'Archived']]
const STATUS_TONE: Record<ProjectStatus, string> = { active: 'tone-blue', planned: 'tone-gray', on_hold: 'tone-yellow', completed: 'tone-green', archived: 'tone-gray' }

/** Progress from completion records: milestones when defined, otherwise tasks. */
export function projectProgress(p: Project, milestones: Milestone[], tasks: Task[]): { pct: number; label: string } | null {
  const ms = milestones.filter(m => m.project_id === p.id)
  if (ms.length) { const d = ms.filter(m => m.completed_at).length; return { pct: (d / ms.length) * 100, label: `${d} of ${ms.length} milestones` } }
  const ts = tasks.filter(t => t.project_id === p.id && !t.parent_id && t.status !== 'archived')
  if (ts.length) { const d = ts.filter(t => t.status === 'completed').length; return { pct: (d / ts.length) * 100, label: `${d} of ${ts.length} tasks` } }
  return null
}

export default function Projects() {
  const { data, ready, error, refetch } = useTables('projects', 'milestones', 'tasks', 'categories')
  const { timezone: tz } = useSettings()
  const now = useNow()
  const [status, setStatus] = useState<ProjectStatus>('active')
  const [creating, setCreating] = useState(false)
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading projects" />
  const d0 = today(tz, now)
  const list = data.projects.filter(p => p.status === status).sort((a, b) => b.priority - a.priority || (a.deadline ?? '9').localeCompare(b.deadline ?? '9'))
  const cmp = compareTasks(now, tz)

  return (
    <>
      <PageHead title="Projects" sub="What has to happen next, per project.">
        <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" />New project</button>
      </PageHead>
      <div className="toolbar">
        <Segmented label="Status" value={status} onChange={setStatus} options={STATUS.map(([v, l]) => [v, `${l} (${data.projects.filter(p => p.status === v).length})`])} />
      </div>
      {list.length === 0 ? <div className="card"><Empty title={`No ${STATUS.find(s => s[0] === status)![1].toLowerCase()} projects`} /></div> : (
        <div className="tiles">
          {list.map(p => {
            const next = data.tasks.filter(t => t.project_id === p.id && !t.parent_id && isOpen(t)).sort(cmp)[0]
            const prog = projectProgress(p, data.milestones, data.tasks)
            return (
              <a key={p.id} className="card tile" href={href(`/projects/${p.id}`)} style={{ textDecoration: 'none' }}>
                <div className="row"><h3 style={{ flex: 1 }}>{p.name}</h3>{p.priority >= 3 && <span className={`badge ${p.priority === 4 ? 'tone-red' : 'tone-orange'}`}>{PRIORITY_LABEL[p.priority]}</span>}</div>
                {p.objective && <p className="small muted">{p.objective}</p>}
                <p className={`small ${next ? '' : 'text-orange'}`}><strong>Next:</strong> {next ? next.title : 'No next action defined'}</p>
                {prog && <><Progress value={prog.pct} label={`${p.name} progress`} /><span className="small muted">{prog.label}</span></>}
                {p.deadline && <span className="small muted">Deadline {relativeDay(p.deadline, d0)}</span>}
              </a>
            )
          })}
        </div>
      )}
      {creating && <ProjectForm onClose={() => setCreating(false)} />}
    </>
  )
}

function ProjectForm({ project, onClose }: { project?: Project; onClose: () => void }) {
  const { data } = useTables('categories', 'subjects')
  const write = useWrite()
  const init = useMemo(() => ({
    name: project?.name ?? '', objective: project?.objective ?? '', description: project?.description ?? '', status: project?.status ?? 'active' as ProjectStatus,
    priority: (project?.priority ?? 2) as Priority, deadline: project?.deadline ?? '', category: project?.category_id ?? '', subject: project?.subject_id ?? '',
    links: (project?.links ?? []).map(l => (l.label ? `${l.label} | ${l.url}` : l.url)).join('\n'), notes: project?.notes ?? '',
  }), [project?.updated_at]) // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState(init)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setF(init), [init])
  const up = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(s => ({ ...s, [k]: v }))

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setErr('A name is required.')
    const links: Link[] = []
    for (const line of f.links.split('\n').map(s => s.trim()).filter(Boolean)) {
      const [a, b] = line.includes('|') ? line.split('|').map(s => s.trim()) : [undefined, line]
      const url = safeUrl(b)
      if (!url) return setErr(`Not a valid web link: ${line}`)
      links.push(a ? { label: a, url } : { url })
    }
    const row: Partial<Project> = { name: f.name.trim(), objective: f.objective.trim() || null, description: f.description.trim() || null, status: f.status,
      priority: f.priority, deadline: f.deadline || null, category_id: f.category || null, subject_id: f.subject || null, links, notes: f.notes.trim() || null,
      completed_at: f.status === 'completed' ? (project?.completed_at ?? new Date().toISOString()) : null }
    setBusy(true)
    const id = project?.id ?? crypto.randomUUID()
    const ok = project ? await write.update('projects', project.id, row) : await write.insert('projects', [{ ...row, id }])
    setBusy(false)
    if (!ok) return setErr('Not saved. Your input is still here.')
    onClose()
    if (!project) navigate(`/projects/${id}`)
  }

  return (
    <Dialog open onClose={onClose} title={project ? 'Edit project' : 'New project'} wide dirty={JSON.stringify(f) !== JSON.stringify(init)}
      footer={<><button className="btn" type="button" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="project-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="project-form" className="form-grid" onSubmit={save} noValidate>
        {err && <p className="form-error full" role="alert">{err}</p>}
        <Field label="Name" className="full"><input className="input" autoFocus value={f.name} onChange={e => up('name', e.target.value)} /></Field>
        <Field label="Objective" className="full" hint="What does done look like?"><input className="input" value={f.objective} onChange={e => up('objective', e.target.value)} /></Field>
        <Field label="Status"><select className="select" value={f.status} onChange={e => up('status', e.target.value as ProjectStatus)}>{STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Priority"><select className="select" value={f.priority} onChange={e => up('priority', Number(e.target.value) as Priority)}>{([4, 3, 2, 1, 0] as Priority[]).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></Field>
        <Field label="Deadline"><input className="input" type="date" value={f.deadline} onChange={e => up('deadline', e.target.value)} /></Field>
        <Field label="Category"><select className="select" value={f.category} onChange={e => up('category', e.target.value)}><option value="">None</option>{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Subject (academic project)"><select className="select" value={f.subject} onChange={e => up('subject', e.target.value)}><option value="">None</option>{data.subjects.map(s => <option key={s.id} value={s.id}>{s.code ?? s.name}</option>)}</select></Field>
        <Field label="Description" className="full"><textarea className="textarea" value={f.description} onChange={e => up('description', e.target.value)} /></Field>
        <Field label="Links and resources" className="full" hint="One per line. Optional label: Drive | https://…"><textarea className="textarea" style={{ minHeight: 60 }} value={f.links} onChange={e => up('links', e.target.value)} /></Field>
        <Field label="Notes" className="full"><textarea className="textarea" value={f.notes} onChange={e => up('notes', e.target.value)} /></Field>
      </form>
    </Dialog>
  )
}

export function ProjectDetail({ id }: { id: string }) {
  const { data, ready, error, refetch } = useTables('projects', 'milestones', 'tasks', 'subjects', 'academic_requirements', 'categories')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  const now = useNow()
  const [editing, setEditing] = useState(false)
  const [ms, setMs] = useState('')
  const [showDone, setShowDone] = useState(false)
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading project" />
  const p = data.projects.find(x => x.id === id)
  if (!p) return <Empty title="Project not found" action={<a href={href('/projects')}>Back to projects</a>} />
  const d0 = today(tz, now)
  const tasks = data.tasks.filter(t => t.project_id === id && !t.parent_id).sort(compareTasks(now, tz))
  const open = tasks.filter(isOpen)
  const doneTasks = tasks.filter(t => t.status === 'completed')
  const milestones = data.milestones.filter(m => m.project_id === id).sort((a, b) => a.sort_order - b.sort_order || (a.due_date ?? '').localeCompare(b.due_date ?? ''))
  const prog = projectProgress(p, data.milestones, data.tasks)
  const rowProps = { all: data.tasks, tz, now, subjects: data.subjects, projects: data.projects, reqs: data.academic_requirements }

  async function addMilestone(e: FormEvent) {
    e.preventDefault()
    if (!ms.trim()) return
    if (await write.insert('milestones', [{ project_id: id, title: ms.trim(), sort_order: milestones.length + 1 }])) setMs('')
  }
  async function del() {
    if (!confirm(`Delete project “${p!.name}”? Its milestones are deleted; its tasks are kept without a project.`)) return
    if (await write.remove('projects', [id])) { toast({ message: 'Project deleted' }); navigate('/projects') }
  }

  return (
    <>
      <a className="btn btn-sm btn-ghost" href={href('/projects')} style={{ marginBottom: 8 }}><ArrowLeft size={15} aria-hidden="true" />Projects</a>
      <PageHead title={p.name} sub={<><span className={`badge ${STATUS_TONE[p.status]}`}>{STATUS.find(s => s[0] === p.status)![1]}</span>{p.deadline && <> · Deadline {formatDate(p.deadline, { month: 'long', day: 'numeric', year: 'numeric' })} ({relativeDay(p.deadline, d0)})</>}</>}>
        <button className="btn" onClick={() => setEditing(true)}>Edit</button>
        {p.status !== 'completed' && <button className="btn" onClick={() => write.update('projects', id, { status: 'completed', completed_at: new Date().toISOString() })}>Mark completed</button>}
        <button className="btn btn-primary" onClick={() => openTask(undefined, { project_id: id, category_id: p.category_id, subject_id: p.subject_id })}><Plus size={16} aria-hidden="true" />Task</button>
      </PageHead>
      <div className="today-grid">
        <div className="stack">
          <Card title="Next action">
            {open[0] ? <ul className="list"><TaskRow task={open[0]} {...rowProps} /></ul> : <p className="small text-orange">No next action. Add a task so this project keeps moving.</p>}
          </Card>
          <Card title="Tasks" count={`${open.length} open`} actions={doneTasks.length > 0 && <button className="btn btn-sm btn-ghost" onClick={() => setShowDone(!showDone)}>{showDone ? 'Hide' : 'Show'} completed ({doneTasks.length})</button>}>
            {open.length || showDone ? <ul className="list">{(showDone ? tasks : open).map(t => <TaskRow key={t.id} task={t} {...rowProps} />)}</ul> : <Empty title="No open tasks" />}
          </Card>
        </div>
        <div className="stack">
          <Card title="Overview">
            {prog && <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}><Progress value={prog.pct} label="Project progress" /><span className="small muted">{prog.label}</span></div>}
            <dl className="kv">
              {p.objective && <><dt>Objective</dt><dd>{p.objective}</dd></>}
              {p.description && <><dt>Description</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{p.description}</dd></>}
              <dt>Priority</dt><dd>{PRIORITY_LABEL[p.priority]}</dd>
              {p.subject_id && <><dt>Subject</dt><dd>{data.subjects.find(s => s.id === p.subject_id)?.name}</dd></>}
              {p.links.length > 0 && <><dt>Links</dt><dd style={{ display: 'grid', gap: 2 }}>{p.links.map((l, i) => { const u = safeUrl(l.url); return u ? <a key={i} href={u} target="_blank" rel="noopener noreferrer">{l.label ?? new URL(u).hostname}</a> : null })}</dd></>}
              {p.notes && <><dt>Notes</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{p.notes}</dd></>}
            </dl>
          </Card>
          <Card title="Milestones" count={milestones.length ? `${milestones.filter(m => m.completed_at).length}/${milestones.length}` : undefined}>
            <ul className="list">
              {milestones.map(m => (
                <li key={m.id} className={`task ${m.completed_at ? 'done' : ''}`}>
                  <CheckButton checked={!!m.completed_at} label={`${m.completed_at ? 'Reopen' : 'Complete'} milestone ${m.title}`}
                    onChange={() => write.update('milestones', m.id, { completed_at: m.completed_at ? null : new Date().toISOString() })} />
                  <span style={{ display: 'grid', gap: 2 }}><span className="task-title">{m.title}</span>
                    <input className="input" type="date" aria-label={`Due date for ${m.title}`} value={m.due_date ?? ''} style={{ maxWidth: 170, minHeight: 28, padding: '2px 8px' }}
                      onChange={e => write.update('milestones', m.id, { due_date: e.target.value || null })} /></span>
                  <button className="icon-btn sm" aria-label={`Delete milestone ${m.title}`} onClick={() => write.remove('milestones', [m.id])}><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
            <form className="quick-add" style={{ marginTop: 8 }} onSubmit={addMilestone}>
              <input className="input" placeholder="Add a milestone" aria-label="New milestone" value={ms} onChange={e => setMs(e.target.value)} />
              <button className="btn" disabled={!ms.trim()}>Add</button>
            </form>
          </Card>
          <button className="btn btn-danger" onClick={del} style={{ justifySelf: 'start' }}><Trash2 size={16} aria-hidden="true" />Delete project</button>
        </div>
      </div>
      {editing && <ProjectForm project={p} onClose={() => setEditing(false)} />}
    </>
  )
}
