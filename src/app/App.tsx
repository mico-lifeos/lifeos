import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarDays, ChartNoAxesColumn, ClipboardCheck, Ellipsis, FolderKanban, GraduationCap, Inbox, ListTodo, LogOut, PanelLeft, Plus, Search as SearchIcon, Settings as SettingsIcon, Sparkles, Sun, Target, WifiOff,
} from 'lucide-react'
import { href, navigate, useRoute } from './router'
import { setSidebarCollapsed, sidebarCollapsed } from './prefs'
import { useSignOut } from './Auth'
import { useReminders } from './reminders'
import { useBackend, useOnline, useSyncStatus, useTable } from '../data/store'
import { session, usePlatform } from '../platform'
import { Toaster } from '../ui/toast'
import { Boundary, Dialog, Loading } from '../ui/ui'
import { QuickCapture } from '../features/QuickCapture'
import { EditorHost, openEvent, openTask } from '../features/editors'
import { FocusBar, useFocus } from '../features/Focus'
import { SearchPalette, type PaletteEntry } from '../features/Search'
import Today from '../views/Today'
import Tasks from '../views/Tasks'
// Less-frequent pages load on demand to keep the first load small, and are fetched once the first page is idle: they then open at once,
// also offline (the service worker keeps them) and after a release has replaced the files on the server.
const PAGES = {
  calendar: () => import('../views/Calendar'), inbox: () => import('../views/Inbox'), projects: () => import('../views/Projects'), academics: () => import('../views/Academics'),
  review: () => import('../views/Review'), settings: () => import('../views/Settings'), goals: () => import('../views/Goals'), insights: () => import('../views/Insights'), claude: () => import('../views/Claude'),
}
const Calendar = lazy(PAGES.calendar), InboxView = lazy(PAGES.inbox), Review = lazy(PAGES.review), Settings = lazy(PAGES.settings), Goals = lazy(PAGES.goals), Insights = lazy(PAGES.insights), Claude = lazy(PAGES.claude)
const Projects = lazy(PAGES.projects), ProjectDetail = lazy(() => PAGES.projects().then(m => ({ default: m.ProjectDetail })))
const Academics = lazy(PAGES.academics), SubjectDetail = lazy(() => PAGES.academics().then(m => ({ default: m.SubjectDetail })))

const NAV = [
  ['today', 'Today', Sun], ['tasks', 'Tasks', ListTodo], ['calendar', 'Calendar', CalendarDays], ['inbox', 'Inbox', Inbox],
  ['academics', 'Academics', GraduationCap], ['projects', 'Projects', FolderKanban], ['goals', 'Goals and habits', Target],
  ['review', 'Weekly review', ClipboardCheck], ['insights', 'Insights', ChartNoAxesColumn], ['claude', 'Ask Claude', Sparkles],
] as const

const TITLES: Record<string, string> = { today: 'Today', tasks: 'Tasks', calendar: 'Calendar', inbox: 'Inbox', projects: 'Projects', project: 'Project',
  academics: 'Academics', subject: 'Subject', review: 'Weekly review', goals: 'Goals and habits', insights: 'Insights', claude: 'Ask Claude', settings: 'Settings', notfound: 'Not found' }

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
  const [collapsed, setCollapsed] = useState(sidebarCollapsed)
  const [capture, setCapture] = useState(false)
  const [more, setMore] = useState(false)
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)
  const [searching, setSearching] = useState(false)
  const { accounts, kind } = useBackend()
  const { ask } = usePlatform()
  const focus = useFocus()
  const inbox = useTable('inbox_items').data?.filter(i => !i.processed_at).length ?? 0
  const nav = useMemo(() => NAV.filter(([k]) => k !== 'claude' || ask), [ask])
  const entries = useMemo<PaletteEntry[]>(() => [
    { kind: 'command', id: 'task', title: 'New task', words: 'add create', run: () => openTask() },
    { kind: 'command', id: 'event', title: 'New event', words: 'add create calendar', run: () => openEvent() },
    { kind: 'command', id: 'capture', title: 'Quick capture', words: 'add inbox note', run: () => setCapture(true) },
    focus.running ? { kind: 'command', id: 'focus', title: 'Stop the focus session', words: 'timer', run: () => void focus.stop() } : { kind: 'command', id: 'focus', title: 'Start a focus session', words: 'timer pomodoro', run: () => void focus.start() },
    ...nav.map(([k, title]) => ({ kind: 'page' as const, id: k, title, words: 'go to open', run: () => navigate(`/${k}`) })),
    { kind: 'page', id: 'settings', title: 'Settings', words: 'preferences theme backup export import calendar', run: () => navigate('/settings') },
  ], [nav, focus])
  useReminders()
  useEffect(() => { const t = setTimeout(() => Object.values(PAGES).forEach(load => void load().catch(() => {})), 4000); return () => clearTimeout(t) }, [])
  const active = route.name === 'project' ? 'projects' : route.name === 'subject' ? 'academics' : route.name

  useEffect(() => {
    document.title = `${TITLES[route.name] ?? 'LifeOS'} · LifeOS`
    setMore(false)
    if (first.current) { first.current = false; return } // on navigation only: taking focus on load is refused inside a frame
    main.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [route.name, route.params.id])

  useEffect(() => {
    const onSidebar = () => setCollapsed(sidebarCollapsed())
    addEventListener('lifeos:sidebar', onSidebar)
    return () => removeEventListener('lifeos:sidebar', onSidebar)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (e.shiftKey) setSearching(true); else setCapture(true) }
      const el = e.target as HTMLElement
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !el.closest('input, textarea, select, dialog, [contenteditable]')) { e.preventDefault(); setSearching(true) }
    }
    const onCapture = () => setCapture(true) // tray icon and global shortcut in the desktop app
    addEventListener('keydown', onKey)
    addEventListener('lifeos:capture', onCapture)
    return () => { removeEventListener('keydown', onKey); removeEventListener('lifeos:capture', onCapture) }
  }, [])

  let view
  switch (route.name) {
    case 'today': view = <Today />; break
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
    default: view = <div className="state"><h3>Page not found</h3><a href={href('/today')}>Go to Today</a></div>
  }

  return (
    <>
      <a className="skip-link" href="#main" onClick={e => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
      {!online && <div className="offline-banner" role="status"><WifiOff size={16} aria-hidden="true" />You are offline. Changes can’t be saved until the connection returns.</div>}
      {kind === 'memory' && !accounts && <div className="offline-banner sample-banner" role="status">Sample data. Nothing you do here is saved.<button type="button" className="btn btn-sm" onClick={() => { session.set('lifeos.sample', null); location.reload() }}>Leave</button></div>}
      <div className={`shell ${collapsed ? 'collapsed' : ''}`}>
        <aside className="sidebar" aria-label="Sidebar">
          <div className="sidebar-head">
            <div className="brand"><span className="brand-mark" aria-hidden="true" /><span className="brand-text">LifeOS</span></div>
            <button className="icon-btn sm" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-pressed={collapsed}
              onClick={() => { setCollapsed(!collapsed); setSidebarCollapsed(!collapsed); dispatchEvent(new Event('lifeos:sidebar')) }}><PanelLeft size={18} /></button>
          </div>
          <button className="btn btn-primary" onClick={() => setCapture(true)} title="Quick capture (Ctrl/⌘ K)" aria-keyshortcuts="Control+K Meta+K">
            <Plus size={16} aria-hidden="true" /><span className="capture-label">New</span>
          </button>
          <button type="button" className="nav-item nav-button" onClick={() => setSearching(true)} title="Search (/)" aria-keyshortcuts="/ Control+Shift+K">
            <SearchIcon size={18} aria-hidden="true" /><span className="nav-label">Search</span><kbd className="nav-label" aria-hidden="true">/</kbd>
          </button>
          <div className="nav-sep" />
          <nav aria-label="Main" style={{ display: 'grid', gap: 2 }}>
            {nav.map(([key, label, Icon]) => (
              <a key={key} className="nav-item" href={href(`/${key}`)} aria-current={active === key ? 'page' : undefined} title={collapsed ? label : undefined}>
                <Icon size={18} aria-hidden="true" /><span className="nav-label">{label}</span>
                {key === 'inbox' && inbox > 0 && <span className="badge" aria-label={`${inbox} unprocessed`}>{inbox}</span>}
              </a>
            ))}
          </nav>
          <div className="sidebar-foot">
            <SyncIndicator />
            <a className="nav-item" href={href('/settings')} aria-current={active === 'settings' ? 'page' : undefined} title={collapsed ? 'Settings' : undefined}>
              <SettingsIcon size={18} aria-hidden="true" /><span className="nav-label">Settings</span>
            </a>
            {accounts && <button className="nav-item nav-button" onClick={signOut} title={collapsed ? 'Sign out' : undefined}>
              <LogOut size={18} aria-hidden="true" /><span className="nav-label">Sign out</span>
            </button>}
          </div>
        </aside>

        <div style={{ minWidth: 0 }}>
          <header className="mobile-head">
            <div className="brand"><span className="brand-mark" aria-hidden="true" />{TITLES[route.name] ?? 'LifeOS'}</div>
            <SyncIndicator />
            <button type="button" className="icon-btn" aria-label="Search" onClick={() => setSearching(true)}><SearchIcon size={20} /></button>
          </header>
          <main id="main" ref={main} tabIndex={-1} className="main"><Boundary key={`${route.name}${route.params.id ?? ''}`}><Suspense fallback={<Loading />}>{view}</Suspense></Boundary></main>
        </div>
      </div>

      <nav className="tabbar" aria-label="Main (mobile)">
        <a href={href('/today')} aria-current={active === 'today' ? 'page' : undefined}><Sun size={22} aria-hidden="true" />Today</a>
        <a href={href('/tasks')} aria-current={active === 'tasks' ? 'page' : undefined}><ListTodo size={22} aria-hidden="true" />Tasks</a>
        <button className="capture" onClick={() => setCapture(true)} aria-label="Quick capture"><Plus size={22} aria-hidden="true" /></button>
        <a href={href('/calendar')} aria-current={active === 'calendar' ? 'page' : undefined}><CalendarDays size={22} aria-hidden="true" />Calendar</a>
        <button onClick={() => setMore(true)} aria-haspopup="dialog" aria-current={!['today', 'tasks', 'calendar'].includes(active) ? 'page' : undefined}>
          <Ellipsis size={22} aria-hidden="true" />More{inbox > 0 && <span className="sr-only">, {inbox} inbox items</span>}
        </button>
      </nav>

      <Dialog open={more} onClose={() => setMore(false)} title="More">
        <nav aria-label="More" style={{ display: 'grid', gap: 4 }}>
          {nav.slice(3).map(([key, label, Icon]) => (
            <a key={key} className="nav-item" style={{ minHeight: 44 }} href={href(`/${key}`)} onClick={() => setMore(false)}>
              <Icon size={20} aria-hidden="true" />{label}{key === 'inbox' && inbox > 0 && <span className="badge">{inbox}</span>}
            </a>
          ))}
          <a className="nav-item" style={{ minHeight: 44 }} href={href('/settings')} onClick={() => setMore(false)}><SettingsIcon size={20} aria-hidden="true" />Settings</a>
          {accounts && <button className="nav-item nav-button" style={{ minHeight: 44 }} onClick={signOut}><LogOut size={20} aria-hidden="true" />Sign out</button>}
        </nav>
      </Dialog>

      <FocusBar />
      <QuickCapture open={capture} onClose={() => setCapture(false)} />
      <SearchPalette open={searching} onClose={() => setSearching(false)} entries={entries} />
      <EditorHost />
      <Toaster />
    </>
  )
}
