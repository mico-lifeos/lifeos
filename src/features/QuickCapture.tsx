// Global fast capture (Ctrl/⌘+K, sidebar "New", mobile +). One line of plain text; what was understood is shown before saving.
// Enter saves, Shift+Enter starts another item. Nothing typed is lost on failure or when the window closes.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { CalendarDays, Clock, Flag, FolderKanban, GraduationCap, Hourglass, Repeat, Tag, TriangleAlert } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { captureRows, describeCapture, type Capture, type CaptureField, type CaptureKind } from '../domain/capture'
import { today } from '../domain/dates'
import { duplicates, safeUrl } from '../domain/tasks'
import { session } from '../platform'
import { Dialog, Segmented } from '../ui/ui'
import { toast } from '../ui/toast'
import { openEvent, openTask } from './editors'
import { CaptureChips, useCaptureReader } from './QuickAdd'

const DRAFT = 'lifeos.draft' // unsent capture text only, for this tab; cleared on save and sign-out
const KINDS: [CaptureKind, string][] = [['task', 'Task'], ['requirement', 'Requirement'], ['event', 'Event'], ['inbox', 'Inbox']]
const ICON: Record<CaptureField, typeof Clock> = { date: CalendarDays, time: Clock, estimate: Hourglass, priority: Flag, repeat: Repeat, subject: GraduationCap, project: FolderKanban, category: Tag, kind: Tag }

export function QuickCapture({ open, onClose }: { open: boolean; onClose: () => void }) {
  const write = useWrite()
  const { data } = useTables('subjects', 'tasks')
  const { timezone: tz, default_priority } = useSettings()
  const [text, setText] = useState('')
  const [kind, setKind] = useState<CaptureKind | null>(null) // null = follow what the text says
  const [literal, setLiteral] = useState<string[]>([]) // fragments of a single line, or whole lines, to keep as typed
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { if (open) { setText(session.get(DRAFT) ?? ''); setKind(null); setLiteral([]); setError('') } }, [open])
  useEffect(() => { if (open) session.set(DRAFT, text || null) }, [text, open])

  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  const many = lines.length > 1
  const reader = useCaptureReader()
  const read = (line: string) => reader(line, literal)
  const cap = useMemo(() => reader(lines[0] ?? '', literal), [reader, text, literal]) // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = kind ?? cap.kind
  const twin = !many && chosen !== 'event' ? duplicates(cap.title, cap.date, data.tasks, tz)[0] : undefined

  async function save(line: string, c: Capture, as: CaptureKind): Promise<{ id: string; as: CaptureKind } | string | null> {
    const r = captureRows(c, as, line, tz, default_priority, safeUrl)
    if (typeof r === 'string') return r
    const id = crypto.randomUUID()
    if (!(await write.insert(r.table, [{ ...r.row, id }] as never))) return null
    if (r.table === 'tasks' && r.requirement) await write.insert('academic_requirements', [{ task_id: id, ...r.requirement }])
    return { id, as }
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault()
    if (busy) return
    if (!lines.length) return setError('Type something to capture.')
    setBusy(true); setError('')
    const left: string[] = []
    let last: { id: string; as: CaptureKind } | null = null, problem = ''
    for (const line of lines) {
      const c = many ? read(line) : cap
      const r = await save(line, c, kind ?? c.kind)
      if (r && typeof r === 'object') last = r
      else { left.push(line); problem = r ?? 'Not saved. Your text is kept; try again.' }
    }
    setBusy(false)
    if (left.length) { setText(left.join('\n')); return setError(left.length < lines.length ? `${lines.length - left.length} saved. ${problem}` : problem) }
    const done = last!
    toast(many ? { message: `${lines.length} items added` } : {
      message: { task: 'Task added', requirement: 'Requirement added', event: 'Event added', inbox: 'Captured to Inbox' }[done.as],
      action: done.as === 'inbox' ? undefined : { label: 'Edit', run: () => (done.as === 'event' ? openEvent(done.id) : openTask(done.id)) },
    })
    finish()
  }
  const finish = () => { session.set(DRAFT, null); setText(''); onClose() }

  /** Hands what was understood to the full editor, unsaved. */
  function details() {
    const as = chosen === 'inbox' ? 'task' : chosen
    const r = captureRows(cap, as, lines[0] ?? '', tz, default_priority, safeUrl)
    finish()
    if (typeof r === 'string' || r.table === 'inbox_items') return as === 'event' ? openEvent(undefined, { title: cap.title }) : openTask(undefined, { title: cap.title })
    if (r.table === 'events') openEvent(undefined, r.row)
    else openTask(undefined, { ...r.row, ...r.requirement })
  }

  const example = data.subjects.find(s => s.code && !s.archived)?.code?.replace(/\s+/g, '') ?? 'CE411'
  return (
    <Dialog open={open} onClose={onClose} title="Quick capture" footer={<>
      <span className="small muted left">{many ? 'One item per line' : 'Enter to save'}</span>
      {!many && <button type="button" className="btn" onClick={details} disabled={!lines.length}>More details</button>}
      <button type="submit" form="capture" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : many ? `Add ${lines.length} items` : 'Save'}</button>
    </>}>
      <form id="capture" onSubmit={submit} className="capture">
        {error && <p className="form-error" role="alert">{error}</p>}
        <textarea className="textarea capture-text" data-focus rows={Math.min(8, Math.max(1, text.split('\n').length))} value={text} aria-label="What is on your mind?"
          placeholder={`Quiz 3 #${example} fri 9am p1`} onChange={e => { setText(e.target.value); setError('') }}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit() } }} />
        {many ? (
          <ul className="capture-many" aria-label="Items to add">
            {lines.map((l, i) => {
              const c = read(l), as = kind ?? c.kind, kept = literal.includes(l)
              return <li key={i}><span className="badge">{KINDS.find(k => k[0] === as)![1]}</span>
                <span className="cm-line">{c.title || l}<span className="muted small">{[describeCapture(c, as, today(tz)), ...c.spans.filter(s => !['date', 'time'].includes(s.field)).map(s => s.label), ...c.notes].filter(Boolean).join(' · ')}</span></span>
                {(c.spans.length > 0 || kept) && <button type="button" className="btn btn-sm btn-ghost" aria-pressed={kept} aria-label={`Keep “${l}” as typed`} onClick={() => setLiteral(x => (kept ? x.filter(y => y !== l) : [...x, l]))}>As typed</button>}</li>
            })}
          </ul>
        ) : (
          <div className="capture-read" aria-live="polite">
            <CaptureChips capture={cap} text={lines[0] ?? ''} icons={ICON} onKeep={raw => setLiteral(l => [...l, raw])} />
            {!cap.spans.length && <span className="small muted">Add a day, time, <code>45min</code>, <code>p1</code> to <code>p4</code>, <code>#subject</code> or <code>every mon</code>. The rest becomes the title.</span>}
          </div>
        )}
        <Segmented label="Save as" value={many ? kind ?? ('' as CaptureKind) : chosen} onChange={setKind} options={KINDS} />
        {!many && cap.date && chosen !== 'inbox' && <p className="small" aria-live="polite">{describeCapture(cap, chosen, today(tz))}</p>}
        {!many && cap.notes.map(n => <p key={n} className="small muted">{n}</p>)}
        {twin && <p className="note warn capture-twin" role="status"><TriangleAlert size={15} aria-hidden="true" /><span>You already have “{twin.title}” open.</span>
          <button type="button" className="btn btn-sm" onClick={() => { finish(); openTask(twin.id) }}>Open it</button></p>}
      </form>
    </Dialog>
  )
}
