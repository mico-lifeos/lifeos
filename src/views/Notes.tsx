// Notes: plain text that stays findable, on its own or with a subject or project. Saves while you type.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Pin, PinOff, Plus, Trash2 } from 'lucide-react'
import { href, navigate } from '../app/router'
import { useSettings, useTables, useWrite } from '../data/store'
import { dayIn, localDate, today } from '../domain/dates'
import { matchScore } from '../domain/search'
import type { Note } from '../domain/types'
import { DraftNote } from '../features/DraftNote'
import { swatch } from '../features/TaskRow'
import { keepText, keptText, useDraft } from '../features/useDraft'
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
    if (await write.insert('notes', [{ id: fresh, title: NEW }])) navigate(`/notes/${fresh}`)
  }
  return (
    <div className={`notes ${id ? 'open' : ''}`}>
      <section className="notes-list" aria-label="All notes">
        <div className="page-head">{id ? <h2>Notes</h2> : <h1>Notes</h1>}<div className="page-actions"><button type="button" className="btn btn-primary" onClick={() => void add()}><Plus size={16} aria-hidden="true" />Note</button></div></div>
        {data.notes.length > 4 && <input className="input" type="search" aria-label="Search notes" placeholder="Search notes" value={q} onChange={e => setQ(e.target.value)} />}
        {list.length ? <ul>{list.map(n => { const p = place(n); return <li key={n.id}><a href={href(`/notes/${n.id}`)} aria-current={n.id === id ? 'true' : undefined}><b>{n.pinned && <Pin size={13} aria-label="Pinned" />}{n.title}</b>
          <small className="muted">{p.s && swatch(p.s.color)}{[p.name, dayIn(localDate(n.updated_at, tz), d0)].filter(Boolean).join(', ')}</small>{n.body && <span className="small muted clip">{n.body.slice(0, 140)}</span>}</a></li> })}</ul>
          : <Empty title={q ? 'No note matches' : 'No notes yet'}>{q ? undefined : 'Keep a formula, a decision or how something is done. In the add bar, start with “note:”.'}</Empty>}
      </section>
      {note ? <Editor key={note.id} note={note} subjects={data.subjects} projects={data.projects} /> : id ? <Missing id={id} /> : null}
    </div>
  )
}

const NEW = 'New note'
/** A note that is gone, perhaps deleted on another device while text was being typed here. */
function Missing({ id }: { id: string }) {
  const write = useWrite()
  const [left, setLeft] = useState({ title: keptText(`note:${id}:title`)?.v, body: keptText(`note:${id}:body`)?.v })
  const drop = () => { keepText(`note:${id}:title`, null); keepText(`note:${id}:body`, null); setLeft({ title: undefined, body: undefined }) }
  if (left.title === undefined && left.body === undefined) return <Empty title="Note not found" action={<a href={href('/notes')}>All notes</a>} />
  const fresh = crypto.randomUUID()
  return <Empty title="This note was deleted on another device" action={<span className="row"><button type="button" className="btn btn-primary" onClick={async () => { if (await write.insert('notes', [{ id: fresh, title: left.title?.trim() || 'Recovered note', body: left.body || null }])) { drop(); navigate(`/notes/${fresh}`) } }}>Keep my text as a new note</button>
    <button type="button" className="btn btn-ghost" onClick={() => { drop(); navigate('/notes') }}>Discard it</button></span>}>What you typed here was not saved yet.</Empty>
}
function Editor({ note, subjects, projects }: { note: Note; subjects: { id: string; code: string | null; name: string; archived: boolean }[]; projects: { id: string; name: string; status: string }[] }) {
  const write = useWrite()
  const t = useDraft({ id: `note:${note.id}:title`, value: note.title, clean: v => v.trim() || NEW, wait: 900, save: title => write.update('notes', note.id, { title }, { quiet: true }) })
  const b = useDraft({ id: `note:${note.id}:body`, value: note.body ?? '', clean: v => v, wait: 900, save: body => write.update('notes', note.id, { body: body || null }, { quiet: true }) })
  const title = t.v, body = b.v
  const name = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (note.title === NEW && !note.body) name.current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  async function remove() {
    await Promise.all([t.commit(), b.commit()])
    if (t.dirty() || b.dirty()) return // not saved: the notice above says why, and nothing is deleted
    const { user_id: _u, created_at: _c, updated_at: _m, ...snap } = { ...note, title: title.trim() || NEW, body: body || null }
    if (await write.remove('notes', [note.id])) { keepText(`note:${note.id}:title`, null); keepText(`note:${note.id}:body`, null); navigate('/notes'); toast({ message: `Deleted “${snap.title}”`, action: { label: 'Undo', run: () => void write.insert('notes', [snap]) } }) }
  }
  return (
    <section className="note-page" aria-label={title || 'Note'}>
      <h1 className="sr-only">{title || 'Note'}</h1>
      <a className="note-back" href={href('/notes')}>All notes</a>
      <textarea className="tp-name" aria-label="Title" rows={1} maxLength={200} ref={name} value={title} onChange={e => t.set(e.target.value.replace(/\n/g, ' '))} onFocus={e => title === NEW && e.target.select()} />
      <DraftNote d={t} />
      <textarea className="note-body" aria-label="Text" maxLength={20000} value={body} onChange={e => b.set(e.target.value)} placeholder="Write here" />
      <DraftNote d={b} />
      <div className="note-foot">
        <Field label="Subject"><select className="select" value={note.subject_id ?? ''} onChange={e => void write.update('notes', note.id, { subject_id: e.target.value || null })}><option value="">None</option>{subjects.filter(s => !s.archived || s.id === note.subject_id).map(s => <option key={s.id} value={s.id}>{s.code ?? s.name}</option>)}</select></Field>
        <Field label="Project"><select className="select" value={note.project_id ?? ''} onChange={e => void write.update('notes', note.id, { project_id: e.target.value || null })}><option value="">None</option>{projects.filter(p => p.status !== 'archived' || p.id === note.project_id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <button type="button" className="btn" aria-pressed={note.pinned} onClick={() => void write.update('notes', note.id, { pinned: !note.pinned })}>{note.pinned ? <PinOff size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}{note.pinned ? 'Unpin' : 'Pin'}</button>
        <button type="button" className="btn btn-danger" onClick={() => void remove()}><Trash2 size={15} aria-hidden="true" />Delete</button>
      </div>
    </section>
  )
}
