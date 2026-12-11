import { useMemo, useState, type FormEvent } from 'react'
import { Plus, Search } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, today } from '../domain/dates'
import { dueDay, filterTasks, isOverdue, sortTasks, type SortKey, type TaskFilter } from '../domain/tasks'
import { PRIORITY_LABEL, type Priority, type Task } from '../domain/types'
import { TaskRow } from '../features/TaskRow'
import { openTask } from '../features/editors'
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
  const [grouped, setGrouped] = useState(true)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [quick, setQuick] = useState('')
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
    if (!confirm(`Delete ${chosen.length} task(s)? You can undo right after.`)) return
    if (await actions.remove(chosen)) setSelected(new Set())
  }
  async function quickAdd(e: FormEvent) {
    e.preventDefault()
    if (!quick.trim()) return
    if (await write.insert('tasks', [{ title: quick.trim().slice(0, 300), status: 'todo' }])) setQuick('')
  }

  const groups: [string, Task[]][] = grouped && view === 'open' && sort === 'smart'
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
      <PageHead title="Tasks" sub={`${list.length} ${view === 'open' ? 'open' : view} task${list.length === 1 ? '' : 's'}`}>
        <button className="btn btn-primary" onClick={() => openTask()}><Plus size={16} aria-hidden="true" />New task</button>
      </PageHead>

      <div className="toolbar task-filters">
        <Segmented label="Show" value={view} onChange={v => { setView(v); setSelected(new Set()) }}
          options={[['open', 'Open'], ['completed', 'Completed'], ['archived', 'Archived'], ['all', 'All']]} />
        <label className="row" style={{ position: 'relative', gap: 0 }}>
          <Search size={15} aria-hidden="true" style={{ position: 'absolute', left: 10, color: 'var(--ink-3)' }} />
          <input className="input search" type="search" placeholder="Search" aria-label="Search tasks" style={{ paddingLeft: 30 }}
            value={filter.query ?? ''} onChange={e => up({ query: e.target.value })} />
        </label>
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
        {view === 'open' && sort === 'smart' && <label className="check small"><input type="checkbox" checked={grouped} onChange={e => setGrouped(e.target.checked)} />Group</label>}
      </div>

      {chosen.length > 0 && (
        <div className="bulkbar" role="region" aria-label="Bulk actions">
          <strong className="small">{chosen.length} selected</strong>
          <button className="btn btn-sm" onClick={bulkComplete}>Complete</button>
          <button className="btn btn-sm" onClick={() => bulk({ due_date: d0, due_at: null }, 'Moved to today')}>Due today</button>
          <button className="btn btn-sm" onClick={() => bulk({ due_date: addDays(d0, 1), due_at: null }, 'Moved to tomorrow')}>Tomorrow</button>
          <button className="btn btn-sm" onClick={() => bulk({ focus_date: d0 }, 'Added to today’s priorities')}>Prioritize today</button>
          <select className="select" aria-label="Set priority" style={{ minHeight: 28, width: 'auto', background: 'transparent', color: 'inherit' }} value=""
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
        {view === 'open' && (
          <form className="quick-add" onSubmit={quickAdd}>
            <input className="input" placeholder="Add a task and press Enter" aria-label="Add a task" value={quick} onChange={e => setQuick(e.target.value)} />
            <button className="btn" disabled={!quick.trim()}>Add</button>
          </form>
        )}
        {list.length === 0 ? (
          <Empty title={view === 'open' ? 'No open tasks match' : `No ${view} tasks`}>{filter.query || filter.due !== 'any' ? 'Try clearing a filter.' : undefined}</Empty>
        ) : groups.map(([title, items]) => (
          <div key={title || 'all'}>
            {title && <h2 className="group-title">{title} <span className="num">· {items.length}</span></h2>}
            <ul className="list">
              {items.map(t => <TaskRow key={t.id} task={t} {...rowProps} selectable selected={selected.has(t.id)} onSelect={on => toggleSel(t.id, on)} />)}
            </ul>
          </div>
        ))}
      </section>
    </>
  )
}
