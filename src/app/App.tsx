import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Plus, Settings as SettingsIcon, WifiOff } from 'lucide-react'
import { href, navigate, useRoute } from './router'
import { DayLine } from './DayLine'
import { useSignOut } from './Auth'
import { useReminders } from './reminders'
import { useBackend, useOnline, useSyncStatus, useTable } from '../data/store'
import { session, usePlatform } from '../platform'
import { Toaster } from '../ui/toast'
import { Boundary, Loading } from '../ui/ui'
import { WIDE, useMedia } from '../ui/useMedia'
import { Bar, CaptureSheet, type PaletteEntry } from '../features/Capture'
import { EditorHost, openEvent, openTask } from '../features/editors'
import { FocusBar, useFocus } from '../features/Focus'
import { TaskPanel } from '../features/TaskPanel'
import Now from '../views/Now'
// Other pages load on demand to keep the first load small, and are fetched once the first page is idle: they then open at once,
// also offline (the service worker keeps them) and after a release has replaced the files on the server.
const PAGES = {
  ahead: () => import('../views/Ahead'), areas: () => import('../views/Areas'), money: () => import('../views/Money'), notes: () => import('../views/Notes'), tasks: () => import('../views/Tasks'),
  calendar: () => import('../views/Calendar'), inbox: () => import('../views/Inbox'), projects: () => import('../views/Projects'), academics: () => import('../views/Academics'),
  review: () => import('../views/Review'), settings: () => import('../views/Settings'), goals: () => import('../views/Goals'), insights: () => import('../views/Insights'), claude: () => import('../views/Claude'),
}
const Ahead = lazy(PAGES.ahead), Areas = lazy(PAGES.areas), Money = lazy(PAGES.money), Notes = lazy(PAGES.notes), Tasks = lazy(PAGES.tasks)
const Calendar = lazy(PAGES.calendar), InboxView = lazy(PAGES.inbox), Review = lazy(PAGES.review), Settings = lazy(PAGES.settings), Goals = lazy(PAGES.goals), Insights = lazy(PAGES.insights), Claude = lazy(PAGES.claude)
const Projects = lazy(PAGES.projects), ProjectDetail = lazy(() => PAGES.projects().then(m => ({ default: m.ProjectDetail })))
const Academics = lazy(PAGES.academics), SubjectDetail = lazy(() => PAGES.academics().then(m => ({ default: m.SubjectDetail })))

/** Four places, by question: what now, what is coming, what am I carrying, how did it go. Everything else belongs to one of them. */
const PLACES: { path: string; name: string; pages: [string, string][] }[] = [
  { path: '/today', name: 'Now', pages: [] },
  { path: '/ahead', name: 'Ahead', pages: [['/ahead', 'Load'], ['/calendar', 'Timetable']] },
  { path: '/areas', name: 'Areas', pages: [['/areas', 'Overview'], ['/tasks', 'All work'], ['/inbox', 'Inbox'], ['/academics', 'Study'], ['/projects', 'Projects'], ['/goals', 'Goals and habits'], ['/money', 'Money'], ['/notes', 'Notes'], ['/claude', 'Ask Claude']] },
  { path: '/review', name: 'Review', pages: [['/review', 'This week'], ['/insights', 'Measures']] },
]
/** Other words people look for. */
const WORDS: Record<string, string> = { '/today': 'today home', '/ahead': 'plan load week', '/calendar': 'calendar', '/tasks': 'tasks', '/academics': 'academics subjects grades', '/money': 'spending budget', '/review': 'weekly review', '/insights': 'insights' }
const PARENT: Record<string, string> = { today: '/today', project: '/projects', subject: '/academics', note: '/notes' }
const TITLES: Record<string, string> = { project: 'Project', subject: 'Subject', note: 'Note', settings: 'Settings', notfound: 'Not found' }

function SyncIndicator() {
  const online = useOnline()
  const { pending, failed } = useSyncStatus()
  const [cls, text] = !online ? ['offline', 'Offline'] : pending ? ['pending', 'Saving…'] : failed ? ['failed', 'Last change failed'] : ['', 'Synced']
  return <div className={`sync ${cls}`} role="status" aria-live="polite"><span className="dot" aria-hidden="true" /><span className="status-text">{text}</span></div>
}

export default function App() {
  const route = useRoute()
  const signOut = useSignOut()
  const online = useOnline()
  const wide = useMedia(WIDE)
  const [sheet, setSheet] = useState(false)
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)
  const { accounts, kind } = useBackend()
  const { ask } = usePlatform()
  const focus = useFocus()
  const inbox = useTable('inbox_items').data?.filter(i => !i.processed_at).length ?? 0
  const path = PARENT[route.name] ?? `/${route.name}`
  const places = useMemo(() => PLACES.map(p => ({ ...p, pages: p.pages.filter(([to]) => to !== '/claude' || ask) })), [ask])
  const place = places.find(p => p.path === path || p.pages.some(([to]) => to === path))
  const entries = useMemo<PaletteEntry[]>(() => [
    ...places.flatMap(p => (p.pages.length ? p.pages.map(([to, name]) => ({ to, name: to === p.path ? `${p.name}: ${name}` : name })) : [{ to: p.path, name: p.name }]))
      .map(({ to, name }) => ({ kind: 'page' as const, id: to, title: name, words: `go to open ${WORDS[to] ?? ''}`, run: () => navigate(to) })),
    { kind: 'page', id: '/settings', title: 'Settings', words: 'preferences theme backup export import calendar', run: () => navigate('/settings') },
    { kind: 'command', id: 'task', title: 'New task, all fields', words: 'add create', run: () => openTask() },
    { kind: 'command', id: 'event', title: 'New event, all fields', words: 'add create calendar', run: () => openEvent() },
    focus.running ? { kind: 'command', id: 'focus', title: 'Stop the focus session', words: 'timer', run: () => void focus.stop() } : { kind: 'command', id: 'focus', title: 'Start a focus session', words: 'timer pomodoro', run: () => void focus.start() },
  ], [places, focus])
  useReminders()
  useEffect(() => { const t = setTimeout(() => { Object.values(PAGES).forEach(load => void load().catch(() => {})); document.fonts.forEach(f => void f.load().catch(() => {})) }, 4000); return () => clearTimeout(t) }, [])

  const title = TITLES[route.name] ?? place?.pages.find(([to]) => to === path)?.[1] ?? place?.name ?? 'LifeOS'
  useEffect(() => {
    document.title = `${title} · LifeOS`
    if (first.current) { first.current = false; return } // on navigation only: taking focus on load is refused inside a frame
    if (!main.current?.contains(document.activeElement)) main.current?.focus({ preventScroll: true }) // unless the page put it in a field of its own
    window.scrollTo(0, 0)
  }, [route.name, route.params.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const add = () => { if (matchMedia(WIDE).matches && !document.querySelector('dialog[open]')) dispatchEvent(new Event('lifeos:bar')); else setSheet(true) }
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const slash = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !el.closest('input, textarea, select, dialog, [contenteditable]')
      if (slash || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); add() }
    }
    addEventListener('keydown', onKey)
    addEventListener('lifeos:capture', add) // tray icon and global shortcut in the desktop app
    return () => { removeEventListener('keydown', onKey); removeEventListener('lifeos:capture', add) }
  }, [])

  let view
  switch (route.name) {
    case 'today': view = <Now />; break
    case 'ahead': view = <Ahead />; break
    case 'areas': view = <Areas />; break
    case 'money': view = <Money />; break
    case 'notes': view = <Notes />; break
    case 'note': view = <Notes id={route.params.id} />; break
    case 'tasks': view = <Tasks />; break
    case 'calendar': view = <Calendar />; break
    case 'inbox': view = <InboxView />; break
    case 'projects': view = <Projects />; break
    case 'project': view = <ProjectDetail id={route.params.id} />; break
    case 'academics': view = <Academics />; break
    case 'subject': view = <SubjectDetail id={route.params.id} />; break
    case 'review': view = <Review />; break
    case 'goals': view = <Goals />; break
    case 'insights': view = <Insights />; break
    case 'claude': view = <Claude />; break
    case 'settings': view = <Settings />; break
    default: view = <div className="state"><h1 className="small">Page not found</h1><a href={href('/today')}>Go to Now</a></div>
  }
  const mainNav = places.map(p => <a key={p.path} href={href(p.path)} aria-current={place?.path === p.path ? (path === p.path ? 'page' : 'true') : undefined}>{p.name}</a>)

  return (
    <>
      <a className="skip-link" href="#main" onClick={e => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
      {!online && <div className="offline-banner" role="status"><WifiOff size={16} aria-hidden="true" />You are offline. Changes can’t be saved until the connection returns.</div>}
      {kind === 'memory' && !accounts && <div className="offline-banner sample-banner" role="status">Sample data. Nothing you do here is saved.<button type="button" className="btn btn-sm" onClick={() => { session.set('lifeos.sample', null); location.reload() }}>Leave</button></div>}
      <header className="top">
        <div className="top-row">
          <a className="brand" href={href('/today')} aria-label="LifeOS, go to Now"><span className="brand-mark" aria-hidden="true" />LifeOS</a>
          {wide && <nav aria-label="Main" className="places">{mainNav}</nav>}
          <span className="spacer" />
          <SyncIndicator />
          <a className="icon-btn" href={href('/settings')} aria-label="Settings" aria-current={route.name === 'settings' ? 'page' : undefined}><SettingsIcon size={19} aria-hidden="true" /></a>
          {accounts && <button type="button" className="btn btn-sm btn-ghost sign-out" onClick={signOut}>Sign out</button>}
        </div>
        {route.name !== 'today' && <DayLine />}
        {!!place?.pages.length && <nav aria-label={place.name} className={`local ${place.pages.length > 3 ? 'many' : ''}`} data-at={path === place.path ? 'top' : 'page'}>
          {place.pages.map(([to, name]) => <a key={to} href={href(to)} aria-current={to === path ? 'page' : undefined}>{to === place.path && place.pages.length > 3 && path !== to ? <><span className="local-back" aria-hidden="true">‹ </span><span className="local-full">{name}</span><span className="local-short">{place.name}</span></> : name}{to === '/inbox' && inbox > 0 && <span className="count" aria-label={`, ${inbox} to process`}>{inbox}</span>}</a>)}
        </nav>}
      </header>
      <div className="desk">
        <main id="main" ref={main} tabIndex={-1} className={`main at-${route.name}`}><Boundary key={`${route.name}${route.name === 'note' ? '' : route.params.id ?? ''}`}><Suspense fallback={<Loading />}>{view}</Suspense></Boundary></main>
        <TaskPanel />
      </div>
      <FocusBar />
      {wide ? <Bar entries={entries} onMany={() => setSheet(true)} /> : (
        <nav className="dock" aria-label="Main">{mainNav.slice(0, 2)}<button type="button" className="dock-add" aria-label="Add or find" onClick={() => setSheet(true)}><Plus size={26} aria-hidden="true" /></button>{mainNav.slice(2)}</nav>
      )}
      {sheet && <CaptureSheet entries={entries} onClose={() => setSheet(false)} />}
      <EditorHost />
      <Toaster />
    </>
  )
}
