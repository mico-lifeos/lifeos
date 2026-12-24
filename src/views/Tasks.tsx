import { useMemo, useState } from 'react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, today } from '../domain/dates'
import { dueDay, filterTasks, isOverdue, sortTasks, type SortKey, type TaskFilter } from '../domain/tasks'
import { PRIORITY_LABEL, type Priority, type Task } from '../domain/types'
import { TaskRow } from '../features/TaskRow'
import { useTaskActions } from '../features/actions'
import { Empty, ErrorState, Loading, PageHead, Segmented } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'
import { useRoute } from '../app/router'

type View = 'open' | 'completed' | 'archived' | 'all'

export default function Tasks() {
  const { data, ready, error, refetch } = useTables('tasks', 'categories', 'projects', 'subjects', 'academic_requirements')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  const actions = useTaskActions()
  const now = useNow()
  const route = useRoute()
  const [view, setView] = useState<View>('open')
  const [filter, setFilter] = useState<TaskFilter>(() => ({ due: (route.query.get('due') as TaskFilter['due']) ?? 'any' }))
  const [sort, setSort] = useState<SortKey>('smart')
  const [filtering, setFiltering] = useState(false)
  const [picking, setPicking] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const d0 = today(tz, now)

  const list = useMemo(() => sortTasks(filterTasks(data.tasks, { ...filter, status: view }, now, tz), sort, now, tz), [data.tasks, filter, view, sort, now, tz])

  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading tasks" />

  const rowProps = { all: data.tasks, tz, now, subjects: data.subjects, projects: data.projects, reqs: data.academic_requirements }
  const chosen = list.filter(t => selected.has(t.id))
  const toggleSel = (id: string, on: boolean) => setSelected(s => { const n = new Set(s); if (on) n.add(id); else n.delete(id); return n })
  const up = (patch: Partial<TaskFilter>) => setFilter(f => ({ ...f, ...patch }))

  async function bulk(patch: Partial<Task>, label: string) {
    const results = await Promise.all(chosen.map(t => write.update('tasks', t.id, patch)))
    const n = results.filter(Boolean).length
    toast({ message: `${label}: ${n} of ${chosen.length}` })
    setSelected(new Set())
  }
  async function bulkComplete() { for (const t of chosen) if (t.status !== 'completed') await actions.complete(t); setSelected(new Set()) }
  async function bulkDelete() {
    if (await actions.remove(chosen)) setSelected(new Set())
  }

  const active = [filter.due && filter.due !== 'any', filter.priority != null, filter.categoryId, filter.projectId, filter.subjectId, sort !== 'smart'].filter(Boolean).length
  const groups: [string, Task[]][] = view === 'open' && sort === 'smart'
    ? ([
        ['Overdue', list.filter(t => isOverdue(t, now, tz))],
        ['Today', list.filter(t => !isOverdue(t, now, tz) && dueDay(t, tz) === d0)],
        ['Next 7 days', list.filter(t => { const d = dueDay(t, tz); return !isOverdue(t, now, tz) && d && d > d0 && d <= addDays(d0, 7) })],
        ['Later', list.filter(t => { const d = dueDay(t, tz); return d && d > addDays(d0, 7) })],
        ['No deadline', list.filter(t => !dueDay(t, tz))],
      ] as [string, Task[]][]).filter(([, l]) => l.length)
    : [['', list]]

  return (
    <>
      <PageHead title="All work" sub={`${list.length} ${view === 'open' ? 'open' : view} task${list.length === 1 ? '' : 's'}`} />

      <div className="toolbar">
        <Segmented label="Show" value={view} onChange={v => { setView(v); setSelected(new Set()) }}
          options={[['open', 'Open'], ['completed', 'Completed'], ['archived', 'Archived'], ['all', 'All']]} />
        <input className="input search" type="search" placeholder="Search" aria-label="Search tasks" value={filter.query ?? ''} onChange={e => up({ query: e.target.value })} />
        <button type="button" className="btn btn-sm" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}>Filter and sort{active > 0 && <span className="fig">{active} on</span>}</button>
        <button type="button" className="btn btn-sm" aria-pressed={picking} onClick={() => { setPicking(!picking); setSelected(new Set()) }}>{picking ? 'Stop selecting' : 'Select several'}</button>
      </div>
      {filtering && <div className="toolbar task-filters" role="group" aria-label="Filter and sort">
        <select className="select" aria-label="Deadline" value={filter.due ?? 'any'} onChange={e => up({ due: e.target.value as TaskFilter['due'] })}>
          <option value="any">Any deadline</option><option value="overdue">Overdue</option><option value="today">Due today</option>
          <option value="week">Next 7 days</option><option value="none">No deadline</option>
        </select>
        <select className="select" aria-label="Priority" value={filter.priority ?? ''} onChange={e => up({ priority: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">Any priority</option>{([4, 3, 2, 1, 0] as Priority[]).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </select>
        <select className="select" aria-label="Category" value={filter.categoryId ?? ''} onChange={e => up({ categoryId: e.target.value || null })}>
          <option value="">All categories</option>{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="select" aria-label="Project" value={filter.projectId ?? ''} onChange={e => up({ projectId: e.target.value || null })}>
          <option value="">All projects</option>{data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select" aria-label="Subject" value={filter.subjectId ?? ''} onChange={e => up({ subjectId: e.target.value || null })}>
          <option value="">All subjects</option>{data.subjects.map(s => <option key={s.id} value={s.id}>{s.code ?? s.name}</option>)}
        </select>
        <select className="select" aria-label="Sort" value={sort} onChange={e => setSort(e.target.value as SortKey)}>
          <option value="smart">Sort: Smart</option><option value="due">Sort: Deadline</option><option value="priority">Sort: Priority</option>
          <option value="created">Sort: Newest</option><option value="title">Sort: Title</option>
        </select>
        {active > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setFilter(f => ({ due: 'any', query: f.query })); setSort('smart') }}>Clear</button>}
      </div>}

      {chosen.length > 0 && (
        <div className="bulkbar" role="region" aria-label="Bulk actions">
          <strong className="small">{chosen.length} selected</strong>
          <button className="btn btn-sm" onClick={bulkComplete}>Complete</button>
          <button className="btn btn-sm" onClick={() => bulk({ due_date: d0, due_at: null }, 'Moved to today')}>Due today</button>
          <button className="btn btn-sm" onClick={() => bulk({ due_date: addDays(d0, 1), due_at: null }, 'Moved to tomorrow')}>Tomorrow</button>
          <button className="btn btn-sm" onClick={() => bulk({ focus_date: d0 }, 'Chosen for today')}>Work on today</button>
          <select className="select" aria-label="Set priority" value=""
            onChange={e => e.target.value !== '' && bulk({ priority: Number(e.target.value) as Priority }, 'Priority set')}>
            <option value="">Priority…</option>{([4, 3, 2, 1, 0] as Priority[]).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
          {view !== 'archived' && <button className="btn btn-sm" onClick={() => bulk({ status: 'archived' }, 'Archived')}>Archive</button>}
          <button className="btn btn-sm" onClick={bulkDelete}>Delete</button>
          <span className="spacer" />
          <button className="btn btn-sm" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      <section className="card">
        {list.length === 0 ? (
          <Empty title={view === 'open' ? (filter.query || active ? 'No open tasks match' : 'Nothing open') : `No ${view} tasks`}>{filter.query || active ? 'Try clearing the search or a filter.' : undefined}</Empty>
        ) : groups.map(([title, items]) => (
          <div key={title || 'all'}>
            {title && <h2 className="group-title">{title}<span className="fig">{items.length}</span></h2>}
            <ul className="list">
              {items.map(t => <TaskRow key={t.id} task={t} {...rowProps} selectable={picking} selected={selected.has(t.id)} onSelect={on => toggleSel(t.id, on)} />)}
            </ul>
          </div>
        ))}
      </section>
    </>
  )
}
