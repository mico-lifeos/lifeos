import { useState, type FormEvent } from 'react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, dayIn, formatDateTime, localDate, today, zoned } from '../domain/dates'
import { formatMoney, parseMoney } from '../domain/money'
import { safeUrl } from '../domain/tasks'
import type { InboxItem, InboxKind } from '../domain/types'
import { navigate } from '../app/router'
import { openEvent, openTask } from '../features/editors'
import { Empty, ErrorState, Loading, PageHead, Segmented } from '../ui/ui'
import { toast } from '../ui/toast'

const KIND_LABEL: Record<InboxKind, string> = { note: 'Note', task: 'Task', idea: 'Idea', url: 'Link', academic: 'Academic', project: 'Project', reminder: 'Reminder' }
const OUTCOME: Record<string, string> = { task: 'Became a task', event: 'Became an event', project: 'Became a project', requirement: 'Became a requirement', note: 'Became a note', money: 'Entered in Money', archived: 'Archived' }

export default function Inbox() {
  const { data, ready, error, refetch } = useTables('inbox_items', 'money_entries', 'money_budgets')
  const { timezone: tz, currency } = useSettings()
  const write = useWrite()
  const [show, setShow] = useState<'open' | 'processed'>('open')
  const [text, setText] = useState('')

  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading inbox" />

  const list = data.inbox_items.filter(i => (show === 'open' ? !i.processed_at : !!i.processed_at))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  async function add(e: FormEvent) {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    const url = safeUrl(v)
    if (await write.insert('inbox_items', [{ content: v.slice(0, 10000), kind: url ? 'url' : 'note', url }])) setText(t => (t.trim() === v ? '' : t))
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
  async function toNote(i: InboxItem) {
    const id = crypto.randomUUID()
    if (!(await write.insert('notes', [{ id, title: titleOf(i).slice(0, 200), body: i.content.length > 200 || notesOf(i) ? i.content.slice(0, 20000) : null }]))) return
    await done(i, 'note')
    navigate(`/notes/${id}`)
  }
  const moneyIn = (i: InboxItem) => [i.content, `spent ${i.content}`].map(t => parseMoney(t, data.money_entries, data.money_budgets, currency)).find(Boolean)
  async function toMoney(i: InboxItem) {
    const m = moneyIn(i)!, id = crypto.randomUUID()
    if (!(await write.insert('money_entries', [{ id, entry_date: localDate(i.created_at, tz), ...m }]))) return
    await done(i, 'money')
    toast({ message: `${formatMoney(m.amount, currency)} ${m.kind === 'income' ? 'received' : `spent on ${m.category}`}, ${dayIn(localDate(i.created_at, tz), today(tz))}`, action: { label: 'Undo', run: () => { void write.remove('money_entries', [id]); void write.update('inbox_items', i.id, { processed_at: null, outcome: null }, { force: true }) } } })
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
      <PageHead title="Inbox" sub="Written down now, sorted later. Say what each one is, or archive it." />
      <form className="quick-add inbox-add" onSubmit={add}>
        <input className="input" value={text} onChange={e => setText(e.target.value)} placeholder="Write it down" aria-label="Add to inbox" />
        <button className="btn btn-primary" disabled={!text.trim()}>Add</button>
      </form>
      <div className="toolbar"><Segmented label="Show" value={show} onChange={setShow} options={[['open', `To sort (${data.inbox_items.filter(i => !i.processed_at).length})`], ['processed', 'Sorted']]} /></div>
      <section className="card">
        {list.length === 0 ? <Empty title={show === 'open' ? 'Nothing to sort' : 'Nothing sorted yet'}>{show === 'open' ? 'Everything you wrote down is sorted.' : undefined}</Empty> : (
          <ul className="list">
            {list.map(i => {
              const url = safeUrl(i.url)
              return (
                <li key={i.id} className="task plain inbox-item">
                  <div>
                    <p className="task-title">{i.content}</p>
                    <span className="task-meta">
                      <span>{KIND_LABEL[i.kind]}</span><span>{formatDateTime(i.created_at, tz)}</span>
                      {url && <a href={url} target="_blank" rel="noopener noreferrer">{new URL(url).hostname}</a>}
                      {i.outcome && <span>{OUTCOME[i.outcome]}</span>}
                    </span>
                  </div>
                  <div className="task-side">
                    {!i.processed_at ? <div className="segmented" role="group" aria-label={`What is “${titleOf(i)}”?`}>
                      {([['Task', () => toTask(i)], ['Requirement', () => toTask(i, true)], ['Event', () => toEvent(i)], ['Project', () => toProject(i)], ['Note', () => toNote(i)], ...(moneyIn(i) ? [['Money', () => toMoney(i)]] : []), ['Archive', () => archive(i)], ['Delete', () => remove(i)]] as [string, () => unknown][]).map(([name, run]) => <button key={name} type="button" onClick={() => void run()}>{name}</button>)}
                    </div> : <button type="button" className="btn btn-sm" onClick={() => write.update('inbox_items', i.id, { processed_at: null, outcome: null })}>Move back</button>}
                    {i.processed_at && <button type="button" className="btn btn-sm btn-ghost" aria-label={`Delete ${titleOf(i)}`} onClick={() => remove(i)}>Delete</button>}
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
