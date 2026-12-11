// Global fast capture (Ctrl/⌘+K, sidebar "New", mobile +). Enter saves; nothing typed is lost on failure.
import { useEffect, useState, type FormEvent } from 'react'
import { useSettings, useWrite } from '../data/store'
import { today } from '../domain/dates'
import { safeUrl } from '../domain/tasks'
import type { InboxKind, Priority } from '../domain/types'
import { Dialog, Field, Segmented } from '../ui/ui'
import { toast } from '../ui/toast'
import { openEvent, openTask } from './editors'

type Kind = 'inbox' | 'task' | 'event' | 'requirement'
const DRAFT = 'lifeos.draft' // sessionStorage: unsent capture text only, cleared on save and sign-out

export function QuickCapture({ open, onClose }: { open: boolean; onClose: () => void }) {
  const write = useWrite()
  const { timezone, default_priority } = useSettings()
  const [kind, setKind] = useState<Kind>('inbox')
  const [text, setText] = useState('')
  const [due, setDue] = useState('')
  const [priority, setPriority] = useState<Priority>(default_priority)
  const [inboxKind, setInboxKind] = useState<InboxKind>('note')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { if (open) { setText(sessionStorage.getItem(DRAFT) ?? ''); setError('') } }, [open])
  useEffect(() => { if (open) { if (text) sessionStorage.setItem(DRAFT, text); else sessionStorage.removeItem(DRAFT) } }, [text, open])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const value = text.trim()
    if (!value) return setError('Type something to capture.')
    if (kind === 'event') { close(); return openEvent(undefined, { title: value, start_date: null, start_at: null }) }
    if (kind === 'requirement') { close(); return openTask(undefined, { title: value, kind: 'requirement', due_date: due || null }) }
    setBusy(true); setError('')
    const ok = kind === 'task'
      ? await write.insert('tasks', [{ title: value.slice(0, 300), due_date: due || null, priority, status: 'todo' }])
      : await write.insert('inbox_items', [{ content: value.slice(0, 10000), kind: safeUrl(value) ? 'url' : inboxKind, url: safeUrl(value) }])
    setBusy(false)
    if (!ok) return setError('Not saved. Your text is kept; try again.')
    toast({ message: kind === 'task' ? 'Task added' : 'Captured to Inbox' })
    sessionStorage.removeItem(DRAFT)
    setText(''); setDue('')
    onClose()
  }
  const close = () => { sessionStorage.removeItem(DRAFT); setText(''); setDue(''); onClose() }

  return (
    <Dialog open={open} onClose={onClose} title="Quick capture" footer={<>
      <span className="small muted left">Enter to save</span>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="submit" form="capture" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : kind === 'event' || kind === 'requirement' ? 'Continue' : 'Save'}</button>
    </>}>
      <form id="capture" onSubmit={submit} style={{ display: 'grid', gap: 16 }}>
        <Segmented label="Capture as" value={kind} onChange={setKind}
          options={[['inbox', 'Inbox'], ['task', 'Task'], ['requirement', 'Requirement'], ['event', 'Event']]} />
        {error && <p className="form-error" role="alert">{error}</p>}
        <Field label={kind === 'inbox' ? 'Note, idea or link' : 'Title'}>
          <input className="input" autoFocus value={text} onChange={e => setText(e.target.value)} placeholder={kind === 'inbox' ? 'Anything on your mind…' : ''} />
        </Field>
        {kind === 'inbox' && (
          <Field label="Kind">
            <select className="select" value={inboxKind} onChange={e => setInboxKind(e.target.value as InboxKind)}>
              {[['note', 'Note'], ['task', 'Task'], ['idea', 'Idea'], ['url', 'Link'], ['academic', 'Academic'], ['project', 'Project'], ['reminder', 'Reminder']]
                .map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        )}
        {(kind === 'task' || kind === 'requirement') && (
          <div className="form-grid">
            <Field label="Due date (optional)"><input className="input" type="date" value={due} onChange={e => setDue(e.target.value)} /></Field>
            {kind === 'task' && <Field label="Priority">
              <select className="select" value={priority} onChange={e => setPriority(Number(e.target.value) as Priority)}>
                <option value={4}>Urgent</option><option value={3}>High</option><option value={2}>Medium</option><option value={1}>Low</option><option value={0}>No priority</option>
              </select>
            </Field>}
          </div>
        )}
        {kind === 'task' && <div className="row"><button type="button" className="btn btn-sm btn-ghost" onClick={() => setDue(today(timezone))}>Due today</button></div>}
      </form>
    </Dialog>
  )
}
