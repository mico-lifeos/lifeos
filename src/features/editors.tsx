// Task and event forms. openTask(id) shows a saved task in the sheet beside the page (TaskSheet); the full form is for new tasks and the rarer fields.
import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react'
import { setQuery, stepBack, useRoute } from '../app/router'
import type { CalItem } from '../domain/calendar'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, clock, clockRange, formatDate, glue, localDate, localTime, long, minutesOf, today, zoned } from '../domain/dates'
import { isOpen, safeUrl } from '../domain/tasks'
import type { CalendarEvent, EventKind, Link, Priority, Recurrence, RequirementType, SubmissionState, Task, TaskKind, TaskStatus } from '../domain/types'
import { PRIORITY_LABEL, STATUS_LABEL } from '../domain/types'
import { Dialog, Field, Segmented, TimeField, ask, confirmDiscard } from '../ui/ui'
import { toast } from '../ui/toast'
import { useTaskActions } from './actions'
import { OutsideDialog, type Outer } from './Outside'
import { useFocus } from './Focus'
import { RecurrencePicker } from './RecurrencePicker'

// ---------------------------------------------------------------- open/close store
type Open =
  | { type: 'task'; id?: string; defaults?: Partial<Task> & { requirement_type?: RequirementType } }
  | { type: 'event'; id?: string; occurrence?: string; defaults?: Partial<CalendarEvent> }
  | { type: 'external'; item: Outer }
  | null
let current: Open = null
const subs = new Set<() => void>()
const set = (o: Open) => { current = o; subs.forEach(s => s()) }
/** What opened the sheet last: it gets the focus back. */
export const panelOpener: { el: HTMLElement | null } = { el: null }
/** The open task stands in the address: Back closes it, and a reload keeps it. */
export const usePanel = () => useRoute().query.get('task')
export const closePanel = () => stepBack({ task: null })
function setPanel(id: string) {
  const el = document.activeElement as HTMLElement | null
  if (!el?.closest('.sheet')) panelOpener.el = el
  setQuery({ task: id }, !new URLSearchParams(location.hash.split('?')[1]).has('task'))
}
export const openTask = (id?: string, defaults?: Partial<Task> & { requirement_type?: RequirementType }) => (id ? setPanel(id) : set({ type: 'task', defaults }))
export const editTask = (id: string) => set({ type: 'task', id })
export const openEvent = (id?: string, defaults?: Partial<CalendarEvent>, occurrence?: string) => set({ type: 'event', id, defaults, occurrence })

export const openExternal = (item: Outer) => set({ type: 'external', item })
export function openItem(i: CalItem) { if (i.source === 'external') openExternal(i); else if (i.source === 'task') openTask(i.sourceId); else openEvent(i.sourceId, undefined, i.occurrence) }

export function EditorHost() {
  const o = useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => current)
  if (!o) return null
  if (o.type === 'external') return <OutsideDialog item={o.item} onClose={() => set(null)} />
  return o.type === 'task'
    ? <TaskEditor key={o.id ?? 'new-task'} id={o.id} defaults={o.defaults} onClose={() => set(null)} />
    : <EventEditor key={(o.id ?? 'new-event') + (o.occurrence ?? '')} id={o.id} defaults={o.defaults} occurrence={o.occurrence} onClose={() => set(null)} />
}

const isTime = (t: string) => /^\d\d:\d\d$/.test(t), sayDay = (d: string) => formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' })
const lines = (links: Link[]) => links.map(l => (l.label ? `${l.label} | ${l.url}` : l.url)).join('\n')
function parseLinks(text: string): { links: Link[]; bad: string[] } {
  const links: Link[] = [], bad: string[] = []
  for (const line of text.split('\n').map(s => s.trim()).filter(Boolean)) {
    const [a, b] = line.includes('|') ? line.split('|').map(s => s.trim()) : [undefined, line]
    const url = safeUrl(b)
    if (url) links.push(a ? { label: a.slice(0, 80), url } : { url })
    else bad.push(line)
  }
  return { links, bad }
}

// ---------------------------------------------------------------- task editor
function TaskEditor({ id, defaults, onClose }: { id?: string; defaults?: Partial<Task> & { requirement_type?: RequirementType }; onClose: () => void }) {
  const { data } = useTables('tasks', 'academic_requirements', 'categories', 'projects', 'subjects', 'study_topics')
  const settings = useSettings()
  const tz = settings.timezone
  const write = useWrite()
  const actions = useTaskActions()
  const focus = useFocus()
  const task = id ? data.tasks.find(t => t.id === id) : undefined
  const req = id ? data.academic_requirements.find(r => r.task_id === id) : undefined
  const src: Partial<Task> = task ?? defaults ?? {}

  const init = useMemo(() => ({
    title: src.title ?? '',
    notes: src.notes ?? '',
    kind: (src.kind ?? 'task') as TaskKind,
    status: (src.status ?? 'todo') as TaskStatus,
    priority: (src.priority ?? settings.default_priority) as Priority,
    dueDate: src.due_date ?? (src.due_at ? localDate(src.due_at, tz) : ''),
    dueTime: src.due_at ? localTime(src.due_at, tz) : '',
    schedDate: src.scheduled_start ? localDate(src.scheduled_start, tz) : '',
    schedTime: src.scheduled_start ? localTime(src.scheduled_start, tz) : '',
    schedMin: src.scheduled_start && src.scheduled_end ? String(Math.round((+new Date(src.scheduled_end) - +new Date(src.scheduled_start)) / 60000)) : '60',
    estimate: src.estimate_min ? String(src.estimate_min) : '',
    category: src.category_id ?? '',
    project: src.project_id ?? '',
    subject: src.subject_id ?? '',
    topic: src.topic_id ?? '',
    focus: !!src.focus_date && src.focus_date === today(tz),
    recurrence: (src.recurrence ?? null) as Recurrence | null,
    links: lines(src.links ?? []),
    reqType: (req?.requirement_type ?? defaults?.requirement_type ?? 'assignment') as RequirementType,
    submission: (req?.submission_state ?? 'not_submitted') as SubmissionState,
    submissionUrl: req?.submission_url ?? '',
  }), [task?.updated_at, req?.updated_at]) // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState(init)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [newSub, setNewSub] = useState('')
  useEffect(() => setF(init), [init])
  const dirty = JSON.stringify(f) !== JSON.stringify(init)
  const up = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(s => ({ ...s, [k]: v }))
  const subtasks = id ? data.tasks.filter(t => t.parent_id === id).sort((a, b) => a.sort_order - b.sort_order) : []

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!f.title.trim()) return setError('A title is required.')
    if ([f.dueTime, f.schedTime].includes('?')) return setError('Write a time like 9:30 AM.')
    if (f.dueTime && !f.dueDate) return setError('Pick a due date for the due time.')
    if (f.schedTime && !f.schedDate) return setError('Pick a date for the scheduled block.')
    const mins = Number(f.schedMin)
    if (f.schedDate && (!f.schedTime || !(mins > 0))) return setError('A scheduled block needs a start time and a length.')
    if (f.recurrence && !f.dueDate && !f.schedDate) return setError('A repeating task needs a due date or a scheduled date.')
    const { links, bad } = parseLinks(f.links)
    if (bad.length) return setError(`Not a valid web link: ${bad[0]}`)
    const start = f.schedDate ? zoned(f.schedDate, f.schedTime, tz) : null
    const t: Partial<Task> = {
      title: f.title.trim(), notes: f.notes.trim() || null, kind: f.kind, status: f.status, priority: f.priority,
      due_date: f.dueDate && !f.dueTime ? f.dueDate : null,
      due_at: f.dueDate && f.dueTime ? zoned(f.dueDate, f.dueTime, tz) : null,
      scheduled_start: start, scheduled_end: start ? new Date(+new Date(start) + mins * 60000).toISOString() : null,
      estimate_min: Number(f.estimate) > 0 ? Math.round(Number(f.estimate)) : null,
      category_id: f.category || null, project_id: f.project || null, subject_id: f.subject || null, topic_id: f.topic || null,
      focus_date: f.focus ? today(tz) : (src.focus_date && src.focus_date !== today(tz) ? src.focus_date : null),
      // The series anchor follows the date when the user moves it; otherwise it stays (month-end / interval rules).
      recurrence: f.recurrence ? { ...f.recurrence, anchor: (f.dueDate || f.schedDate) !== (init.dueDate || init.schedDate) || !f.recurrence.anchor
        ? (f.dueDate || f.schedDate) : f.recurrence.anchor } : null,
      links,
    }
    if (f.status === 'completed' && src.status !== 'completed') t.completed_at = new Date().toISOString()
    if (f.status !== 'completed' && f.status !== 'archived') t.completed_at = null
    if (defaults?.parent_id) t.parent_id = defaults.parent_id
    const reqRow = { requirement_type: f.reqType, submission_state: f.submission, submission_url: safeUrl(f.submissionUrl) ?? null,
      submitted_at: f.submission !== 'not_submitted' ? (req?.submitted_at ?? new Date().toISOString()) : null }
    if (f.submissionUrl && !safeUrl(f.submissionUrl)) return setError('The submission link must start with https://')

    setBusy(true); setError('')
    let ok = false
    if (task) {
      // Completing goes through the atomic completion path so a recurring task gets its next occurrence.
      const completing = t.status === 'completed' && task.status !== 'completed'
      const saved = await write.update('tasks', task.id, completing ? { ...t, status: task.status, completed_at: task.completed_at } : t)
      ok = !!saved
      if (ok && completing) { await actions.complete(saved!); ok = true }
      if (ok && f.kind === 'requirement') ok = !!(req ? await write.update('academic_requirements', task.id, reqRow) : await write.insert('academic_requirements', [{ task_id: task.id, ...reqRow }]))
    } else {
      const newId = crypto.randomUUID()
      ok = !!(await write.insert('tasks', [{ ...t, id: newId }]))
      if (ok && f.kind === 'requirement') ok = !!(await write.insert('academic_requirements', [{ task_id: newId, ...reqRow }]))
      if (ok) toast({ message: f.kind === 'requirement' ? 'Requirement added' : 'Task added' })
    }
    setBusy(false)
    if (ok) onClose()
    else setError('Not saved. Your input is still here. Check the message and try again.')
  }

  async function addSub() {
    if (!task || !newSub.trim()) return
    if (await write.insert('tasks', [{ title: newSub.trim(), parent_id: task.id, sort_order: subtasks.length + 1, category_id: task.category_id }])) setNewSub('')
  }

  const topics = data.study_topics.filter(t => !f.subject || t.subject_id === f.subject)
  const showMore = !!(task || f.kind !== 'task' || defaults?.subject_id || defaults?.project_id || defaults?.scheduled_start)

  const mins = Number(f.schedMin), planned = f.schedDate && isTime(f.schedTime) && mins > 0
  const told = [f.dueDate && `Due ${sayDay(f.dueDate)}${isTime(f.dueTime) ? `, ${clock(minutesOf(f.dueTime))}` : ''}.`, planned && `Planned for ${sayDay(f.schedDate)}, ${clockRange(minutesOf(f.schedTime), minutesOf(f.schedTime) + mins)}.`].filter(Boolean).join(' ')

  return (
    <Dialog open onClose={onClose} title={task ? (task.kind === 'requirement' ? 'Edit requirement' : 'Edit task') : f.kind === 'requirement' ? 'New academic requirement' : 'New task'} wide dirty={dirty}
      footer={<>
        {task && <div className="left">
          <button type="button" className="btn btn-danger" onClick={async () => { if (await actions.remove([task])) onClose() }}>Delete</button>
          {isOpen(task) && !task.parent_id && focus.running?.task_id !== task.id && <button type="button" className="btn" disabled={dirty} title={dirty ? 'Save your changes first' : undefined} onClick={() => { void focus.start(task); onClose() }}>Start now</button>}
        </div>}
        <button type="button" className="btn" onClick={async () => { if (!dirty || await confirmDiscard()) onClose() }}>Cancel</button>
        <button type="submit" form="task-form" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </>}>
      <form id="task-form" onSubmit={save} className="long" noValidate>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Name value={f.title} onChange={v => up('title', v)} hint="What needs doing?" told={told} />
        <div className="form-grid">
          <Field label="Due date"><input className="input" type="date" value={f.dueDate} onChange={e => up('dueDate', e.target.value)} /></Field>
          <Field label="Due time" hint="Empty means the whole day."><TimeField className="input" value={f.dueTime} onChange={v => up('dueTime', v)} /></Field>
          <Field label="Priority">
            <select className="select" value={f.priority} onChange={e => up('priority', Number(e.target.value) as Priority)}>
              {([4, 3, 2, 1, 0] as Priority[]).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select className="select" value={f.status} onChange={e => up('status', e.target.value as TaskStatus)}>
              {(Object.keys(STATUS_LABEL) as TaskStatus[]).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </Field>
          <label className="check full"><input type="checkbox" checked={f.focus} onChange={e => up('focus', e.target.checked)} /> Make this one of today’s priorities</label>
        </div>

        <details className="how fold" open={showMore}>
          <summary>More details</summary>
          <h3>When you will work on it</h3>
          <div className="form-grid">
            <Field label="Scheduled date" hint="A time block, not the deadline."><input className="input" type="date" value={f.schedDate} onChange={e => up('schedDate', e.target.value)} /></Field>
            <Field label="Start time"><TimeField className="input" value={f.schedTime} onChange={v => up('schedTime', v)} /></Field>
            <Field label="Block length (minutes)"><input className="input" type="number" min={5} step={5} value={f.schedMin} onChange={e => up('schedMin', e.target.value)} /></Field>
            <Field label="Estimated effort (minutes)"><input className="input" type="number" min={1} step={5} value={f.estimate} onChange={e => up('estimate', e.target.value)} /></Field>
          </div>
          {!defaults?.parent_id && !task?.parent_id && <RecurrencePicker value={f.recurrence} onChange={r => up('recurrence', r)} anchor={f.dueDate || f.schedDate} />}
          <h3>Where it belongs</h3>
          <div className="form-grid">
            <Field label="Type">
              <select className="select" value={f.kind} onChange={e => up('kind', e.target.value as TaskKind)}>
                <option value="task">Task</option><option value="requirement">Academic requirement</option><option value="study">Study session</option>
              </select>
            </Field>
            <Field label="Category">
              <select className="select" value={f.category} onChange={e => up('category', e.target.value)}>
                <option value="">None</option>{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            {f.kind === 'requirement' && <>
              <Field label="Requirement type">
                <select className="select" value={f.reqType} onChange={e => up('reqType', e.target.value as RequirementType)}>
                  {['assignment', 'quiz', 'exam', 'project', 'lab', 'report', 'recitation', 'other'].map(x => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}
                </select>
              </Field>
              <Field label="Submission">
                <select className="select" value={f.submission} onChange={e => up('submission', e.target.value as SubmissionState)}>
                  <option value="not_submitted">Not submitted</option><option value="submitted">Submitted</option>
                  <option value="confirmed">Submission confirmed</option><option value="graded">Graded</option>
                </select>
              </Field>
              <Field label="Submission link" className="full"><input className="input" type="url" placeholder="https://" value={f.submissionUrl} onChange={e => up('submissionUrl', e.target.value)} /></Field>
            </>}
            <Field label="Subject">
              <select className="select" value={f.subject} onChange={e => up('subject', e.target.value)}>
                <option value="">None</option>{data.subjects.filter(s => !s.archived || s.id === f.subject).map(s => <option key={s.id} value={s.id}>{[s.code, s.name].filter(Boolean).join(', ')}</option>)}
              </select>
            </Field>
            <Field label="Project">
              <select className="select" value={f.project} onChange={e => up('project', e.target.value)}>
                <option value="">None</option>{data.projects.filter(p => p.status !== 'archived' || p.id === f.project).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </Field>
            {f.kind === 'study' && <Field label="Study topic">
              <select className="select" value={f.topic} onChange={e => up('topic', e.target.value)}>
                <option value="">None</option>{topics.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </Field>}
            <Field label="Notes" className="full"><textarea className="textarea" value={f.notes} onChange={e => up('notes', e.target.value)} /></Field>
            <Field label="Links" hint="One per line. A name in front is optional: Classroom | https://…" className="full"><textarea className="textarea" value={f.links} onChange={e => up('links', e.target.value)} /></Field>
          </div>
        </details>
      </form>

      {task && !task.parent_id && (
        <section aria-labelledby="steps-of">
          <h3 id="steps-of">Steps</h3>
          <ul className="subs">
            {subtasks.map(s => (
              <li key={s.id}>
                <label className="check"><input type="checkbox" checked={s.status === 'completed'} onChange={() => void actions.toggle(s)} /><span className={s.status === 'completed' ? 'struck quiet' : undefined}>{s.title}</span></label>
                <button type="button" className="text" onClick={() => actions.remove([s])}>Delete<span className="vh"> step {s.title}</span></button>
              </li>
            ))}
          </ul>
          <div className="add-line">
            <input className="input" placeholder="Next step" aria-label="New step" value={newSub} onChange={e => setNewSub(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void addSub() } }} />
            <button type="button" className="btn" onClick={addSub} disabled={!newSub.trim()}>Add</button>
          </div>
        </section>
      )}
    </Dialog>
  )
}

/** The name of a thing, written large, and under it the days and times you gave in one sentence. */
function Name({ value, onChange, hint, told }: { value: string; onChange: (v: string) => void; hint: string; told: string }) {
  return <div>
    <textarea className="t-title" data-grow data-focus rows={1} aria-label="Title" aria-required="true" maxLength={300} placeholder={hint} value={value} onChange={e => onChange(e.target.value.replace(/\n/g, ' '))}
      onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit() } }} />
    {told && <p className="told" aria-live="polite">{glue(told)}</p>}
  </div>
}

// ---------------------------------------------------------------- event editor
function EventEditor({ id, defaults, occurrence, onClose }: { id?: string; defaults?: Partial<CalendarEvent>; occurrence?: string; onClose: () => void }) {
  const { data } = useTables('events', 'categories', 'subjects')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  const ev = id ? data.events.find(e => e.id === id) : undefined
  const src: Partial<CalendarEvent> = ev ?? defaults ?? {}
  const instanceDay = occurrence ?? (src.start_at ? localDate(src.start_at, tz) : src.start_date ?? today(tz))
  const init = useMemo(() => {
    const allDay = !!src.all_day
    const startTime = src.start_at ? localTime(src.start_at, tz) : '09:00'
    const endTime = src.end_at ? localTime(src.end_at, tz) : '10:00'
    const span = src.start_date && src.end_date ? (Date.parse(src.end_date) - Date.parse(src.start_date)) / 86400000 : 0
    return {
      title: src.title ?? '', kind: (src.kind ?? 'event') as EventKind, allDay,
      date: allDay ? (occurrence ?? src.start_date ?? today(tz)) : instanceDay,
      endDate: allDay ? addDays(occurrence ?? src.start_date ?? today(tz), span) : instanceDay,
      startTime, endTime, location: src.location ?? '', notes: src.notes ?? '', category: src.category_id ?? '', subject: src.subject_id ?? '',
      recurrence: (src.recurrence ?? null) as Recurrence | null,
    }
  }, [ev?.updated_at]) // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState(init)
  const [scope, setScope] = useState<'this' | 'all'>('all')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => setF(init), [init])
  const dirty = JSON.stringify(f) !== JSON.stringify(init)
  const up = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(s => ({ ...s, [k]: v }))
  const recurringInstance = !!(ev?.recurrence && occurrence)

  function build(forOccurrence: boolean): Partial<CalendarEvent> | string {
    if (!f.title.trim()) return 'A title is required.'
    const base: Partial<CalendarEvent> = { title: f.title.trim(), kind: f.kind, location: f.location.trim() || null, notes: f.notes.trim() || null,
      category_id: f.category || null, subject_id: f.subject || null, recurrence: forOccurrence ? null : f.recurrence, all_day: f.allDay }
    if (f.allDay) {
      if (f.endDate < f.date) return 'The end date is before the start date.'
      Object.assign(base, { start_date: f.date, end_date: f.endDate, start_at: null, end_at: null })
    } else {
      if (![f.startTime, f.endTime].every(t => /^\d\d:\d\d$/.test(t))) return 'Give a start and an end, for example 9:30 AM.'
      const start = zoned(f.date, f.startTime, tz)
      let end = zoned(f.date, f.endTime, tz)
      if (end <= start) end = zoned(addDays(f.date, 1), f.endTime, tz) // runs past midnight
      Object.assign(base, { start_at: start, end_at: end, start_date: null, end_date: null })
    }
    if (base.recurrence) {
      // Editing the whole series from an instance keeps the series anchor and original first date.
      const anchor = ev?.recurrence?.anchor ?? (ev ? (ev.start_date ?? localDate(ev.start_at!, tz)) : f.date)
      base.recurrence = { ...base.recurrence, anchor: ev && recurringInstance ? anchor : f.date }
      if (ev && recurringInstance) {
        // Keep the series' first occurrence date; apply the new times to it.
        if (f.allDay) { const span = Date.parse(f.endDate) - Date.parse(f.date); base.start_date = anchor; base.end_date = new Date(Date.parse(anchor) + span).toISOString().slice(0, 10) }
        else { const len = +new Date(base.end_at!) - +new Date(base.start_at!); base.start_at = zoned(anchor, f.startTime, tz); base.end_at = new Date(+new Date(base.start_at) + len).toISOString() }
      }
    }
    return base
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    const thisOnly = recurringInstance && scope === 'this'
    const row = build(thisOnly)
    if (typeof row === 'string') return setError(row)
    setBusy(true); setError('')
    let ok: boolean
    if (ev && thisOnly) {
      // Detach this occurrence: exclude it from the series, then save it as a standalone event.
      ok = !!(await write.update('events', ev.id, { exdates: [...ev.exdates, occurrence!] }))
      if (ok) ok = !!(await write.insert('events', [row]))
    } else if (ev) ok = !!(await write.update('events', ev.id, row))
    else ok = !!(await write.insert('events', [row]))
    setBusy(false)
    if (ok) { if (!ev) toast({ message: 'Event added' }); onClose() }
    else setError('Not saved. Your input is still here.')
  }

  async function remove() {
    if (!ev) return
    if (recurringInstance && scope === 'this') {
      if (await write.update('events', ev.id, { exdates: [...ev.exdates, occurrence!] })) {
        toast({ message: 'Occurrence removed', action: { label: 'Undo', run: () => void write.update('events', ev.id, { exdates: ev.exdates }, { force: true }) } })
        onClose()
      }
      return
    }
    if (ev.recurrence && !await ask({ title: 'Delete every occurrence?', body: `“${ev.title}” repeats. This removes the whole series.`, confirm: 'Delete all', danger: true })) return
    const snapshot = (({ user_id: _u, created_at: _c, updated_at: _m, ...r }) => r)(ev)
    if (await write.remove('events', [ev.id])) {
      toast({ message: 'Event deleted', action: { label: 'Undo', run: () => void write.insert('events', [snapshot]) } })
      onClose()
    }
  }

  const from = minutesOf(f.startTime), len = isTime(f.startTime) && isTime(f.endTime) ? (minutesOf(f.endTime) - from + 1440) % 1440 || 1440 : 0
  const told = !f.date ? '' : f.allDay ? `${sayDay(f.date)}${f.endDate > f.date ? ` to ${sayDay(f.endDate)}` : ''}, all day.` : len ? `${sayDay(f.date)}, ${clockRange(from, from + len)}, ${long(len)}.` : ''

  return (
    <Dialog open onClose={onClose} title={ev ? 'Edit event' : 'New event'} wide dirty={dirty}
      footer={<>
        {ev && <div className="left"><button type="button" className="btn btn-danger" onClick={remove}>Delete</button></div>}
        <button type="button" className="btn" onClick={async () => { if (!dirty || await confirmDiscard()) onClose() }}>Cancel</button>
        <button type="submit" form="event-form" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </>}>
      <form id="event-form" onSubmit={save} className="long" noValidate>
        {error && <p className="form-error" role="alert">{error}</p>}
        {recurringInstance && <div className="field"><span>This event repeats. Change</span><Segmented label="Apply changes to" value={scope} onChange={setScope} options={[['this', 'This event only'], ['all', 'All events']]} /></div>}
        <Name value={f.title} onChange={v => up('title', v)} hint="What is happening?" told={told} />
        <div className="form-grid">
          <Field label={f.allDay ? 'Start date' : 'Date'}><input className="input" type="date" value={f.date} onChange={e => setF(s => ({ ...s, date: e.target.value, endDate: s.endDate < e.target.value ? e.target.value : s.endDate }))} /></Field>
          {f.allDay
            ? <Field label="End date"><input className="input" type="date" value={f.endDate} min={f.date} onChange={e => up('endDate', e.target.value)} /></Field>
            : <div className="pair">
                <Field label="Starts"><TimeField className="input" value={f.startTime} onChange={v => up('startTime', v)} /></Field>
                <Field label="Ends"><TimeField className="input" value={f.endTime} onChange={v => up('endTime', v)} /></Field>
              </div>}
          <Field label="Type">
            <select className="select" value={f.kind} onChange={e => up('kind', e.target.value as EventKind)}>
              <option value="event">Event</option><option value="class">Class</option><option value="exam">Exam</option>
            </select>
          </Field>
          <label className="check low"><input type="checkbox" checked={f.allDay} onChange={e => up('allDay', e.target.checked)} /> All-day</label>
        </div>
        {!(recurringInstance && scope === 'this') && <RecurrencePicker value={f.recurrence} onChange={r => up('recurrence', r)} anchor={f.date} />}
        <div className="form-grid">
          <Field label="Location" className="full"><input className="input" value={f.location} onChange={e => up('location', e.target.value)} /></Field>
          <Field label="Subject">
            <select className="select" value={f.subject} onChange={e => up('subject', e.target.value)}>
              <option value="">None</option>{data.subjects.filter(s => !s.archived || s.id === f.subject).map(s => <option key={s.id} value={s.id}>{[s.code, s.name].filter(Boolean).join(', ')}</option>)}
            </select>
          </Field>
          <Field label="Category">
            <select className="select" value={f.category} onChange={e => up('category', e.target.value)}>
              <option value="">None</option>{data.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label="Notes" className="full"><textarea className="textarea" value={f.notes} onChange={e => up('notes', e.target.value)} /></Field>
        </div>
      </form>
    </Dialog>
  )
}
