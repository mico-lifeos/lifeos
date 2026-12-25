// The open task. Every field saves on its own, and the day beside it stays usable.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { useWorld } from '../app/world'
import { EASE, anim } from '../app/motion'
import { href } from '../app/router'
import { useSettings, useTables, useWrite } from '../data/store'
import { clock, clockRange, dayIn, diffDays, formatDate, formatTime, isISODate, localTime, minutesLabel, zoned } from '../domain/dates'
import { itemsOn } from '../domain/calendar'
import { busySlots, freeSlots, windowFor } from '../domain/plan'
import { dueDay, safeUrl } from '../domain/tasks'
import { PRIORITY_LABEL, type Priority, type Task } from '../domain/types'
import type { TaskView } from '../domain/view'
import { DateField, TimeField } from '../ui/ui'
import { PHONE, useMedia } from '../ui/useMedia'
import { useTaskActions } from './actions'
import { DraftNote } from './DraftNote'
import { closePanel, editTask, panelOpener, usePanel } from './editors'
import { useFocus } from './Focus'
import { OutsidePart } from './Outside'
import { keepText, keptText, useDraft } from './useDraft'
import { Pipeline } from './Pipeline'

/** The open task, written on the wall where the page's sentence was. The day beside it stays in reach, so a task can go straight to a time. */
export function TaskSheet() {
  const id = usePanel(), { v, ready } = useWorld(), phone = useMedia(PHONE)
  const t = id ? v.task(id) : null, el = useRef<HTMLDivElement>(null), at = useRef(0)
  useLayoutEffect(() => { // before the browser paints, so nothing flashes behind it
    if (!t) return
    const root = document.documentElement
    at.current = scrollY; root.dataset.open = ''
    el.current?.focus({ preventScroll: true }); if (matchMedia(PHONE).matches) scrollTo(0, 0)
    el.current?.querySelectorAll(':scope > *').forEach((x, n) => anim(x, [{ opacity: 0, transform: matchMedia(PHONE).matches ? 'translateY(14px)' : 'translateX(-22px)' }, { opacity: 1, transform: 'none' }], { ms: 280, ease: EASE.sheet, delay: Math.min(n, 7) * 26 }))
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open], .pop, .panel')) closePanel() }
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('keydown', onKey); delete root.dataset.open
      if (matchMedia(PHONE).matches) scrollTo(0, at.current)
      const from = panelOpener.el?.isConnected ? panelOpener.el : document.querySelector<HTMLElement>(`main [data-row="${CSS.escape(id!)}"]`)
      from?.focus({ preventScroll: true })
    }
  }, [t?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (id && ready && !t) closePanel() }, [id, ready, t]) // deleted here or elsewhere
  if (!t) return null
  return <div className="sheet" ref={el} role={phone ? 'main' : 'complementary'} tabIndex={-1} aria-label={t.title}><Body key={t.id} t={t} /></div>
}

function Body({ t }: { t: TaskView }) {
  const { v } = useWorld(), { D0: d0, now, tz } = v, raw = t.raw
  const { data } = useTables('tasks', 'academic_requirements'), settings = useSettings()
  const write = useWrite(), actions = useTaskActions(), focus = useFocus()
  const stepKey = `task:${t.id}:step`
  const [step, typeStep] = useState(() => keptText(stepKey)?.v ?? '')
  const setStep = (x: string) => { typeStep(x); keepText(stepKey, x.trim() ? { v: x, base: '' } : null) }
  const save = (p: Partial<Task>) => write.update('tasks', t.id, p, { quiet: true })
  const req = data.academic_requirements.find(r => r.task_id === t.id), steps = data.tasks.filter(x => x.parent_id === t.id).sort((a, b) => a.sort_order - b.sort_order)
  const placed = t.placed && t.placed >= d0 && t.start !== null, day = placed ? t.placed : t.day, on = day ?? d0, at = placed ? t.start : null
  const week = useMemo(() => v.outlook(7).days, [v])
  const times = useMemo(() => {
    const items = itemsOn(v.items(on, on), on).filter(i => i.sourceId !== t.id), win = windowFor(on, now, tz, settings), busy = busySlots(items, on, win), all = freeSlots(busy, win)
    const whole = all.filter(s => s.end - s.start >= t.minutes), free = whole.length ? whole : all.filter(s => s.end - s.start >= Math.min(t.minutes, 25)) // shorter stretches only when nothing holds all of it
    const steps = new Set<number>(at === null ? [] : [at]); for (let m = Math.ceil(win.start / 30) * 30; m < win.end; m += 30) steps.add(m)
    const clash = at === null ? undefined : items.find(i => !i.allDay && !i.free && !i.done && i.kind !== 'deadline' && i.startMin !== undefined && i.endMin !== undefined && i.startMin < at + t.minutes && i.endMin > at)
    return { free: free.slice(0, 5), steps: [...steps].sort((a, b) => a - b).map(m => ({ m, busy: busy.some(b => b.start < m + t.minutes && b.end > m) })), clash }
  }, [v, on, at, t.id, t.minutes, now, tz, settings])

  function setTime(x: string) {
    if (!x) return void actions.place(raw, on, null)
    const [m, most] = x.split('/').map(Number)
    void actions.place(raw, on, m, most)
  }
  async function addStep(e: FormEvent) {
    e.preventDefault()
    if (step.trim() && await write.insert('tasks', [{ title: step.trim().slice(0, 300), parent_id: t.id, sort_order: steps.length + 1, category_id: raw.category_id }])) typeStep(x => { if (x !== step) return x; keepText(stepKey, null); return '' })
  }
  const links = raw.links.map(l => ({ ...l, to: safeUrl(l.url) })).filter(l => l.to), running = focus.running?.task_id === t.id, work = !t.done && !raw.parent_id

  return <>
    <h1 className="vh">{t.title}</h1>
    <div className="sheet-top"><p>{raw.subject_id ? <a className="live" href={href(`/study/${raw.subject_id}`)}><span>{t.area.name}</span></a> : raw.project_id ? <a className="live" href={href(`/tasks?view=project&id=${raw.project_id}`)}><span>{t.area.name}</span></a> : t.area.name || 'Task'}{t.waiting && ', waiting'}{raw.status === 'archived' && ', archived'}</p><button type="button" className="text" onClick={closePanel}>Close</button></div>
    <Text label="Title" value={t.title} max={300} required id={`task:${t.id}:title`} onSave={title => save({ title })} />
    <p className="sheet-line num">{[t.takes, <span key="d" className={t.late ? 'late' : undefined}>{t.dueText}</span>, t.whenText && !t.done && `planned ${t.whenText}`].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && ', '}{x}</span>)}</p>
    <div className="do">
      {work && (running ? <a className="slab" href={href('/focus')}>In focus now</a> : <button type="button" className="slab" onClick={() => void focus.begin(raw)}>Start</button>)}
      <button type="button" className={`slab${t.done ? '' : ' soft'}`} onClick={() => void (running ? focus.finish(raw) : actions.toggle(raw))}>{t.done ? 'Reopen' : 'Done'}</button>
    </div>

    {work && <Part title="Day">
      <div className="daypick" role="group" aria-label="Day to work on it">{week.map(l => { const mine = l.iso === day, total = l.total + (mine ? 0 : t.minutes), over = total > l.capacity
        return <button key={l.iso} type="button" aria-pressed={mine} className={over ? 'over' : undefined} onClick={() => void (mine ? null : actions.moveTo(raw, l.iso))}>
          <span>{l.iso === d0 ? 'Today' : formatDate(l.iso, { weekday: 'short' })}</span> <b className="num">{Number(l.iso.slice(8))}</b><i aria-hidden="true" style={{ '--full': l.capacity ? Math.min(1, total / l.capacity) : Math.min(1, total) } as CSSProperties} />
          <span className="vh">, {minutesLabel(l.total)} of work, room for {minutesLabel(l.capacity)}{over && ', would be over'}</span></button> })}</div>
      <div className="row"><label className="date"><span className="vh">Another day</span><DateField label="Another day" value={day && diffDays(d0, day) > 6 ? day : ''} onSave={d => d && void actions.moveTo(raw, d)} /></label>
        {(raw.focus_date || placed) && <button type="button" className="text" onClick={() => void actions.moveTo(raw, null)}>{t.due ? 'Back to its deadline' : 'No day'}</button>}</div>
      {times.clash && <p className="note warn">Overlaps {times.clash.title}, {clockRange(times.clash.startMin!, times.clash.endMin!)}.</p>}
      {t.due && !t.late && day && day > t.due && <p className="note warn">That is after the deadline.</p>}
    </Part>}
    {work && <div className="pair">
      <label className="field"><span>Time{day ? '' : ' today'}</span><select className="select" value={at === null ? '' : String(at)} onChange={e => setTime(e.target.value)}>
        <option value="">No time</option>
        {times.free.length > 0 && <optgroup label={`Free ${dayIn(on, d0)}`}>{times.free.map(s => <option key={s.start} value={`${s.start}/${s.end - s.start}`}>{clock(s.start)}, {minutesLabel(s.end - s.start)} free</option>)}</optgroup>}
        <optgroup label="Any time">{times.steps.map(s => <option key={s.m} value={s.m}>{clock(s.m)}{s.busy ? ', busy' : ''}</option>)}</optgroup>
      </select></label>
      <div className="field" role="group" aria-label="Length"><span className="field-label">Length</span><div className="stepper"><button type="button" aria-label="15 minutes less" disabled={t.minutes <= 5} onClick={() => void actions.setLength(raw, Math.max(5, Math.ceil(t.minutes / 15) * 15 - 15))}>−</button><output className="num">{raw.estimate_min ? minutesLabel(raw.estimate_min) : `about ${minutesLabel(t.minutes)}`}</output><button type="button" aria-label="15 minutes more" onClick={() => void actions.setLength(raw, Math.floor(t.minutes / 15) * 15 + 15)}>+</button></div></div>
    </div>}

    {!raw.parent_id && <Part title="Steps" note={steps.length ? `${steps.filter(s => s.status === 'completed').length} of ${steps.length}` : undefined}>
      {steps.length > 0 && <ul className="steps">{steps.map(s => <li key={s.id}><label className="check"><input type="checkbox" checked={s.status === 'completed'} onChange={() => void actions.toggle(s)} /><span className={s.status === 'completed' ? 'struck quiet' : undefined}>{s.title}</span></label></li>)}</ul>}
      <form className="add-line" onSubmit={addStep}><input className="input" aria-label="New step" placeholder="Add a step" value={step} onChange={e => setStep(e.target.value)} />{step.trim() && <button className="btn">Add</button>}</form>
    </Part>}
    <Part title="Notes"><Text label="Notes" id={`task:${t.id}:notes`} area value={raw.notes ?? ''} max={20000} onSave={x => save({ notes: x || null })} /></Part>
    {links.length > 0 && <ul className="links">{links.map((l, i) => <li key={i}><a className="text" href={l.to!} target="_blank" rel="noopener noreferrer">{l.label || new URL(l.to!).hostname}</a></li>)}</ul>}
    <OutsidePart t={t} />
    <div className="pair">
      <DueFields t={raw} tz={tz} onSave={save} />
      <label className="field"><span>Priority</span><select className="select" value={raw.priority} onChange={e => void write.update('tasks', raw.id, { priority: Number(e.target.value) as Priority })}>{([0, 1, 2, 3, 4] as Priority[]).map(p => <option key={p} value={p}>{p ? PRIORITY_LABEL[p] : 'None'}</option>)}</select></label>
    </div>
    {raw.kind === 'requirement' && <Part title="Handing in"><Pipeline task={raw} req={req} /></Part>}
    {t.repeat && <p className="quiet">Repeats: {t.repeat.toLowerCase()}.</p>}
    <div className="do"><button type="button" className="text" onClick={() => { closePanel(); editTask(t.id) }}>All fields</button>
      <button type="button" className="text quiet" onClick={async () => { if (await actions.remove([raw])) closePanel() }}>Delete this task</button></div>
  </>
}

const Part = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) =>
  <section className="part" aria-label={title}><h2 className="field-label">{title}{note && <span className="num">, {note}</span>}</h2>{children}</section>

/** Saves when the field is left (or on Enter for one line), and when the panel closes with something typed. */
function Text({ label, id, value, onSave, area, type = 'text', max, required, accept }: { label: string; id: string; value: string; onSave: (v: string) => Promise<unknown>; area?: boolean; type?: string; max?: number; required?: boolean; accept?: (v: string) => boolean }) {
  const d = useDraft({ id, value, save: onSave, accept: accept ?? (required ? v => !!v : undefined) })
  const props = { 'aria-label': label, value: d.v === '?' ? '' : d.v, maxLength: max, onBlur: () => void d.commit(),
    onChange: (e: { target: HTMLInputElement | HTMLTextAreaElement }) => d.set(type === 'number' && e.target.validity.badInput ? '?' : e.target.value) }
  return <>
    {area ? <textarea className="textarea" data-grow rows={3} {...props} />
      : label === 'Title' ? <textarea className="t-title" data-grow rows={1} {...props} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} />
      : <input className="input narrow" type={type} inputMode={type === 'number' ? 'numeric' : undefined} {...props} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} />}
    <DraftNote d={d} />
  </>
}

/** Day and time are one value. A half-typed date is not a date: it is never saved, least of all as "no deadline". */
function DueFields({ t, tz, onSave }: { t: Task; tz: string; onSave: (p: Partial<Task>) => Promise<unknown> }) {
  const was = `${dueDay(t, tz) ?? ''}|${t.due_at ? localTime(t.due_at, tz) : ''}`
  const accept = (v: string) => { const [d, h] = v.split('|'); return d === '' ? h === '' : isISODate(d) && h !== '?' }
  const x = useDraft({ id: `task:${t.id}:due`, value: was, clean: v => v, accept, save: v => { const [d, h] = v.split('|'); return onSave(d && h ? { due_date: null, due_at: zoned(d, h, tz) } : { due_date: d || null, due_at: null }) } })
  const [d, h] = x.v.split('|')
  return <div className="field" role="group" aria-label="Deadline">
    <span className="field-label">Deadline</span>
    <div className="due-fields" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void x.commit() }}>
      <input className="input" type="date" aria-label="Due date" value={d === '?' ? '' : d} onChange={e => x.set(`${e.target.validity.badInput ? '?' : e.target.value}|${h}`)} />
      {d && <TimeField className="input" label="Due time" value={h === '?' ? '' : h} onChange={n => x.set(`${d}|${n}`)} />}
    </div>
    {x.dirty() ? <button type="button" className="btn btn-sm" disabled={!accept(x.v)} onClick={() => void x.commit()}>Save deadline</button> : d ? <button type="button" className="text quiet" onClick={() => { x.set('|'); void x.commit() }}>No deadline</button> : null}
    <DraftNote d={x} say={v => { const [a, b] = v.split('|'); return a ? `${formatDate(a)}${b ? `, ${formatTime(zoned(a, b, tz), tz)}` : ''}` : '' }} />
  </div>
}
