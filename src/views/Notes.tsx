// Notes: plain text that stays findable, on its own or with a subject or project. Saves while you type.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pin, PinOff, Plus, Trash2 } from 'lucide-react'
import { href, navigate } from '../app/router'
import { useSettings, useTables, useWrite } from '../data/store'
import { localDate, relativeDay, today } from '../domain/dates'
import { matchScore } from '../domain/search'
import type { Note } from '../domain/types'
import { swatch } from '../features/TaskRow'
import { Empty, ErrorState, Field, Loading } from '../ui/ui'
import { toast } from '../ui/toast'

export default function Notes({ id }: { id?: string }) {
  const { data, ready, error, refetch } = useTables('notes', 'subjects', 'projects')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  const [q, setQ] = useState('')
  const place = (n: Note) => { const s = data.subjects.find(x => x.id === n.subject_id), p = data.projects.find(x => x.id === n.project_id); return { s, name: s ? s.code ?? s.name : p?.name } }
  const list = useMemo(() => data.notes.filter(n => !q.trim() || matchScore(q, n.title, `${n.body ?? ''} ${place(n).name ?? ''}`)).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at)), [data, q]) // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading notes" />
  const d0 = today(tz), note = id ? data.notes.find(n => n.id === id) : undefined

  async function add() {
    const fresh = crypto.randomUUID()
    if (await write.insert('notes', [{ id: fresh, title: 'New note' }])) navigate(`/notes/${fresh}`)
  }
  return (
    <div className={`notes ${id ? 'open' : ''}`}>
      <section className="notes-list" aria-label="All notes">
        <div className="page-head">{id ? <h2>Notes</h2> : <h1>Notes</h1>}<div className="page-actions"><button type="button" className="btn btn-primary" onClick={() => void add()}><Plus size={16} aria-hidden="true" />Note</button></div></div>
        {data.notes.length > 4 && <input className="input" type="search" aria-label="Search notes" placeholder="Search notes" value={q} onChange={e => setQ(e.target.value)} />}
        {list.length ? <ul>{list.map(n => { const p = place(n); return <li key={n.id}><a href={href(`/notes/${n.id}`)} aria-current={n.id === id ? 'true' : undefined}><b>{n.pinned && <Pin size={13} aria-label="Pinned" />}{n.title}</b>
          <small className="muted">{p.s && swatch(p.s.color)}{[p.name, relativeDay(localDate(n.updated_at, tz), d0)].filter(Boolean).join(', ')}</small>{n.body && <span className="small muted clip">{n.body.slice(0, 140)}</span>}</a></li> })}</ul>
          : <Empty title={q ? 'No note matches' : 'No notes yet'}>{q ? undefined : 'Keep a formula, a decision or how something is done. In the add bar, start with “note:”.'}</Empty>}
      </section>
      {note ? <Editor key={note.id} note={note} subjects={data.subjects} projects={data.projects} /> : id ? <Empty title="Note not found" action={<a href={href('/notes')}>All notes</a>} /> : null}
    </div>
  )
}

function Editor({ note, subjects, projects }: { note: Note; subjects: { id: string; code: string | null; name: string; archived: boolean }[]; projects: { id: string; name: string; status: string }[] }) {
  const write = useWrite()
  const [title, setTitle] = useState(note.title), [body, setBody] = useState(note.body ?? '')
  const live = useRef({ title, body, saved: { title: note.title, body: note.body ?? '' } })
  live.current.title = title; live.current.body = body
  const gone = useRef(false)
  async function flush() {
    const x = live.current, next = { title: x.title.trim() || 'New note', body: x.body }
    if (gone.current || (next.title === x.saved.title && next.body === x.saved.body)) return
    const before = x.saved
    x.saved = next
    if (!await write.update('notes', note.id, { title: next.title, body: next.body || null })) x.saved = before // still unsaved: the next pause tries again
  }
  useEffect(() => { const t = setTimeout(() => void flush(), 900); return () => clearTimeout(t) }, [title, body]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const now = () => void flush(); addEventListener('pagehide', now); return () => { removeEventListener('pagehide', now); now() } }, []) // eslint-disable-line react-hooks/exhaustive-deps
  async function remove() {
    const { user_id: _u, created_at: _c, updated_at: _m, ...snap } = { ...note, title: title.trim() || 'New note', body: body || null }
    gone.current = true
    if (await write.remove('notes', [note.id])) { navigate('/notes'); toast({ message: `Deleted “${snap.title}”`, action: { label: 'Undo', run: () => void write.insert('notes', [snap]) } }) }
    else gone.current = false
  }
  return (
    <section className="note-page" aria-label={title || 'Note'}>
      <h1 className="sr-only">{title || 'Note'}</h1>
      <a className="note-back" href={href('/notes')}>All notes</a>
      <textarea className="tp-name" aria-label="Title" rows={1} maxLength={200} value={title} onChange={e => setTitle(e.target.value.replace(/\n/g, ' '))} onFocus={e => title === 'New note' && e.target.select()} />
      <textarea className="note-body" aria-label="Text" maxLength={20000} value={body} onChange={e => setBody(e.target.value)} placeholder="Write here" />
      <div className="note-foot">
        <Field label="Subject"><select className="select" value={note.subject_id ?? ''} onChange={e => void write.update('notes', note.id, { subject_id: e.target.value || null })}><option value="">None</option>{subjects.filter(s => !s.archived || s.id === note.subject_id).map(s => <option key={s.id} value={s.id}>{s.code ?? s.name}</option>)}</select></Field>
        <Field label="Project"><select className="select" value={note.project_id ?? ''} onChange={e => void write.update('notes', note.id, { project_id: e.target.value || null })}><option value="">None</option>{projects.filter(p => p.status !== 'archived' || p.id === note.project_id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <button type="button" className="btn" aria-pressed={note.pinned} onClick={() => void write.update('notes', note.id, { pinned: !note.pinned })}>{note.pinned ? <PinOff size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}{note.pinned ? 'Unpin' : 'Pin'}</button>
        <button type="button" className="btn btn-danger" onClick={() => void remove()}><Trash2 size={15} aria-hidden="true" />Delete</button>
      </div>
    </section>
  )
}
