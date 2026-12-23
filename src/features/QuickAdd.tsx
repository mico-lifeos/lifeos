// One-line add with a live reading of what was understood, so a recognised word never disappears from a title unnoticed.
import { useMemo, useState, type FormEvent } from 'react'
import { X } from 'lucide-react'
import { useSettings, useTables } from '../data/store'
import { captureRows, describeCapture, parseCapture, type Capture } from '../domain/capture'
import { today } from '../domain/dates'
import { safeUrl } from '../domain/tasks'
import type { Task } from '../domain/types'

export function useCaptureReader() {
  const { data } = useTables('subjects', 'projects', 'categories')
  const { timezone: tz } = useSettings()
  return useMemo(() => (text: string, literal: string[] = []) => parseCapture(text, { tz, now: new Date(), subjects: data.subjects, projects: data.projects, categories: data.categories }, literal), [data.subjects, data.projects, data.categories, tz])
}
/** Recognised fragments. Removing one puts the words back into the title. */
export function CaptureChips({ capture, text, onKeep, icons }: { capture: Capture; text: string; onKeep: (raw: string) => void; icons?: Record<string, React.ComponentType<{ size?: number }>> }) {
  return <>{capture.spans.map(s => {
    const raw = text.slice(s.from, s.to), Icon = icons?.[s.field]
    return <span key={`${s.from}${s.field}`} className="chip-field">{Icon && <Icon size={14} aria-hidden="true" />}{s.label}
      <button type="button" aria-label={`Keep “${raw}” as plain text`} title="Keep as plain text" onClick={() => onKeep(raw)}><X size={13} /></button></span>
  })}</>
}

export function QuickAdd({ label, placeholder, onAdd }: { label: string; placeholder: string; onAdd: (row: Partial<Task>, c: Capture) => Promise<boolean> }) {
  const read = useCaptureReader()
  const { timezone: tz, default_priority } = useSettings()
  const [text, setText] = useState('')
  const [literal, setLiteral] = useState<string[]>([])
  const c = useMemo(() => read(text, literal), [read, text, literal])
  async function submit(e: FormEvent) {
    e.preventDefault()
    const r = captureRows(c, 'task', text, tz, default_priority, safeUrl)
    if (typeof r !== 'string' && r.table === 'tasks' && await onAdd(r.row, c)) { setText(''); setLiteral([]) }
  }
  return (
    <form className="quick-add-form" onSubmit={submit}>
      <div className="quick-add">
        <input className="input" value={text} onChange={e => setText(e.target.value)} placeholder={placeholder} aria-label={label} />
        <button className="btn" disabled={!text.trim()}>Add</button>
      </div>
      {(c.spans.length > 0 || c.notes.length > 0) && <div className="capture-read" aria-live="polite"><span className="small muted">{[c.title ? `“${c.title}”` : 'No title left', describeCapture(c, 'task', today(tz)), ...c.notes].filter(Boolean).join(' · ')}</span><CaptureChips capture={c} text={text} onKeep={raw => setLiteral(l => [...l, raw])} /></div>}
    </form>
  )
}
