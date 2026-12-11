import { useState, type FormEvent } from 'react'
import { Archive, CalendarPlus, FolderPlus, GraduationCap, ListPlus, Trash2 } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, formatDateTime, today, zoned } from '../domain/dates'
import { safeUrl } from '../domain/tasks'
import type { InboxItem, InboxKind } from '../domain/types'
import { navigate } from '../app/router'
import { openEvent, openTask } from '../features/editors'
import { Empty, ErrorState, Loading, PageHead, Segmented } from '../ui/ui'
import { toast } from '../ui/toast'

const KIND_LABEL: Record<InboxKind, string> = { note: 'Note', task: 'Task', idea: 'Idea', url: 'Link', academic: 'Academic', project: 'Project', reminder: 'Reminder' }
const OUTCOME: Record<string, string> = { task: 'Became a task', event: 'Became an event', project: 'Became a project', requirement: 'Became a requirement', archived: 'Archived' }

export default function Inbox() {
  const { data, ready, error, refetch } = useTables('inbox_items')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  const [show, setShow] = useState<'open' | 'processed'>('open')
  const [text, setText] = useState('')
  const [kind, setKind] = useState<InboxKind>('note')

  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading inbox" />

  const list = data.inbox_items.filter(i => (show === 'open' ? !i.processed_at : !!i.processed_at))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  async function add(e: FormEvent) {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    const url = safeUrl(v)
    if (await write.insert('inbox_items', [{ content: v.slice(0, 10000), kind: url ? 'url' : kind, url }])) setText('')
  }
  const done = (i: InboxItem, outcome: InboxItem['outcome']) => write.update('inbox_items', i.id, { processed_at: new Date().toISOString(), outcome })
  const titleOf = (i: InboxItem) => i.content.split('\n')[0].slice(0, 300)
  const notesOf = (i: InboxItem) => { const rest = i.content.slice(titleOf(i).length).trim(); return rest || null }
  const linksOf = (i: InboxItem) => (safeUrl(i.url) ? [{ url: safeUrl(i.url)! }] : [])

  async function toTask(i: InboxItem, requirement = false) {
    const id = crypto.randomUUID()
    const ok = await write.insert('tasks', [{ id, title: titleOf(i), notes: notesOf(i), links: linksOf(i), kind: requirement ? 'requirement' : 'task' }])
    if (!ok) return
    if (requirement) await write.insert('academic_requirements', [{ task_id: id }])
    await done(i, requirement ? 'requirement' : 'task')
    openTask(id)
  }
  async function toEvent(i: InboxItem) {
    const d = addDays(today(tz), 1)
    const id = crypto.randomUUID()
    if (!(await write.insert('events', [{ id, title: titleOf(i), notes: notesOf(i), start_at: zoned(d, '09:00', tz), end_at: zoned(d, '10:00', tz) }]))) return
    await done(i, 'event')
    openEvent(id)
    toast({ message: 'Event created for tomorrow 09:00. Adjust the time.' })
  }
  async function toProject(i: InboxItem) {
    const id = crypto.randomUUID()
    if (!(await write.insert('projects', [{ id, name: titleOf(i).slice(0, 120), description: notesOf(i), links: linksOf(i), status: 'planned' }]))) return
    await done(i, 'project')
    navigate(`/projects/${id}`)
  }
  async function archive(i: InboxItem) {
    if (await done(i, 'archived')) toast({ message: 'Archived', action: { label: 'Undo', run: () => void write.update('inbox_items', i.id, { processed_at: null, outcome: null }, { force: true }) } })
  }
  async function remove(i: InboxItem) {
    const { user_id: _u, created_at: _c, updated_at: _m, ...snap } = i
    if (await write.remove('inbox_items', [i.id])) toast({ message: 'Deleted', action: { label: 'Undo', run: () => void write.insert('inbox_items', [snap]) } })
  }

  return (
    <>
      <PageHead title="Inbox" sub="Capture first, decide later. Turn each item into a task, event, project or requirement — or archive it." />
      <form className="card" onSubmit={add} style={{ marginBottom: 16, display: 'grid', gap: 10 }}>
        <div className="quick-add capture-row" style={{ margin: 0 }}>
          <input className="input" value={text} onChange={e => setText(e.target.value)} placeholder="Note, idea, link, reminder…" aria-label="Capture to inbox" />
          <select className="select" style={{ width: 'auto' }} aria-label="Kind" value={kind} onChange={e => setKind(e.target.value as InboxKind)}>
            {Object.entries(KIND_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <button className="btn btn-primary" disabled={!text.trim()}>Capture</button>
        </div>
      </form>
      <div className="toolbar"><Segmented label="Show" value={show} onChange={setShow} options={[['open', `To process (${data.inbox_items.filter(i => !i.processed_at).length})`], ['processed', 'Processed']]} /></div>
      <section className="card">
        {list.length === 0 ? <Empty title={show === 'open' ? 'Inbox zero' : 'Nothing processed yet'}>{show === 'open' ? 'Everything captured has been dealt with.' : undefined}</Empty> : (
          <ul className="list">
            {list.map(i => {
              const url = safeUrl(i.url)
              return (
                <li key={i.id} className="task inbox-item" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                  <div style={{ display: 'grid', gap: 4, minWidth: 0 }}>
                    <span className="task-title" style={{ whiteSpace: 'pre-wrap' }}>{i.content}</span>
                    <span className="task-meta">
                      <span className="badge">{KIND_LABEL[i.kind]}</span>
                      <span>{formatDateTime(i.created_at, tz)}</span>
                      {url && <a href={url} target="_blank" rel="noopener noreferrer">{new URL(url).hostname}</a>}
                      {i.outcome && <span>{OUTCOME[i.outcome]}</span>}
                    </span>
                  </div>
                  <div className="task-side" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {!i.processed_at ? <>
                      <button className="icon-btn sm" title="Make task" aria-label={`Make a task from ${titleOf(i)}`} onClick={() => toTask(i)}><ListPlus size={16} /></button>
                      <button className="icon-btn sm" title="Make academic requirement" aria-label={`Make an academic requirement from ${titleOf(i)}`} onClick={() => toTask(i, true)}><GraduationCap size={16} /></button>
                      <button className="icon-btn sm" title="Make event" aria-label={`Make an event from ${titleOf(i)}`} onClick={() => toEvent(i)}><CalendarPlus size={16} /></button>
                      <button className="icon-btn sm" title="Make project" aria-label={`Make a project from ${titleOf(i)}`} onClick={() => toProject(i)}><FolderPlus size={16} /></button>
                      <button className="icon-btn sm" title="Archive" aria-label={`Archive ${titleOf(i)}`} onClick={() => archive(i)}><Archive size={16} /></button>
                    </> : <button className="btn btn-sm" onClick={() => write.update('inbox_items', i.id, { processed_at: null, outcome: null })}>Move back</button>}
                    <button className="icon-btn sm" title="Delete" aria-label={`Delete ${titleOf(i)}`} onClick={() => remove(i)}><Trash2 size={16} /></button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </>
  )
}
