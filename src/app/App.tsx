import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  CalendarDays, ClipboardCheck, Ellipsis, FolderKanban, GraduationCap, Inbox, ListTodo, LogOut, PanelLeft, Plus, Settings as SettingsIcon, Sun, WifiOff,
} from 'lucide-react'
import { href, useRoute } from './router'
import { setSidebarCollapsed, sidebarCollapsed } from './prefs'
import { useSignOut } from './Auth'
import { useReminders } from './reminders'
import { useOnline, useSyncStatus, useTable } from '../data/store'
import { Toaster } from '../ui/toast'
import { Dialog, Loading } from '../ui/ui'
import { QuickCapture } from '../features/QuickCapture'
import { EditorHost } from '../features/editors'
import Today from '../views/Today'
import Tasks from '../views/Tasks'
// Less-frequent pages load on demand to keep the first load small.
const Calendar = lazy(() => import('../views/Calendar'))
const InboxView = lazy(() => import('../views/Inbox'))
const Projects = lazy(() => import('../views/Projects'))
const ProjectDetail = lazy(() => import('../views/Projects').then(m => ({ default: m.ProjectDetail })))
const Academics = lazy(() => import('../views/Academics'))
const SubjectDetail = lazy(() => import('../views/Academics').then(m => ({ default: m.SubjectDetail })))
const Review = lazy(() => import('../views/Review'))
const Settings = lazy(() => import('../views/Settings'))

const NAV = [
  ['today', 'Today', Sun], ['tasks', 'Tasks', ListTodo], ['calendar', 'Calendar', CalendarDays], ['inbox', 'Inbox', Inbox],
  ['projects', 'Projects', FolderKanban], ['academics', 'Academics', GraduationCap], ['review', 'Weekly review', ClipboardCheck],
] as const

const TITLES: Record<string, string> = { today: 'Today', tasks: 'Tasks', calendar: 'Calendar', inbox: 'Inbox', projects: 'Projects', project: 'Project',
  academics: 'Academics', subject: 'Subject', review: 'Weekly review', settings: 'Settings', notfound: 'Not found' }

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
  const inbox = useTable('inbox_items').data?.filter(i => !i.processed_at).length ?? 0
  useReminders()
  const active = route.name === 'project' ? 'projects' : route.name === 'subject' ? 'academics' : route.name

  useEffect(() => {
    document.title = `${TITLES[route.name] ?? 'LifeOS'} · LifeOS`
    setMore(false)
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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setCapture(true) }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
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
    case 'settings': view = <Settings />; break
    default: view = <div className="state"><h3>Page not found</h3><a href={href('/today')}>Go to Today</a></div>
  }

  return (
    <>
      <a className="skip-link" href="#main" onClick={e => { e.preventDefault(); main.current?.focus() }}>Skip to content</a>
      {!online && <div className="offline-banner" role="status"><WifiOff size={16} aria-hidden="true" />You are offline. Changes can’t be saved until the connection returns.</div>}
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
          <div className="nav-sep" />
          <nav aria-label="Main" style={{ display: 'grid', gap: 2 }}>
            {NAV.map(([key, label, Icon]) => (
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
            <button className="nav-item btn-ghost" style={{ border: 0, background: 'none', cursor: 'pointer', font: 'inherit' }} onClick={signOut} title={collapsed ? 'Sign out' : undefined}>
              <LogOut size={18} aria-hidden="true" /><span className="nav-label">Sign out</span>
            </button>
          </div>
        </aside>

        <div style={{ minWidth: 0 }}>
          <header className="mobile-head">
            <div className="brand"><span className="brand-mark" aria-hidden="true" />{TITLES[route.name] ?? 'LifeOS'}</div>
            <SyncIndicator />
          </header>
          <main id="main" ref={main} tabIndex={-1} className="main"><Suspense fallback={<Loading />}>{view}</Suspense></main>
        </div>
      </div>

      <nav className="tabbar" aria-label="Main (mobile)">
        <a href={href('/today')} aria-current={active === 'today' ? 'page' : undefined}><Sun size={22} aria-hidden="true" />Today</a>
        <a href={href('/tasks')} aria-current={active === 'tasks' ? 'page' : undefined}><ListTodo size={22} aria-hidden="true" />Tasks</a>
        <button className="capture" onClick={() => setCapture(true)} aria-label="Quick capture"><Plus size={22} aria-hidden="true" /></button>
        <a href={href('/calendar')} aria-current={active === 'calendar' ? 'page' : undefined}><CalendarDays size={22} aria-hidden="true" />Calendar</a>
        <button onClick={() => setMore(true)} aria-haspopup="dialog" aria-current={['inbox', 'projects', 'academics', 'review', 'settings'].includes(active) ? 'page' : undefined}>
          <Ellipsis size={22} aria-hidden="true" />More{inbox > 0 && <span className="sr-only">, {inbox} inbox items</span>}
        </button>
      </nav>

      <Dialog open={more} onClose={() => setMore(false)} title="More">
        <nav aria-label="More" style={{ display: 'grid', gap: 4 }}>
          {NAV.slice(3).map(([key, label, Icon]) => (
            <a key={key} className="nav-item" style={{ minHeight: 44 }} href={href(`/${key}`)} onClick={() => setMore(false)}>
              <Icon size={20} aria-hidden="true" />{label}{key === 'inbox' && inbox > 0 && <span className="badge">{inbox}</span>}
            </a>
          ))}
          <a className="nav-item" style={{ minHeight: 44 }} href={href('/settings')} onClick={() => setMore(false)}><SettingsIcon size={20} aria-hidden="true" />Settings</a>
          <button className="nav-item" style={{ minHeight: 44, border: 0, background: 'none', font: 'inherit', cursor: 'pointer' }} onClick={signOut}><LogOut size={20} aria-hidden="true" />Sign out</button>
        </nav>
      </Dialog>

      <QuickCapture open={capture} onClose={() => setCapture(false)} />
      <EditorHost />
      <Toaster />
    </>
  )
}
