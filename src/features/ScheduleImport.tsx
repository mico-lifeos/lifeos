// Sets up a semester from a pasted class schedule: subjects, weekly meetings and rooms in one step, with a preview first.
import { useMemo, useState } from 'react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, clockRange, isISODate, minutesOf, today, weekday, zoned } from '../domain/dates'
import { SUBJECT_COLORS, clashes, parseSchedule, type ScheduleSubject } from '../domain/schedule'
import type { CalendarEvent, Subject, Term } from '../domain/types'
import { many } from '../domain/words'
import { session, usePlatform } from '../platform'
import { Dialog, Field } from '../ui/ui'
import { toast } from '../ui/toast'
import { scheduleFromClaude } from './claude'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const plain = (s: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

export function ScheduleImport({ term, onClose }: { term: Term; onClose: () => void }) {
  const { data } = useTables('subjects', 'events')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  const { ask } = usePlatform()
  const [text, setText] = useState(() => session.get('lifeos.schedule') ?? '') // Find hands over what was pasted there
  const [fromClaude, setFromClaude] = useState<ScheduleSubject[] | null>(null)
  const [start, setStart] = useState(term.start_date ?? today(tz))
  const [end, setEnd] = useState(term.end_date ?? '')
  const [busy, setBusy] = useState<'' | 'saving' | 'reading'>('')
  const [error, setError] = useState('')
  const read = useMemo(() => parseSchedule(text), [text])
  const subjects = fromClaude ?? read.subjects
  const overlap = clashes(subjects)
  // Importing the same schedule twice adds nothing: subjects match by code, meetings by subject, days and time.
  const known = (s: ScheduleSubject) => data.subjects.find(x => x.term_id === term.id && (s.code ? plain(x.code) === plain(s.code) : plain(x.name) === plain(s.name)))

  async function save() {
    if (!isISODate(start)) return setError('Set the first day of classes.')
    if (!isISODate(end)) return setError('Set the last day of classes, so meetings do not repeat forever.')
    if (end < start) return setError('The last day is before the first day.')
    setBusy('saving'); setError('')
    const newSubjects: Partial<Subject>[] = [], meetings: Partial<CalendarEvent>[] = []
    subjects.forEach((s, i) => {
      const old = known(s), id = old?.id ?? crypto.randomUUID()
      if (!old) newSubjects.push({ id, term_id: term.id, code: s.code, name: s.name, units: s.units, professor: s.professor, color: SUBJECT_COLORS[(data.subjects.length + i) % SUBJECT_COLORS.length] })
      for (const m of s.meetings) {
        const first = Array.from({ length: 7 }, (_, n) => addDays(start, n)).find(d => m.days.includes(weekday(d)))
        if (!first || first > end) continue
        const start_at = zoned(first, m.start, tz)
        if (data.events.some(e => e.subject_id === id && e.kind === 'class' && e.start_at && +new Date(e.start_at) === +new Date(start_at) && JSON.stringify(e.recurrence?.byWeekday) === JSON.stringify(m.days))) continue
        meetings.push({ kind: 'class', title: `${s.code ?? s.name} class`, subject_id: id, location: m.room, start_at, end_at: zoned(first, m.end, tz), recurrence: { freq: 'weekly', interval: 1, byWeekday: m.days, until: end, anchor: first } })
      }
    })
    const ok = (!newSubjects.length || await write.insert('subjects', newSubjects)) && (!meetings.length || await write.insert('events', meetings))
    setBusy('')
    if (!ok) return setError('Not everything was saved. Run the import again; what is already here is skipped.')
    session.set('lifeos.schedule', null)
    toast({ message: newSubjects.length || meetings.length ? `Added ${many(newSubjects.length, 'subject')} and ${many(meetings.length, 'weekly class', 'weekly classes')}` : 'Everything was already here' })
    onClose()
  }
  async function readWithClaude() {
    setBusy('reading'); setError('')
    try { setFromClaude(await scheduleFromClaude(ask!, text)) } catch (e) { setError(e instanceof Error ? e.message : 'Claude could not read this.') }
    setBusy('')
  }

  return (
    <Dialog open onClose={onClose} title="Paste a class schedule" wide dirty={!!text && !busy} footer={<>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={!!busy || !subjects.length} onClick={save}>{busy === 'saving' ? 'Adding' : subjects.length ? `Add ${many(subjects.length, 'subject')}` : 'Add'}</button></>}>
      {error && <p className="form-error" role="alert">{error}</p>}
      <Field label="Your registration form or portal table" hint="One subject per line with its code, title, units, days, time and room. Day codes like MWF, TTH and MTH are understood.">
        <textarea className="textarea" data-focus rows={6} value={text} onChange={e => { setText(e.target.value); setFromClaude(null) }} placeholder={'Example: CE 411   Structural Theory   3   MWF 7:00AM-8:00AM   RM 301'} spellCheck={false} /></Field>
      <div className="form-grid"><Field label="First day of classes"><input className="input" type="date" value={start} onChange={e => setStart(e.target.value)} /></Field>
        <Field label="Last day of classes"><input className="input" type="date" value={end} min={start} onChange={e => setEnd(e.target.value)} /></Field></div>
      {subjects.length > 0 && <div className="table-wrap"><table className="data"><thead><tr><th>Subject</th><th className="num">Units</th><th>Meetings</th></tr></thead><tbody>
        {subjects.map((s, i) => <tr key={i}><td><strong>{s.code}</strong> {s.name !== s.code && s.name}{s.professor && <span className="hint"> {s.professor}</span>}{known(s) && <span className="hint"> Already here</span>}</td><td className="num">{s.units ?? <span className="vh">not given</span>}</td>
          <td>{s.meetings.map((m, j) => <div key={j}>{m.days.map(d => DAYS[d]).join(', ')}, {clockRange(minutesOf(m.start), minutesOf(m.end))}{m.room && <span className="hint">, {m.room}</span>}</div>)}</td></tr>)}</tbody></table></div>}
      {(overlap.length > 0 || (!fromClaude && read.issues.length > 0)) && <div className="note warn" role="status"><strong>Check these</strong><ul>{[...overlap, ...(fromClaude ? [] : read.issues)].slice(0, 8).map(x => <li key={x}>{x}</li>)}</ul></div>}
      {ask && text.trim() && !fromClaude && (read.issues.length > 0 || !read.subjects.length) && <button type="button" className="btn" disabled={!!busy} onClick={readWithClaude}>{busy === 'reading' ? 'Claude is reading' : 'Read it with Claude'}</button>}
    </Dialog>
  )
}
