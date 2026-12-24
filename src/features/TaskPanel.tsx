// A task beside the page (wide screens) or as a sheet (phones). Every field saves on its own; the page stays usable while it is open.
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Pencil, Play, Trash2, X } from 'lucide-react'
import { href } from '../app/router'
import { useSettings, useTables, useWrite } from '../data/store'
import { itemsInRange, itemsOn } from '../domain/calendar'
import { addDays, dayIn, formatDate, formatTime, isISODate, localDate, localMinutes, localTime, minutesLabel, relativeDay, today, zoned } from '../domain/dates'
import { ahead, workDay } from '../domain/level'
import { busySlots, freeSlots, windowFor } from '../domain/plan'
import { describe as describeRule } from '../domain/recurrence'
import { dueDay, isOpen, isOverdue, safeUrl } from '../domain/tasks'
import { PRIORITY_LABEL, type Priority, type Task } from '../domain/types'
import { CheckButton, Dialog, Segmented } from '../ui/ui'
import { toast } from '../ui/toast'
import { BESIDE, useMedia } from '../ui/useMedia'
import { useNow } from '../views/useNow'
import { useTaskActions } from './actions'
import { DraftNote } from './DraftNote'
import { closePanel, editTask, panelOpener, usePanel } from './editors'
import { useExternal } from './External'
import { useFocus } from './Focus'
import { keepText, keptText, useDraft } from './useDraft'
import { Pipeline } from './Pipeline'

export function TaskPanel() {
  const id = usePanel()
  const { data, ready } = useTables('tasks')
  const beside = useMedia(BESIDE)
  const task = data.tasks.find(t => t.id === id)
  const panel = useRef<HTMLElement>(null)
  const shown = !!task && beside
  useEffect(() => {
    if (!shown) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]') && !(e.target as HTMLElement).closest('.bar')) closePanel() }
    addEventListener('keydown', onKey)
    return () => { removeEventListener('keydown', onKey); if (panelOpener.el?.isConnected) panelOpener.el.focus({ preventScroll: true }) }
  }, [shown])
  useEffect(() => { if (shown) panel.current?.focus({ preventScroll: true }) }, [shown, id])
  useEffect(() => { if (id && ready && !task) closePanel() }, [id, ready, task]) // deleted here or elsewhere
  if (!task) return null
  if (!beside) return <Dialog open onClose={closePanel} title="Task"><Body key={task.id} task={task} /></Dialog>
  return (
    <aside className="panel" ref={panel} tabIndex={-1} aria-label={`Task: ${task.title}`}>
      <div className="panel-head"><span className="small muted">Task</span><button type="button" className="icon-btn sm" aria-label="Close task" onClick={closePanel}><X size={18} /></button></div>
      <div className="panel-body"><Body key={task.id} task={task} /></div>
    </aside>
  )
}

const LENGTHS = [15, 30, 45, 60, 90, 120]
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

function Body({ task: t }: { task: Task }) {
  const { data } = useTables('tasks', 'events', 'subjects', 'projects', 'academic_requirements')
  const settings = useSettings()
  const tz = settings.timezone
  const write = useWrite()
  const actions = useTaskActions()
  const focus = useFocus()
  const now = useNow()
  const d0 = today(tz, now), last = addDays(d0, 6)
  const external = useExternal(d0, last)
  const items = useMemo(() => [...itemsInRange(data.events, data.tasks, d0, last, tz), ...external.items], [data.events, data.tasks, external.items, d0, last, tz])
  const week = useMemo(() => ahead({ tasks: data.tasks, items, reqs: data.academic_requirements, from: d0, days: 7, now, tz, settings }), [data.tasks, items, data.academic_requirements, d0, now, tz, settings])
  const stepKey = `task:${t.id}:step`
  const [step, typeStep] = useState(() => keptText(stepKey)?.v ?? '')
  const setStep = (v: string) => { typeStep(v); keepText(stepKey, v.trim() ? { v, base: '' } : null) }
  const [pickTime, setPickTime] = useState('')

  const save = (p: Partial<Task>) => write.update('tasks', t.id, p), quietly = (p: Partial<Task>) => write.update('tasks', t.id, p, { quiet: true })
  const done = t.status === 'completed'
  const day = workDay(t, d0, tz), placed = t.scheduled_start && t.scheduled_end && localDate(t.scheduled_start, tz) >= d0 ? t.scheduled_start : null
  /** Without an estimate, a block keeps the length it was given. */
  const block = placed ? Math.round((+new Date(t.scheduled_end!) - +new Date(placed)) / 60_000) : null
  const minutes = t.estimate_min ?? block ?? settings.default_estimate
  const due = dueDay(t, tz), late = isOverdue(t, now, tz)
  const subject = data.subjects.find(s => s.id === t.subject_id), project = data.projects.find(p => p.id === t.project_id), req = data.academic_requirements.find(r => r.task_id === t.id)
  const steps = data.tasks.filter(x => x.parent_id === t.id).sort((a, b) => a.sort_order - b.sort_order)
  const peak = Math.max(settings.daily_limit, ...week.map(l => l.total))
  const slots = useMemo(() => {
    if (!day || day > last) return []
    const win = windowFor(day, now, tz, settings)
    const free = freeSlots(busySlots(itemsOn(items, day).filter(i => i.sourceId !== t.id), day, win), win).filter(s => s.end - s.start >= Math.min(minutes, 25))
    const whole = free.filter(s => s.end - s.start >= minutes)
    return whole.length ? whole : free // only when nothing holds all of it are shorter stretches offered, and then filled no further than they go
  }, [day, last, items, now, tz, settings, minutes, t.id])

  /** Choosing a day takes an old time with it only when the day stays the same. */
  const undo = { label: 'Undo', run: () => void write.update('tasks', t.id, { focus_date: t.focus_date, scheduled_start: t.scheduled_start, scheduled_end: t.scheduled_end }, { force: true }) }
  async function toDay(d: string) {
    const drops = !!t.scheduled_start && localDate(t.scheduled_start, tz) !== d
    if (await save({ focus_date: d, ...(drops && { scheduled_start: null, scheduled_end: null }) }) && drops && placed) toast({ message: `Moved to ${dayIn(d, d0)}, without its time`, action: undo })
  }
  async function untimed(p: Partial<Task>, message: string) { if (await save({ scheduled_start: null, scheduled_end: null, ...p }) && placed) toast({ message, action: undo }) }
  async function place(d: string, time: string, most = Infinity) {
    const start = zoned(d, time, tz), n = Math.min(minutes, most)
    if (await save({ scheduled_start: start, scheduled_end: new Date(+new Date(start) + n * 60_000).toISOString() })) toast({ message: `Set for ${dayIn(d, d0)}, ${formatTime(start, tz)}${n < minutes ? `, ${minutesLabel(n)} of ${minutesLabel(minutes)}` : ''}`, action: undo })
  }
  const clash = placed && itemsOn(items, localDate(placed, tz)).find(i => i.sourceId !== t.id && !i.allDay && !i.free && !i.done && i.kind !== 'deadline' && i.start && i.end && +new Date(i.start) < +new Date(t.scheduled_end!) && +new Date(i.end) > +new Date(placed))
  function setLength(n: number) {
    return save({ estimate_min: n, ...(placed && { scheduled_end: new Date(+new Date(placed) + n * 60_000).toISOString() }) })
  }
  async function addStep(e: FormEvent) {
    e.preventDefault()
    if (step.trim() && await write.insert('tasks', [{ title: step.trim().slice(0, 300), parent_id: t.id, sort_order: steps.length + 1, category_id: t.category_id }])) typeStep(v => { if (v !== step) return v; keepText(stepKey, null); return '' })
  }

  return (
    <div className="tp">
      <div className="tp-title"><CheckButton checked={done} priority={t.priority} label={`${done ? 'Reopen' : 'Complete'} ${t.title}`} onChange={() => actions.toggle(t)} />
        <Text label="Title" value={t.title} max={300} required id={`task:${t.id}:title`} onSave={title => quietly({ title })} /></div>
      <p className="tp-where">
        {subject && <a href={href(`/academics/subjects/${subject.id}`)}><i className="swatch" style={{ background: `var(--${subject.color})` }} />{subject.code ?? subject.name}</a>}
        {project && <a href={href(`/projects/${project.id}`)}>{project.name}</a>}
        {t.recurrence && <span>{describeRule(t.recurrence)}</span>}
        {t.status === 'waiting' && <span>Waiting</span>}{t.status === 'archived' && <span>Archived</span>}
      </p>
      {t.kind === 'requirement' && <Pipeline task={t} req={req} />}

      {!done && t.status !== 'archived' && !t.parent_id && <>
        <Part title="Work on it" note={day ? (placed ? `${relativeDay(day, d0)}, ${formatTime(placed, tz)} to ${formatTime(t.scheduled_end!, tz)}` : relativeDay(day, d0)) : 'No day yet'}>
          <div className="daypick" role="group" aria-label="Day to work on it">
            {week.map(l => { const mine = l.day === day, load = Math.min(1, (l.total + (mine ? 0 : minutes)) / peak), over = l.total + (mine ? 0 : minutes) > l.capacity
              return <button key={l.day} type="button" aria-pressed={mine} onClick={() => void toDay(l.day)}>
                <span>{formatDate(l.day, { weekday: 'short' })} </span><b>{Number(l.day.slice(8))}</b><span className="sr-only">, {minutesLabel(l.total)} of work, room for {minutesLabel(l.capacity)}{over ? ', would be over' : ''}</span><i aria-hidden="true" className={over ? 'over' : ''} style={{ height: `${load * 26}px` }} /></button> })}
          </div>
          {clash && <p className="note warn">Overlaps {clash.title}, {formatTime(clash.start!, tz)} to {formatTime(clash.end!, tz)}.</p>}
          {due && day && day > due && <p className="note warn">That is after the deadline.</p>}
          {day && day <= last && (slots.length ? <div className="slots" role="group" aria-label={`Start time on ${relativeDay(day, d0)}`}>{slots.slice(0, 5).map(s => { const time = hhmm(s.start), on = !!placed && localMinutes(placed, tz) >= s.start && localMinutes(placed, tz) < s.end
            return <button key={s.start} type="button" className="btn btn-sm" aria-pressed={on} onClick={() => void place(day, time, s.end - s.start)}>{formatTime(zoned(day, time, tz), tz)}<span className="muted"> {minutesLabel(s.end - s.start)} free</span></button> })}</div>
            : <p className="small muted">No free time that day inside your planning hours.</p>)}
          <div className="row">
            {day && <form className="row" onSubmit={e => { e.preventDefault(); if (pickTime) { void place(day, pickTime); setPickTime('') } }}><input className="input narrow" type="time" aria-label="Another start time" value={pickTime} onChange={e => setPickTime(e.target.value)} /><button className="btn btn-sm" disabled={!pickTime}>Set time</button></form>}
            {placed && <button type="button" className="btn btn-sm btn-ghost" onClick={() => void untimed({ focus_date: day }, 'Time removed')}>Remove time</button>}
            {(t.focus_date || placed) && <button type="button" className="btn btn-sm btn-ghost" onClick={() => void untimed({ focus_date: null }, 'Day and time removed')}>{due ? 'Back to its deadline' : 'No day'}</button>}
          </div>
        </Part>

        <Part title="Length" note={t.estimate_min ? minutesLabel(t.estimate_min) : `${minutesLabel(settings.default_estimate)} assumed`}>
          <div className="row"><div className="segmented" role="group" aria-label="Length">{LENGTHS.map(n => <button key={n} type="button" aria-pressed={t.estimate_min === n} onClick={() => void setLength(n)}>{minutesLabel(n).replace(' min', 'm').replace(' h', 'h').replace('h 30m', 'h30')}</button>)}</div>
            <Text label="Minutes" id={`task:${t.id}:minutes`} type="number" value={t.estimate_min?.toString() ?? ''} accept={v => !v || (Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= 10080)} onSave={v => (v ? setLength(Number(v)) : save({ estimate_min: null }))} /></div>
        </Part>
      </>}

      <Part title="Due" note={due ? `${late ? 'Late, was due ' : ''}${relativeDay(due, d0)}${t.due_at ? `, ${formatTime(t.due_at, tz)}` : ''}` : 'No deadline'} tone={late ? 'text-red' : ''}>
        <DueFields t={t} tz={tz} onSave={quietly} />
      </Part>
      <Part title="Priority"><Segmented label="Priority" value={String(t.priority)} onChange={v => void save({ priority: Number(v) as Priority })} options={([0, 1, 2, 3, 4] as Priority[]).map(p => [String(p), p ? PRIORITY_LABEL[p] : 'None'])} /></Part>

      {!t.parent_id && <Part title="Steps" note={steps.length ? `${steps.filter(s => s.status === 'completed').length} of ${steps.length}` : undefined}>
        {steps.length > 0 && <ul className="list">{steps.map(s => <li key={s.id} className={`step ${isOpen(s) ? '' : 'done'}`}><CheckButton checked={s.status === 'completed'} label={`${isOpen(s) ? 'Complete' : 'Reopen'} ${s.title}`} onChange={() => actions.toggle(s)} /><span className="task-title">{s.title}</span></li>)}</ul>}
        <form className="quick-add" onSubmit={addStep}><input className="input" aria-label="New step" placeholder="Add a step" value={step} onChange={e => setStep(e.target.value)} /><button className="btn" disabled={!step.trim()}>Add</button></form>
      </Part>}
      <Part title="Notes"><Text label="Notes" id={`task:${t.id}:notes`} area value={t.notes ?? ''} max={20000} onSave={v => quietly({ notes: v || null })} /></Part>
      {t.links.length > 0 && <Part title="Links"><ul className="rows">{t.links.map((l, i) => { const u = safeUrl(l.url); return u ? <li key={i}><a href={u} target="_blank" rel="noopener noreferrer">{l.label ?? new URL(u).hostname}</a></li> : null })}</ul></Part>}

      <div className="tp-foot">
        {isOpen(t) && !t.parent_id && focus.running?.task_id !== t.id && <button type="button" className="btn" onClick={() => void focus.start(t)}><Play size={15} aria-hidden="true" />Start focus</button>}
        <button type="button" className="btn" onClick={() => { const { id } = t; closePanel(); editTask(id) }}><Pencil size={15} aria-hidden="true" />All fields</button>
        <button type="button" className="btn btn-danger" onClick={async () => { if (await actions.remove([t])) closePanel() }}><Trash2 size={15} aria-hidden="true" />Delete</button>
      </div>
    </div>
  )
}

const Part = ({ title, note, tone = '', children }: { title: string; note?: string; tone?: string; children: ReactNode }) =>
  <section className="tp-part" aria-label={title}><h3>{title}{note && <span className={`small ${tone || 'muted'}`}>{note}</span>}</h3>{children}</section>

/** Saves when the field is left (or on Enter for one line), and when the panel closes with something typed. */
function Text({ label, id, value, onSave, area, type = 'text', max, required, accept }: { label: string; id: string; value: string; onSave: (v: string) => Promise<unknown>; area?: boolean; type?: string; max?: number; required?: boolean; accept?: (v: string) => boolean }) {
  const d = useDraft({ id, value, save: onSave, accept: accept ?? (required ? v => !!v : undefined) })
  const props = { 'aria-label': label, value: d.v === '?' ? '' : d.v, maxLength: max, onBlur: () => void d.commit(),
    onChange: (e: { target: HTMLInputElement | HTMLTextAreaElement }) => d.set(type === 'number' && e.target.validity.badInput ? '?' : e.target.value) }
  return <>
    {area ? <textarea className="textarea" rows={Math.min(10, Math.max(3, d.v.split('\n').length))} {...props} />
      : label === 'Title' ? <textarea className="tp-name" rows={1} {...props} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} />
      : <input className="input narrow" type={type} inputMode={type === 'number' ? 'numeric' : undefined} {...props} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />}
    <DraftNote d={d} />
  </>
}

/** Day and time are one value. A half-typed date is not a date: it is never saved, least of all as "no deadline". */
function DueFields({ t, tz, onSave }: { t: Task; tz: string; onSave: (p: Partial<Task>) => Promise<unknown> }) {
  const was = `${dueDay(t, tz) ?? ''}|${t.due_at ? localTime(t.due_at, tz) : ''}`
  const accept = (v: string) => { const [d, h] = v.split('|'); return d === '' ? h === '' : isISODate(d) && h !== '?' }
  const x = useDraft({ id: `task:${t.id}:due`, value: was, clean: v => v, accept, save: v => { const [d, h] = v.split('|'); return onSave(d && h ? { due_date: null, due_at: zoned(d, h, tz) } : { due_date: d || null, due_at: null }) } })
  const [d, h] = x.v.split('|'), half = (e: { target: HTMLInputElement }) => (e.target.validity.badInput ? '?' : e.target.value)
  return <>
    <div className="row" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void x.commit() }}>
      <input className="input narrow" type="date" aria-label="Due date" value={d === '?' ? '' : d} onChange={e => x.set(`${half(e)}|${h}`)} />
      <input className="input narrow" type="time" aria-label="Due time" value={h === '?' ? '' : h} onChange={e => x.set(`${d}|${half(e)}`)} />
      {x.dirty() ? <button type="button" className="btn btn-sm" disabled={!accept(x.v)} onClick={() => void x.commit()}>Save deadline</button> : d ? <button type="button" className="btn btn-sm btn-ghost" onClick={() => { x.set('|'); void x.commit() }}>No deadline</button> : null}
    </div>
    <DraftNote d={x} say={v => { const [a, b] = v.split('|'); return a ? `${formatDate(a)}${b ? `, ${formatTime(zoned(a, b, tz), tz)}` : ''}` : '' }} />
  </>
}
