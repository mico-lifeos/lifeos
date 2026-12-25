import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { navigate } from '../app/router'
import { useTables, useWrite } from '../data/store'
import { safeUrl } from '../domain/tasks'
import { PRIORITY_LABEL, type Link, type Priority, type Project, type ProjectStatus } from '../domain/types'
import { Dialog, Field } from '../ui/ui'

export const PROJECT_STATUS: Record<ProjectStatus, string> = { active: 'Active', planned: 'Planned', on_hold: 'On hold', completed: 'Completed', archived: 'Archived' }

/** Every field of a project. */
export function ProjectForm({ project, onClose }: { project?: Project; onClose: () => void }) {
  const { data } = useTables('categories', 'subjects', 'goals')
  const write = useWrite()
  const init = useMemo(() => ({
    name: project?.name ?? '', objective: project?.objective ?? '', description: project?.description ?? '', status: project?.status ?? 'active' as ProjectStatus,
    priority: (project?.priority ?? 2) as Priority, deadline: project?.deadline ?? '', category: project?.category_id ?? '', subject: project?.subject_id ?? '', goal: project?.goal_id ?? '',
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
      priority: f.priority, deadline: f.deadline || null, category_id: f.category || null, subject_id: f.subject || null, goal_id: f.goal || null, links, notes: f.notes.trim() || null,
      completed_at: f.status === 'completed' ? (project?.completed_at ?? new Date().toISOString()) : null }
    setBusy(true)
    const id = project?.id ?? crypto.randomUUID()
    const ok = project ? await write.update('projects', project.id, row) : await write.insert('projects', [{ ...row, id }])
    setBusy(false)
    if (!ok) return setErr('Not saved. Your input is still here.')
    onClose()
    if (!project) navigate(`/tasks?view=project&id=${id}`)
  }

  return (
    <Dialog open onClose={onClose} title={project ? 'Edit project' : 'New project'} wide dirty={JSON.stringify(f) !== JSON.stringify(init)}
      footer={<><button className="btn" type="button" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="project-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="project-form" className="form-grid" onSubmit={save} noValidate>
        {err && <p className="form-error full" role="alert">{err}</p>}
        <Field label="Name" className="full"><input className="input" data-focus value={f.name} onChange={e => up('name', e.target.value)} /></Field>
        <Field label="Objective" className="full" hint="What does done look like?"><input className="input" value={f.objective} onChange={e => up('objective', e.target.value)} /></Field>
        <Field label="Status"><select className="select" value={f.status} onChange={e => up('status', e.target.value as ProjectStatus)}>{(Object.entries(PROJECT_STATUS) as [ProjectStatus, string][]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        <Field label="Priority"><select className="select" value={f.priority} onChange={e => up('priority', Number(e.target.value) as Priority)}>{([4, 3, 2, 1, 0] as Priority[]).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></Field>
        <Field label="Deadline"><input className="input" type="date" value={f.deadline} onChange={e => up('deadline', e.target.value)} /></Field>
        <Field label="Category"><select className="select" value={f.category} onChange={e => up('category', e.target.value)}><option value="">None</option>{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Subject"><select className="select" value={f.subject} onChange={e => up('subject', e.target.value)}><option value="">None</option>{data.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        {data.goals.length > 0 && <Field label="Goal" hint="What this project moves forward."><select className="select" value={f.goal} onChange={e => up('goal', e.target.value)}><option value="">None</option>{data.goals.filter(g => g.status === 'active' || g.id === f.goal).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select></Field>}
        <Field label="Description" className="full"><textarea className="textarea" value={f.description} onChange={e => up('description', e.target.value)} /></Field>
        <Field label="Links and resources" className="full" hint="One per line. Optional label: Drive | https://…"><textarea className="textarea" style={{ minHeight: 60 }} value={f.links} onChange={e => up('links', e.target.value)} /></Field>
        <Field label="Notes" className="full"><textarea className="textarea" value={f.notes} onChange={e => up('notes', e.target.value)} /></Field>
      </form>
    </Dialog>
  )
}
