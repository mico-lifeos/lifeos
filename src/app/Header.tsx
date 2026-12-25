import { useMemo } from 'react'
import { NAMES, type PageId } from './App'
import { goTo } from './motion'
import { href, setQuery, useRoute } from './router'
import { useWorld } from './world'
import { useOnline, useSyncStatus } from '../data/store'
import { addDays, formatDate } from '../domain/dates'
import { turn, viewOf } from '../domain/calendar'
import { pc } from '../domain/words'
import { useTaskActions } from '../features/actions'
import { openEvent } from '../features/editors'
import { usePlatform } from '../platform'
import { toast } from '../ui/toast'
import { usePop } from '../ui/usePop'

interface Item { name: string; count?: string | number; on?: boolean; to?: string; run?: () => void }

/** Says when something is being saved or did not arrive. When all is well it is quiet. */
function Sync() {
  const online = useOnline(), { pending, failed } = useSyncStatus()
  const text = !online ? 'Offline' : pending ? 'Saving…' : failed ? 'Last change failed' : 'Synced'
  return <span className={`sync${online && !pending && !failed ? ' vh' : failed ? ' late' : ''}`} role="status">{text}</span>
}

/** What this page can do beyond what it shows, one list per kind. */
function useOptions(page: PageId): Item[][] {
  const { v } = useWorld(), route = useRoute(), actions = useTaskActions(), { ask } = usePlatform()
  return useMemo(() => {
    const q = route.query, more: Item[] = [['Notes', '/notes'], ['Money', '/money'], ...(ask ? [['Ask Claude', '/claude']] : [])].map(([name, to]) => ({ name, to }))
    if (page === 'today') return [
      [{ name: 'Plan my day', run: () => setQuery({ plan: '1' }) }, { name: 'Move what is left to tomorrow', run: () => { const left = v.day().loose; if (left.length) void actions.moveMany(left.map(t => t.raw), addDays(v.D0, 1)); else toast({ message: 'Nothing is left for today.' }) } }],
      [{ name: 'Today’s briefing', run: () => setQuery({ brief: '1' }, true) }, { name: 'Look at tomorrow', to: `/calendar?view=day&on=${addDays(v.D0, 1)}` }, { name: 'Even out two weeks', to: '/review?even=1' }, { name: 'Arrange this page', run: () => setQuery({ arrange: '1' }) }], more]
    if (page === 'tasks') {
      const view = q.get('view') ?? 'open', id = q.get('id'), c = v.counts(), scope = (name: string, key: string, count?: number): Item => ({ name, count, to: key === 'open' ? '/tasks' : `/tasks?view=${key}`, on: view === key })
      return [[scope('Open', 'open', c.open), scope('Today', 'today', c.today), scope('Waiting', 'waiting', c.waiting), scope('Inbox', 'inbox', v.inbox().length), scope('Done', 'done'), scope('Archived', 'archived')],
        [...v.projects.map(p => ({ name: p.name, count: v.project(p.id)!.open.length, to: `/tasks?view=project&id=${p.id}`, on: view === 'project' && id === p.id })), { name: 'All projects', to: '/tasks?view=projects', on: view === 'projects' }],
        v.subjects.map(s => ({ name: s.name, count: v.subject(s.id)!.work.length, to: `/tasks?view=subject&id=${s.id}`, on: view === 'subject' && id === s.id }))].filter(g => g.length)
    }
    if (page === 'calendar') {
      const at = q.get('on') ?? v.D0, view = viewOf(q, v.S.default_calendar_view), go = (on: string) => setQuery({ on: on === v.D0 ? null : on })
      return [[{ name: 'Today', on: at === v.D0, run: () => go(v.D0) }, { name: 'Next', run: () => go(turn(view, at, 1)) }, { name: 'Previous', run: () => go(turn(view, at, -1)) }],
        [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['agenda', 'Agenda']].map(([key, name]) => ({ name, on: view === key, run: () => setQuery({ view: key }) })), [{ name: 'New event', run: () => openEvent() }]]
    }
    if (page === 'study') return [v.subjects.map(s => { const g = v.subject(s.id)!.grade.current; return { name: s.name, count: g === null ? undefined : `${pc(g)}%`, to: `/study/${s.id}`, on: route.params.id === s.id } }), [{ name: 'Add a subject', run: () => setQuery({ add: 'subject' }) }, { name: 'Paste a class schedule', run: () => setQuery({ add: 'schedule' }) }, { name: 'Semesters', run: () => setQuery({ add: 'terms' }) }]].filter(g => g.length)
    if (page === 'review') return [[['weeks', 'Two weeks'], ['estimates', 'Estimates'], ['measures', 'Measures'], ['habits', 'Habits'], ['goals', 'Goals'], ['areas', 'All areas'], ['week', 'This week in writing']].map(([part, name]) => ({ name, run: () => (q.get('part') === part ? goTo(part) : setQuery({ part })) }))]
    if (page === 'money' || page === 'notes' || page === 'claude') return [more.map(i => ({ ...i, on: i.to === `/${page}` }))]
    return []
  }, [page, route, v, actions, ask])
}

export function Header({ page, onFind }: { page: PageId; onFind: () => void }) {
  const { v } = useWorld(), route = useRoute(), options = useOptions(page), { open, setOpen, box, close } = usePop<HTMLElement>()
  const extra = !['today', 'tasks', 'calendar', 'study', 'review', 'settings', 'none'].includes(page)
  const nav: PageId[] = ['today', 'tasks', 'calendar', 'study', 'review', ...(extra ? [page] : [])]
  const caret = options.length > 0 && <button type="button" className="caret" aria-expanded={open} aria-label={`${NAMES[page]} options`} data-name={page === 'today' ? formatDate(v.D0, { weekday: 'long', month: 'long', day: 'numeric' }) : NAMES[page]} onClick={() => setOpen(!open)}><svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5 6 6.5 11 1.5" /></svg></button>
  return (
    <header className="top" ref={box}>
      <nav aria-label="Pages">{nav.map(id => <span key={id} className={`nav-item${id === page && extra ? ' extra' : ''}`}><a href={href(`/${id}`)} aria-current={id === page ? (route.params.id ? 'true' : 'page') : undefined}>{NAMES[id]}</a>{id === page && caret}</span>)}</nav>
      <Sync />
      <button type="button" className="ask" aria-label="Add or find" onClick={onFind}><span>Add or find</span><kbd aria-hidden="true">/</kbd></button>
      <a className="plain" href={href('/settings')} aria-current={page === 'settings' ? 'page' : undefined}>Settings</a>
      {open && <div className="panel">{options.map((g, n) => <ul key={n}>{g.map(i => <li key={i.name + (i.to ?? '')}>{i.to ? <a href={href(i.to)} aria-current={i.on || undefined} onClick={close}><span>{i.name}</span>{i.count !== undefined && i.count !== 0 && <i className="num">{i.count}</i>}</a>
        : <button type="button" aria-current={i.on || undefined} onClick={() => { close(); i.run!() }}><span>{i.name}</span></button>}</li>)}</ul>)}</div>}
    </header>
  )
}
