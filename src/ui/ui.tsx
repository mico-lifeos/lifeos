import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import { registerToastHost } from './toast'

/** Native <dialog>: focus trap, Escape and focus return come from the platform. */
// `dirty`: unsaved input asks before closing, so typed text is never silently discarded.
export function Dialog({ open, onClose, title, children, footer, wide, dirty }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean; dirty?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const toastHost = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
    return open && toastHost.current ? registerToastHost(toastHost.current) : undefined
  }, [open])
  const close = () => { if (!dirty || window.confirm('Discard unsaved changes?')) onClose() }
  return (
    <dialog ref={ref} className={`dialog ${wide ? 'wide' : ''}`} aria-labelledby={id}
      onCancel={e => { e.preventDefault(); close() }}>
      {open && <>
        <div className="dialog-head">
          <h2 id={id}>{title}</h2>
          <button type="button" className="icon-btn sm" aria-label="Close" onClick={close}><X size={18} /></button>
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
    <div className="state state-error" role="alert">
      <h3>Couldn’t load your data</h3>
      <p>{error instanceof Error ? error.message : 'Unknown error'}</p>
      {onRetry && <button className="btn" onClick={onRetry}>Try again</button>}
    </div>
  )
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

/** Confirmation for destructive actions. `typed` requires typing a word (large replacements). */
export function confirmTyped(message: string, word: string) {
  return window.prompt(`${message}\n\nType ${word} to confirm.`)?.trim().toUpperCase() === word
}
