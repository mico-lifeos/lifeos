import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { href, navigate, useRoute, type Route } from './router'
import { useSignOut } from './Auth'
import { Backdrop } from './backdrop'
import { Find } from './Find'
import { Header } from './Header'
import { useKeys } from './keys'
import { EASE, anim } from './motion'
import { useReminders } from './reminders'
import { WorldProvider, useWorld } from './world'
import { useBackend, useOnline } from '../data/store'
import { many } from '../domain/words'
import { useDrag } from '../features/Day'
import { EditorHost, openEvent, openTask, usePanel } from '../features/editors'
import { saveBackup } from '../features/backup'
import type { PaletteEntry } from '../features/Capture'
import { FocusBar, useFocus } from '../features/Focus'
import { TaskSheet } from '../features/TaskSheet'
import { session, usePlatform } from '../platform'
import { Toaster } from '../ui/toast'
import { Boundary, Broken, ErrorState, Loading } from '../ui/ui'
import Today from '../views/Today'

// Other pages load on demand to keep the first load small, and are fetched once the first page is idle: they then open at once,
// also offline (the service worker keeps them) and after a release has replaced the files on the server.
const FILES: Partial<Record<PageId, () => Promise<{ default: ComponentType<{ id?: string }> }>>> = {
  tasks: () => import('../views/Tasks'), calendar: () => import('../views/Calendar'), study: () => import('../views/Study'), review: () => import('../views/Review'), focus: () => import('../views/Focus'),
  settings: () => import('../views/Settings'), money: () => import('../views/Money'), notes: () => import('../views/Notes'), claude: () => import('../views/Claude'),
}
const here: Partial<Record<PageId, ComponentType<{ id?: string }>>> = { today: Today }
const bring = (page: PageId) => FILES[page]!().then(m => { here[page] = m.default })

export type PageId = 'today' | 'tasks' | 'calendar' | 'study' | 'review' | 'focus' | 'settings' | 'money' | 'notes' | 'claude' | 'none'
const PAGE: Record<string, PageId> = { today: 'today', tasks: 'tasks', calendar: 'calendar', academics: 'study', subject: 'study', review: 'review', focus: 'focus', settings: 'settings', money: 'money', notes: 'notes', note: 'notes', claude: 'claude' }
export const NAMES: Record<PageId, string> = { today: 'Today', tasks: 'Tasks', calendar: 'Calendar', study: 'Study', review: 'Review', focus: 'Focus', settings: 'Settings', money: 'Money', notes: 'Notes', claude: 'Ask Claude', none: 'Not found' }
const ORDER: PageId[] = ['today', 'tasks', 'calendar', 'study', 'review']
/** Addresses of earlier versions still lead to the place that took over their work. */
const moved = (r: Route): string | null => ({ ahead: '/review', areas: '/review?part=areas', projects: '/tasks?view=projects', inbox: '/tasks?view=inbox', project: `/tasks?view=project&id=${r.params.id}`, goals: '/review?part=goals', insights: '/review?part=estimates' })[r.name] ?? null

/** A page comes in from the side it lies on; on the first load nothing moves here. */
let last: PageId | null = null
function Arrive({ page, children }: { page: PageId; children: ReactNode }) {
  useLayoutEffect(() => {
    const from = last; last = page
    if (!from || from === page) return
    const side = ORDER.indexOf(page) < ORDER.indexOf(from) ? -1 : 1
    document.querySelectorAll('#main .page > *:not(.work), #main .work > *').forEach((el, n) => { if (n < 9) anim(el, [{ opacity: 0, transform: `translateX(${28 * side}px)` }, { opacity: 1, transform: 'none' }], { ms: 340, delay: n * 26 }) })
    for (const part of ['.col-head', '.col']) document.querySelectorAll(`#main ${part}`).forEach((el, n) => anim(el, [{ opacity: 0, transform: 'perspective(1200px) rotateY(-38deg)', transformOrigin: '0 50%' }, { opacity: 1, transform: 'none', transformOrigin: '0 50%' }], { ms: 420, ease: EASE.sheet, delay: n * 26 }))
  }, [page])
  return children
}

/** Shows a page in the moment its file is here. Not with React's `lazy`: that keeps its waiting line for 300 ms, even when the file came long ago. */
function Page({ page, id }: { page: PageId; id?: string }) {
  const [View, show] = useState(() => here[page]), [fault, fail] = useState<{ error: unknown } | null>(null)
  useEffect(() => { if (View) return; let on = true; bring(page).then(() => on && show(() => here[page]), error => on && fail({ error })); return () => { on = false } }, [page, View])
  if (fault) throw fault.error
  return View ? <Arrive page={page}><View id={id} /></Arrive> : <div className="page waits"><Loading /></div>
}

/** Says only what is known to have happened. */
const Opening = () => (
  <div className="page" role="status"><h1 className="mid">Opening your day.</h1>
    <ol className="steps-real"><li className="done">LifeOS is loaded</li><li className="busy">Reading your records</li><li>Working out what fits today</li></ol></div>
)

/** The last resort, when not even the frame can be drawn. The backup is read straight from where the records are kept. */
function Rescue({ error }: { error: Error }) {
  const backend = useBackend()
  return <main className="auth"><div className="door" role="alert"><h1 className="mid">LifeOS could not be shown.</h1><p className="lead">Your records have not been changed. Reload the page. If this stays, save a backup.</p><p className="hint">{error.message}</p>
    <button type="button" className="slab" onClick={() => location.reload()}>Reload LifeOS</button><button type="button" className="text" onClick={() => void saveBackup(backend, new Date().toISOString().slice(0, 10))}>Save a full backup</button></div><Toaster /></main>
}

export default function App() { return <Boundary fallback={e => <Rescue error={e} />}><WorldProvider><Shell /></WorldProvider></Boundary> }

function Shell() {
  const route = useRoute(), { v, ready, error, fault, refetch } = useWorld(), signOut = useSignOut(), online = useOnline()
  const { accounts, kind, damaged } = useBackend(), { ask } = usePlatform(), focus = useFocus(), sheet = usePanel()
  const main = useRef<HTMLElement>(null), first = useRef(true)
  const [find, setFind] = useState<{ start?: string } | null>(null)
  const page = PAGE[route.name] ?? 'none', to = moved(route)
  const extra = useMemo(() => [['money', 'spending budget'], ['notes', 'write pages'], ...(ask ? [['claude', 'assistant question']] : [])] as [PageId, string][], [ask])
  const entries = useMemo<PaletteEntry[]>(() => [
    ...([['today', 'now home brief'], ['tasks', 'inbox projects areas work'], ['calendar', 'timetable week month'], ['study', 'academics subjects grades syllabus'], ['review', 'weekly insights goals habits load ahead'], ...extra, ['settings', 'preferences theme backup export import calendar sign out']] as [PageId, string][])
      .map(([id, words]) => ({ kind: 'page' as const, id: `/${id}`, title: NAMES[id], words: `go to open ${words}`, run: () => navigate(`/${id}`) })),
    { kind: 'page', id: '/tasks?view=inbox', title: 'Inbox', words: 'go to open sort', run: () => navigate('/tasks?view=inbox') },
    ...v.projects.map(p => ({ kind: 'page' as const, id: `/tasks?view=project&id=${p.id}`, title: `Project: ${p.name}`, words: 'project open', run: () => navigate(`/tasks?view=project&id=${p.id}`) })),
    { kind: 'command', id: 'plan', title: 'Plan my day', words: 'fit free time suggest', run: () => navigate('/today?plan=1') },
    { kind: 'command', id: 'brief', title: 'Today’s briefing', words: 'morning brief summary news', run: () => navigate('/today?brief=1') },
    { kind: 'command', id: 'task', title: 'New task, all fields', words: 'add create', run: () => openTask() },
    { kind: 'command', id: 'event', title: 'New event, all fields', words: 'add create calendar', run: () => openEvent() },
    { kind: 'command', id: 'subject', title: 'Add a subject', words: 'new course class syllabus', run: () => navigate('/study?add=subject') },
    focus.running ? { kind: 'command', id: 'focus', title: 'Stop the focus session', words: 'timer', run: () => void focus.stop() } : { kind: 'command', id: 'focus', title: 'Start a focus session', words: 'timer pomodoro', run: () => void focus.begin() },
    ...(accounts ? [{ kind: 'command' as const, id: 'out', title: 'Sign out', words: 'log out account', run: signOut }] : []),
  ], [extra, v.projects, focus, accounts, signOut])
  const write = useCallback((start?: string) => setFind(f => f ?? { start }), [])
  useReminders(); useDrag(); useKeys({ page, write })
  useEffect(() => { if (!online) return; const t = setTimeout(() => { Object.keys(FILES).forEach(p => void bring(p as PageId).catch(() => {})); document.fonts.forEach(f => void f.load().catch(() => {})) }, 4000); return () => clearTimeout(t) }, [online])
  useEffect(() => { // also from the tray icon and the global shortcut of the desktop app
    const add = (e: Event) => { if (!document.querySelector('dialog[open]')) write((e as CustomEvent<string | null>).detail ?? undefined) }
    const roll = () => document.documentElement.toggleAttribute('data-scrolled', scrollY > 4)
    addEventListener('lifeos:capture', add); addEventListener('scroll', roll, { passive: true }); roll()
    return () => { removeEventListener('lifeos:capture', add); removeEventListener('scroll', roll) }
  }, [write])

  useLayoutEffect(() => { if (to) location.replace(href(to)) }, [to])
  useLayoutEffect(() => { document.documentElement.dataset.page = page }, [page])
  const title = page === 'study' && route.params.id ? v.subject(route.params.id)?.name ?? NAMES.study : NAMES[page]
  useEffect(() => { document.title = `${title} · LifeOS` }, [title])
  const place = `${route.name}${route.name === 'note' ? '' : route.params.id ?? ''}`
  useEffect(() => {
    if (first.current) { first.current = false; return } // on navigation only: taking focus on load is refused inside a frame
    if (!main.current?.contains(document.activeElement)) main.current?.focus({ preventScroll: true }) // unless the page put it in a field of its own
    window.scrollTo(0, 0)
  }, [place])

  const lost = ready && page !== 'settings' ? damaged?.().length ?? 0 : 0 // a page must not say “nothing here” about records it could not read
  const own = page === 'settings' || page === 'money' || page === 'notes' // these read their records themselves
  const view = to ? null : fault && !own ? <Broken error={fault} onRetry={refetch} /> : error ? <ErrorState error={error} onRetry={refetch} />
    : !ready && !fault && page !== 'settings' ? <Opening />
    : page !== 'none' ? <Page page={page} id={route.params.id} /> : <div className="page"><h1 className="mid">There is no such page.</h1><div className="do"><a className="slab" href={href('/today')}>Go to Today</a></div></div>

  return <>
    <Backdrop />
    <a className="skip-link" href="#main" onClick={e => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
    {page !== 'focus' && <Header page={page} onFind={() => write()} />}
    {kind === 'memory' && !accounts ? <p className="net sample" role="status"><span>Sample data. Nothing you do here is saved.</span> <button type="button" onClick={() => { session.set('lifeos.sample', '0'); location.reload() }}>Leave</button></p>
      : !online ? <p className="net" role="alert"><span><b>Offline.</b> Changes can’t be saved until the connection returns.</span></p>
      : lost > 0 && <p className="net" role="status"><span><b>{many(lost, 'record')} cannot be shown.</b></span> <a className="text" href={href('/settings?part=data')}>See which</a></p>}
    <main id="main" ref={main} tabIndex={-1} className={`p-${page}`}><Boundary key={place}>{view}</Boundary></main>
    {sheet && ready && <TaskSheet />}
    <FocusBar />
    {find && <Find entries={entries} start={find.start} onClose={() => setFind(null)} />}
    <EditorHost />
    <Toaster />
  </>
}
