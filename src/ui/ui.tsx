import { Component, useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode, useLayoutEffect } from 'react'
import { Check, X } from 'lucide-react'
import { clock, hhmm, minutesOf, parseClock } from '../domain/dates'
import { registerToastHost } from './toast'

/** Native <dialog>: focus trap, Escape and focus return come from the platform. It slides in beside the page; a short question (`small`) stands in the middle. */
// `dirty`: unsaved input asks before closing, so typed text is never silently discarded.
/** A closed panel gives the focus back to what opened it. When that is gone, like a line that was read or a row that was deleted, the page has it, not nothing. */
const settle = () => requestAnimationFrame(() => { if (document.activeElement === document.body && !document.querySelector('dialog[open]')) document.getElementById('main')?.focus({ preventScroll: true }) })

export function Dialog({ open, onClose, title, children, footer, wide, small, dirty }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean; small?: boolean; dirty?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const toastHost = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      // showModal() focuses the first control, which is Close. Mark the field to type in with data-focus instead.
      d.querySelector<HTMLElement>('[data-focus]')?.focus()
    }
    if (!open && d.open) { d.close(); settle() }
    return open && toastHost.current ? registerToastHost(toastHost.current) : undefined
  }, [open])
  useLayoutEffect(() => { const d = ref.current; return () => { if (d?.open) { d.close(); settle() } } }, []) // closing, not only removing, returns the focus
  const close = async () => { if (!dirty || await confirmDiscard()) onClose() }
  return (
    <dialog ref={ref} className={`dialog ${wide ? 'wide' : small ? 'ask-box' : ''}`} aria-labelledby={id}
      onCancel={e => { if (e.target !== ref.current) return; e.preventDefault(); void close() }}>
      {open && <>
        <div className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={() => void close()}><X size={20} aria-hidden="true" /></button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </>}
      <div ref={toastHost} />
    </dialog>
  )
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`field ${className ?? ''}`}>
      <span>{label}</span>
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="err" role="alert">{error}</span>}
    </label>
  )
}

export function Loading({ label = 'Loading' }: { label?: string }) {
  return <div className="state compact" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" />{label}…</div>
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="state compact"><h3>{title}</h3>{children && <p>{children}</p>}{action}</div>
}
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="page" role="alert">
      <h1 className="mid">Your records could not be read.</h1>
      <p className="lead">{error instanceof Error ? error.message : 'The reason is not known.'}</p>
      {onRetry && <div className="do"><button type="button" className="slab" onClick={onRetry}>Try again</button></div>}
    </div>
  )
}

export function Broken({ error, onRetry }: { error: Error; onRetry: () => void }) {
  return (
    <div className="page" role="alert">
      <h1 className="mid">This page could not be shown.</h1>
      <p className="lead">A record here may be damaged. Your data has not been changed, and a backup can still be saved.</p>
      <p className="hint">{error.message}</p>
      <div className="do"><button type="button" className="slab" onClick={onRetry}>Try again</button><a className="slab soft" href="#/settings?part=data">Back up in Settings</a></div>
    </div>
  )
}

/** Keeps one broken page (or one damaged record) from blanking the whole app. Navigation, capture and backup keep working. */
export class Boundary extends Component<{ children: ReactNode; fallback?: (e: Error) => ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  render() {
    if (!this.state.error) return this.props.children
    if (this.props.fallback) return this.props.fallback(this.state.error)
    // Pages load on demand. After a release the old files are gone, and offline they cannot be fetched; trying again keeps the same failure, a reload does not.
    if (/dynamically imported module|module script failed|preload css/i.test(this.state.error.message)) return (
      <div className="page" role="alert">
        <h1 className="mid">This page could not be loaded.</h1>
        <p className="lead">The connection dropped, or LifeOS was updated since you opened it. Your data is safe.</p>
        <div className="do"><button type="button" className="slab" onClick={() => location.reload()}>Reload LifeOS</button><a className="slab soft" href="#/today">Back to Today</a></div>
      </div>
    )
    return <Broken error={this.state.error} onRetry={() => this.setState({ error: null })} />
  }
}

/** State that starts as `value` and follows it. Set while drawing: an effect would run after the first paint and wipe what was typed before it. */
export function useFollow<T>(value: T, also?: () => void) {
  const [v, setV] = useState(value), [from, setFrom] = useState(value)
  if (!Object.is(from, value)) { setFrom(value); setV(value); also?.() }
  return [v, setV] as const
}

/** A value that is changed where it stands: it saves with Enter or when it is left, and Escape brings the old one back. `onSave` answers with the reason when a value will not do. */
export function Cell({ value, label, onSave, className = 'input', ...more }: { value: string; label: string; onSave: (v: string) => string | void } & Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'onBlur' | 'onKeyDown'>) {
  const [bad, setBad] = useState(''), [v, setV] = useFollow(value, () => setBad('')), id = useId()
  const save = () => { const next = v.trim(); setBad((next !== value && onSave(next)) || ''); if (next === value) setV(value) }
  return <>
    <input {...more} className={className} aria-label={label} aria-invalid={!!bad || undefined} aria-describedby={bad ? id : undefined} value={v} onChange={e => { setV(e.target.value); setBad('') }} onBlur={save}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save() } else if (e.key === 'Escape' && v !== value) { e.preventDefault(); e.stopPropagation(); setV(value); setBad('') } }} />
    {bad && <span className="err" id={id} role="alert">{bad}</span>}
  </>
}

/** A date that saves when the field is left: browsers report half-typed dates as real ones. */
export function DateField({ label, value, onSave }: { label: string; value: string; onSave: (d: string) => unknown }) {
  const [v, setV] = useFollow(value)
  return <input className="input narrow" type="date" aria-label={label} value={v} onChange={e => setV(e.target.value)} onBlur={() => { if (v !== value) onSave(v) }} />
}

/** A time of day, always with AM or PM, whatever clock the device uses. Gives 'HH:mm', '' when empty and '?' while it is not a time yet. */
export function TimeField({ value, onChange, label, id, required, className = 'input narrow', onLeave }: { value: string; onChange: (v: string) => void; label?: string; id?: string; required?: boolean; className?: string; onLeave?: () => void }) {
  const said = (v: string) => (/^\d\d:\d\d$/.test(v) ? clock(minutesOf(v)) : ''), hints = useId(), wrong = useId()
  const [text, setText] = useState(() => said(value)), [bad, setBad] = useState(false), typing = useRef(false)
  useEffect(() => { if (!typing.current && value !== '?') setText(said(value)) }, [value])
  return <>
    <input id={id} className={className} type="text" autoComplete="off" placeholder="like 9:30 AM" list={hints} aria-label={label} aria-required={required || undefined} aria-invalid={bad || undefined} aria-describedby={bad ? wrong : undefined} value={text}
      onChange={e => { typing.current = true; setText(e.target.value); setBad(false); const m = parseClock(e.target.value); onChange(!e.target.value.trim() ? '' : m === null ? '?' : hhmm(m)) }}
      onBlur={() => { typing.current = false; const m = parseClock(text); if (m !== null) setText(clock(m)); setBad(!!text.trim() && m === null); onLeave?.() }} />
    <datalist id={hints}>{Array.from({ length: 34 }, (_, i) => <option key={i} value={clock(360 + i * 30)} />)}</datalist>
    {bad && <span className="err" id={wrong} role="alert">Write a time like 9:30 AM.</span>}
  </>
}

export function CheckButton({ checked, onChange, label, priority = 0 }: { checked: boolean; onChange: () => void; label: string; priority?: number }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} className={`checkbox p${priority}`}
      onClick={e => { e.stopPropagation(); onChange() }}>
      <Check size={14} strokeWidth={3} aria-hidden="true" />
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  )
}

export function Card({ title, count, actions, children, className, id }: { title?: string; count?: number | string; actions?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  const hid = useId()
  return (
    <section className={`card ${className ?? ''}`} aria-labelledby={title ? hid : undefined} id={id}>
      {title && <div className="card-head"><h2 id={hid}>{title}</h2>{count !== undefined && <span className="count">{count}</span>}{actions && <div className="actions">{actions}</div>}</div>}
      {children}
    </section>
  )
}

export function Progress({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)))
  return <div className="progress" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label}><span style={{ width: `${v}%` }} /></div>
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div><h1>{title}</h1>{sub && <p className="sub">{sub}</p>}</div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  )
}

// ---------------------------------------------------------------- confirmation
// In-app instead of window.confirm(): that is blocked inside a Claude artifact (it always answers no) and cannot be styled or described.
interface Question { title: string; body?: string; confirm: string; danger?: boolean; /** A word to type before a large replacement. */ typed?: string }
let question: (Question & { answer: (yes: boolean) => void }) | null = null
const questionSubs = new Set<() => void>()
const setQuestion = (q: typeof question) => { question = q; questionSubs.forEach(f => f()) }
export function ask(q: Question): Promise<boolean> {
  question?.answer(false)
  return new Promise(resolve => setQuestion({ ...q, answer: yes => { setQuestion(null); resolve(yes) } }))
}
export const confirmDiscard = () => ask({ title: 'Discard unsaved changes?', body: 'What you typed here has not been saved.', confirm: 'Discard', danger: true })

export function ConfirmHost() {
  const q = useSyncExternalStore(cb => { questionSubs.add(cb); return () => questionSubs.delete(cb) }, () => question)
  const [typed, setTyped] = useState('')
  useFollow(q, () => setTyped(''))
  if (!q) return null
  const ready = !q.typed || typed.trim().toUpperCase() === q.typed
  return (
    <Dialog small open onClose={() => q.answer(false)} title={q.title} footer={<>
      <button type="button" className="btn" data-focus={(q.danger && !q.typed) || undefined} onClick={() => q.answer(false)}>Cancel</button>
      <button type="submit" form="confirm-form" className={`btn ${q.danger ? 'btn-danger' : 'btn-primary'}`} data-focus={(!q.danger) || undefined} disabled={!ready}>{q.confirm}</button>
    </>}>
      <form id="confirm-form" style={{ display: 'grid', gap: 16 }} onSubmit={e => { e.preventDefault(); if (ready) q.answer(true) }}>
        {q.body && <p>{q.body}</p>}
        {q.typed && <Field label={`Type ${q.typed} to confirm`}><input className="input" data-focus autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} /></Field>}
      </form>
    </Dialog>
  )
}
