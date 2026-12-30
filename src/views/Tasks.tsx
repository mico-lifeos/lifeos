// All open work in one place. The heading says how much there is; the list next to it is what is in view: open work, the inbox, one project or one subject.
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { href, navigate, useRoute } from '../app/router'
import { useWorld } from '../app/world'
import { useWrite } from '../data/store'
import { addDays, dayIn, diffDays, formatDate, localDate } from '../domain/dates'
import { filterTasks, safeUrl, sortTasks, type SortKey, type TaskFilter } from '../domain/tasks'
import { PRIORITY_LABEL, type Priority, type Project, type Task } from '../domain/types'
import { GROUPS, type TaskView } from '../domain/view'
import { many, words } from '../domain/words'
import { useTaskActions } from '../features/actions'
import { plain } from '../features/Day'
import { openTask } from '../features/editors'
import { InboxList } from '../features/InboxList'
import { NotesFor } from '../features/NotesFor'
import { PROJECT_STATUS, ProjectForm } from '../features/ProjectForm'
import { Missing } from '../features/Outside'
import { Row, swatch } from '../features/TaskRow'
import { toast } from '../ui/toast'
import { useMedia } from '../ui/useMedia'
import { usePop } from '../ui/usePop'
import { CheckButton, DateField, Segmented, ask } from '../ui/ui'

const SORTS: [SortKey, string][] = [['smart', 'What matters first'], ['due', 'Deadline'], ['priority', 'Priority'], ['created', 'Newest'], ['title', 'Title']]
const LEVELS: Priority[] = [4, 3, 2, 1, 0]
const TITLE = { done: 'done', archived: 'archived', all: 'in all' } as Record<string, string>
const SOME = 40

export default function Tasks() {
  const { v } = useWorld(), { query } = useRoute(), view = query.get('view') ?? 'open', id = query.get('id') ?? '', c = v.counts()
  const project = view === 'project' ? v.db.projects.find(p => p.id === id) : undefined, subject = view === 'subject' ? v.db.subjects.find(s => s.id === id) : undefined
  const [making, setMaking] = useState(false), box = v.inbox()
  const head: ReactNode = project?.name ?? subject?.name ?? (view === 'inbox' ? (box.length ? `${words(box.length)} in Inbox.` : 'Inbox is empty.') : view === 'projects' ? `${words(v.projects.length)} active project${v.projects.length === 1 ? '' : 's'}.`
    : view === 'today' ? `${words(c.today)} for today.` : view === 'waiting' ? `${words(c.waiting)} waiting.` : TITLE[view] ? `${view === 'all' ? v.db.tasks.filter(t => !t.parent_id).length : v.db.tasks.filter(t => !t.parent_id && t.status === (view === 'done' ? 'completed' : 'archived')).length} ${TITLE[view]}.`
      : `${words(c.open)} open${c.late ? `, ${words(c.late).toLowerCase()} late` : ''}.`)
  const scopes: [string, string, number][] = [['open', 'Open', c.open], ['today', 'Today', c.today], ['waiting', 'Waiting', c.waiting], ['inbox', 'Inbox', box.length], ['done', 'Done', 0], ['projects', 'Projects', v.projects.length]]
  if ((view === 'project' && !project) || (view === 'subject' && !subject)) return <div className="page wide"><div className="aside"><h1 tabIndex={-1}>This {view} is not here any more.</h1><div className="do" style={{ marginTop: 28 }}><a className="slab" href={href('/tasks')}>All open work</a></div></div></div>
  return (
    <div className="page wide">
      <div className="aside">
        <h1 tabIndex={-1} className={project || subject ? 'named' : undefined}>{head}</h1>
        {project ? <About key={id} p={project} /> : subject ? <p className="lead">{v.subject(id)!.work.length ? `${many(v.subject(id)!.work.length, 'open task')} for this subject.` : 'Nothing is open for this subject.'} <a href={href(`/study/${id}`)}>Open it in Study</a></p> : null}
        {(view === 'open' || view === 'today') && <Missing />}
        <ul className="scopes">{scopes.map(([key, name, n]) => <li key={key}><a href={href(key === 'open' ? '/tasks' : `/tasks?view=${key}`)} aria-current={view === key || (key === 'projects' && !!project) || undefined}>{name}{n > 0 && <i className="num">{n}</i>}</a></li>)}</ul>
      </div>
      <div className="work" key={view + id}>
        {view === 'inbox' ? <InboxList /> : view === 'projects' ? <Projects onNew={() => setMaking(true)} /> : <List view={view} project={project} subject={subject?.id} />}
      </div>
      {making && <ProjectForm onClose={() => setMaking(false)} />}
    </div>
  )
}

function List({ view, project, subject }: { view: string; project?: Project; subject?: string }) {
  const { v } = useWorld(), { query } = useRoute(), actions = useTaskActions(), { db, now, tz, D0 } = v, roomy = useMedia('(min-width: 1000px)')
  const first = query.get('due') as TaskFilter['due'] | null
  const [f, setF] = useState<TaskFilter>({ due: first ?? 'any' }), [sort, setSort] = useState<SortKey>('smart'), [table, setTable] = useState(false), [more, setMore] = useState<Set<string>>(new Set()), [chosen, setChosen] = useState<Set<string> | null>(null)
  const pop = usePop<HTMLDivElement>(), up = (p: Partial<TaskFilter>) => setF(x => ({ ...x, ...p }))
  const on = [f.query?.trim(), f.due && f.due !== 'any', f.priority != null, f.categoryId, f.projectId, f.subjectId, sort !== 'smart'].filter(Boolean).length, clear = () => { setF({ due: 'any' }); setSort('smart') }
  const list = useMemo(() => {
    const scoped = project ? { projectId: project.id } : subject ? { subjectId: subject } : {}, status = view === 'done' ? 'completed' : view === 'archived' || view === 'all' || view === 'waiting' ? view : 'open'
    const rows = sortTasks(filterTasks(db.tasks, { ...f, ...scoped, status }, now, tz), sort, now, tz)
    if (view === 'done' && sort === 'smart') rows.sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
    const seen = rows.map(v.taskView)
    return view === 'today' ? seen.filter(t => t.group === 'Late' || t.group === 'Today') : seen
  }, [v, db.tasks, f, sort, view, project, subject, now, tz])
  const done = project ? db.tasks.filter(t => t.project_id === project.id && !t.parent_id && t.status === 'completed').map(v.taskView) : []
  const groups: [string, TaskView[]][] = table || sort !== 'smart' || ['all', 'archived', 'waiting'].includes(view) ? [['', list]]
    : view === 'done' ? days(list, D0, tz) : GROUPS.map((g): [string, TaskView[]] => [g, list.filter(t => t.group === g)]).filter(([, l]) => l.length)
  if (done.length && !table) groups.push(['Done', done])
  const picked = chosen ? [...list, ...done].filter(t => chosen.has(t.id)) : []
  useEffect(() => { if (chosen && !list.length) setChosen(null) }, [chosen, list.length])
  const mark = (t: TaskView) => (chosen ? { on: chosen.has(t.id), set: (yes: boolean) => setChosen(s => { const n = new Set(s); if (yes) n.add(t.id); else n.delete(t.id); return n }) } : undefined)
  const change = async (patch: Partial<Task>, says: string) => { if (await actions.change(picked.map(t => [t.raw, patch]), `${many(picked.length, 'task')} ${says}`)) setChosen(new Set()) }

  return <>
    <div className="tools">
      <div ref={pop.box}>
        <button type="button" className="text" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>{on ? `${many(on, 'filter')} on` : 'Filter and sort'}</button>
        {pop.open && <div className="pop filters" role="group" aria-label="Filter and sort">
          <input className="input" type="search" placeholder="Words in the title or notes" aria-label="Search tasks" value={f.query ?? ''} onChange={e => up({ query: e.target.value })} />
          <select className="select" aria-label="Deadline" value={f.due ?? 'any'} onChange={e => up({ due: e.target.value as TaskFilter['due'] })}><option value="any">Any deadline</option><option value="overdue">Late</option><option value="today">Due today</option><option value="week">Due in the next 7 days</option><option value="none">No deadline</option></select>
          <select className="select" aria-label="Priority" value={f.priority ?? ''} onChange={e => up({ priority: e.target.value === '' ? null : Number(e.target.value) })}><option value="">Any priority</option>{LEVELS.map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select>
          {db.categories.length > 0 && <select className="select" aria-label="Category" value={f.categoryId ?? ''} onChange={e => up({ categoryId: e.target.value || null })}><option value="">Any category</option>{db.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
          {!project && db.projects.length > 0 && <select className="select" aria-label="Project" value={f.projectId ?? ''} onChange={e => up({ projectId: e.target.value || null })}><option value="">Any project</option>{db.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
          {!subject && db.subjects.length > 0 && <select className="select" aria-label="Subject" value={f.subjectId ?? ''} onChange={e => up({ subjectId: e.target.value || null })}><option value="">Any subject</option>{db.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
          <select className="select" aria-label="Sort by" value={sort} onChange={e => setSort(e.target.value as SortKey)}>{SORTS.map(([key, name]) => <option key={key} value={key}>{key === 'smart' ? name : `By ${name.toLowerCase()}`}</option>)}</select>
          {roomy && <Segmented label="Show as" value={table ? 'table' : 'list'} onChange={x => setTable(x === 'table')} options={[['list', 'List'], ['table', 'Table']]} />}
        </div>}
      </div>
      {on > 0 && <button type="button" className="text" onClick={clear}>Clear</button>}
      <button type="button" className="text" aria-pressed={!!chosen} disabled={!list.length} onClick={() => setChosen(chosen ? null : new Set())}>{chosen ? 'Stop choosing' : 'Choose several'}</button>
    </div>
    {chosen && <div className="bulk" role="region" aria-label="With the chosen tasks">
      <b className="num" aria-live="polite">{picked.length ? `${picked.length} chosen` : 'Choose tasks from the list'}</b>
      {picked.length === 0 ? <button type="button" className="text" onClick={() => setChosen(new Set(list.map(t => t.id)))}>All {list.length}</button> : <>
        <button type="button" className="slab soft" onClick={async () => { for (const t of picked) if (!t.done) await actions.complete(t.raw); setChosen(new Set()) }}>Done</button>
        <button type="button" className="slab soft" onClick={async () => { if (await actions.moveMany(picked.map(t => t.raw), D0)) setChosen(new Set()) }}>Do today</button>
        <button type="button" className="slab soft" onClick={() => void change({ due_date: D0, due_at: null }, 'due today')}>Due today</button>
        <button type="button" className="slab soft" onClick={() => void change({ due_date: addDays(D0, 1), due_at: null }, 'due tomorrow')}>Due tomorrow</button>
        <select className="select" aria-label="Set priority" value="" onChange={e => e.target.value !== '' && void change({ priority: Number(e.target.value) as Priority }, `set to ${PRIORITY_LABEL[Number(e.target.value) as Priority].toLowerCase()} priority`)}><option value="">Priority…</option>{LEVELS.map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select>
        {view !== 'archived' && <button type="button" className="slab soft" onClick={() => void change({ status: 'archived' }, 'archived')}>Archive</button>}
        <button type="button" className="slab soft" onClick={async () => { if (await actions.remove(picked.map(t => t.raw))) setChosen(new Set()) }}>Delete</button></>}
    </div>}
    {!list.length && !done.length ? <div className="first"><p className="lead">{on ? 'No task matches these filters.' : view === 'open' ? 'Nothing is open.' : view === 'today' ? 'Nothing is planned or due today.' : view === 'waiting' ? 'Nothing waits for someone else.' : project ? 'No next step yet. A project without one stands still.' : 'Nothing here yet.'}</p>
      <div className="do">{on ? <button type="button" className="slab soft" onClick={clear}>Clear the filters</button> : !TITLE[view] && <button type="button" className="slab soft" onClick={() => openTask(undefined, project ? { project_id: project.id, category_id: project.category_id, subject_id: project.subject_id } : subject ? { subject_id: subject } : undefined)}>Add a task</button>}</div></div>
      : table && roomy ? <Table list={list} mark={mark} sort={sort} onSort={setSort} />
      : groups.map(([name, l]) => { const all = more.has(name), key = `g-${name.replace(/\W/g, '')}`; return (
        <section key={name} className="group" aria-labelledby={name ? key : undefined} aria-label={name ? undefined : 'Tasks'}>
          {name && <h2 id={key} className={name === 'Late' ? 'late' : undefined}>{name}</h2>}
          <ul className="tlist">{(all ? l : l.slice(0, name === 'Done' ? 5 : SOME)).map(t => <Row key={t.id} t={t} select={mark(t)} />)}</ul>
          {!all && l.length > (name === 'Done' ? 5 : SOME) && <button type="button" className="text" onClick={() => setMore(s => new Set(s).add(name))}>{l.length - (name === 'Done' ? 5 : SOME)} more</button>}
        </section>) })}
  </>
}

/** Finished work by the day it was finished; older than a week by month. */
const days = (list: TaskView[], d0: string, tz: string) => {
  const m = new Map<string, TaskView[]>()
  for (const t of list) { const d = t.raw.completed_at ? localDate(t.raw.completed_at, tz) : null, back = d ? diffDays(d, d0) : 99, name = !d ? 'Earlier' : back === 0 ? 'Today' : back === 1 ? 'Yesterday' : back < 7 ? formatDate(d, { weekday: 'long' }) : formatDate(d, { month: 'long', year: 'numeric' }); m.set(name, [...(m.get(name) ?? []), t]) }
  return [...m]
}

/** The same work as a table, for comparing: every column that can be sorted says so. */
function Table({ list, mark, sort, onSort }: { list: TaskView[]; mark: (t: TaskView) => { on: boolean; set: (on: boolean) => void } | undefined; sort: SortKey; onSort: (k: SortKey) => void }) {
  const actions = useTaskActions(), head = (key: SortKey, name: string) => <th scope="col" aria-sort={sort === key ? (key === 'priority' ? 'descending' : 'ascending') : undefined}><button type="button" className="text" onClick={() => onSort(sort === key ? 'smart' : key)}>{name}</button></th>
  return <div className="table-wrap"><table className="data tasks-table"><thead><tr><th scope="col"><span className="vh">Done</span></th>{head('title', 'Task')}<th scope="col">Part of</th>{head('due', 'Due')}<th scope="col">Takes</th>{head('priority', 'Priority')}</tr></thead>
    <tbody>{list.slice(0, 300).map(t => { const m = mark(t); return <tr key={t.id} data-id={t.id} className={m?.on ? 'chosen' : undefined}><td><label className="check">{m ? <input type="checkbox" className="pick" checked={m.on} aria-label={`Select ${t.title}`} onChange={e => m.set(e.target.checked)} /> : <input type="checkbox" checked={t.done} data-p={t.priority} aria-label={`${t.done ? 'Reopen' : 'Complete'} ${t.title}`} onChange={() => void actions.toggle(t.raw)} />}</label></td>
      <th scope="row"><button type="button" data-main data-row={t.id} data-drag={t.done ? undefined : t.id} onClick={plain(() => openTask(t.id))}>{t.title}</button></th><td>{t.area.color && swatch(t.area.color)}{t.area.name}</td><td className={`num${t.late ? ' late' : ''}`}>{t.dueText || 'None'}</td><td className="num">{t.takes}</td><td>{PRIORITY_LABEL[t.priority]}</td></tr> })}</tbody></table>
    {list.length > 300 && <p className="hint">The first 300 of {list.length}. Filter to see the others.</p>}</div>
}

/** What a project is for, how far it is and what still has to be reached. */
function About({ p }: { p: Project }) {
  const { v } = useWorld(), write = useWrite(), [editing, setEditing] = useState(false), [name, setName] = useState(''), x = v.project(p.id)!, D0 = v.D0
  const links = p.links.flatMap(l => { const u = safeUrl(l.url); return u ? [{ u, name: l.label ?? new URL(u).hostname }] : [] })
  async function add(e: FormEvent) { e.preventDefault(); if (name.trim() && await write.insert('milestones', [{ project_id: p.id, title: name.trim(), sort_order: x.milestones.length + 1 }])) setName('') }
  async function del() {
    if (!await ask({ title: `Delete “${p.name}”?`, body: 'Its milestones are deleted. Its tasks are kept without a project. This cannot be undone.', confirm: 'Delete project', danger: true })) return
    if (await write.remove('projects', [p.id])) { toast({ message: 'Project deleted' }); navigate('/tasks?view=projects') }
  }
  const said = [p.status !== 'active' && PROJECT_STATUS[p.status], x.progress?.label, p.deadline && `due ${dayIn(p.deadline, D0)}`].filter(Boolean).join(', ')
  return <>
    <p className="lead">{said && `${said[0].toUpperCase()}${said.slice(1)}. `}{p.objective}</p>
    {p.description && <p className="hint keep-lines">{p.description}</p>}
    {links.length > 0 && <p className="hint">{links.map((l, i) => <span key={l.u}>{i > 0 && ', '}<a href={l.u} target="_blank" rel="noopener noreferrer">{l.name}</a></span>)}</p>}
    <div className="do" style={{ marginTop: 22 }}><button type="button" className="slab" onClick={() => openTask(undefined, { project_id: p.id, category_id: p.category_id, subject_id: p.subject_id })}>Add a task</button><button type="button" className="slab soft" onClick={() => setEditing(true)}>Edit</button>
      {p.status !== 'completed' && <button type="button" className="slab soft" onClick={() => void write.update('projects', p.id, { status: 'completed', completed_at: new Date().toISOString() })}>Mark completed</button>}</div>
    <ul className="marks">{x.milestones.map(m => <li key={m.id} className={m.done ? 'done' : undefined}><CheckButton checked={m.done} label={`${m.done ? 'Reopen' : 'Complete'} milestone ${m.title}`} onChange={() => void write.update('milestones', m.id, { completed_at: m.done ? null : new Date().toISOString() })} /><b>{m.title}</b>
      <DateField label={`Date for ${m.title}`} value={m.raw.due_date ?? ''} onSave={d => void write.update('milestones', m.id, { due_date: d || null })} /><button type="button" className="text" onClick={() => void write.remove('milestones', [m.id])}>Remove<span className="vh"> {m.title}</span></button></li>)}</ul>
    <form className="add-line" onSubmit={add}><input className="input" placeholder="Add a milestone" aria-label="New milestone" maxLength={200} value={name} onChange={e => setName(e.target.value)} /><button className="btn" disabled={!name.trim()}>Add</button></form>
    <NotesFor project_id={p.id} />
    {p.notes && <p className="hint keep-lines">{p.notes}</p>}
    <button type="button" className="text" onClick={() => void del()}>Delete this project</button>
    {editing && <ProjectForm project={p} onClose={() => setEditing(false)} />}
  </>
}

function Projects({ onNew }: { onNew: () => void }) {
  const { v } = useWorld(), [status, setStatus] = useState<Project['status']>('active'), all = v.db.projects, list = all.filter(p => p.status === status).sort((a, b) => b.priority - a.priority || (a.deadline ?? '9').localeCompare(b.deadline ?? '9'))
  return <>
    <div className="tools"><button type="button" className="slab soft" onClick={onNew}>New project</button>{all.some(p => p.status !== 'active') && <Segmented label="Show" value={status} onChange={setStatus} options={(Object.keys(PROJECT_STATUS) as Project['status'][]).filter(s => s === 'active' || all.some(p => p.status === s)).map(s => [s, PROJECT_STATUS[s]])} />}</div>
    {list.length ? <ul className="lines">{list.map(p => { const x = v.project(p.id)!; return <li key={p.id}><a data-main href={href(`/tasks?view=project&id=${p.id}`)}><b>{p.name}</b></a><span className={x.late ? 'late' : undefined}>{p.deadline ? `due ${dayIn(p.deadline, v.D0)}` : ''}</span>
      <p>{[x.progress?.label, x.next ? `next: ${x.next.title}` : p.status === 'active' && 'no next step'].filter(Boolean).join(', ')}</p></li> })}</ul>
      : <div className="first"><p className="lead">{status === 'active' ? 'No active project. Work with more than one step fits here.' : `No project is ${PROJECT_STATUS[status].toLowerCase()}.`}</p></div>}
  </>
}
