import { useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export interface Toast { id: number; message: string; tone?: 'info' | 'error'; action?: { label: string; run: () => void }; undo?: () => void; duration?: number }
let toasts: Toast[] = []
let seq = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach(s => s())

// Every message that offers Undo is remembered, so Ctrl/⌘ Z works after the message has gone.
const past: { id: number; run: () => void }[] = []
const undoOf = (t: Omit<Toast, 'id'>) => t.undo ?? (t.action?.label === 'Undo' ? t.action.run : undefined)
const forget = (id: number) => { const i = past.findIndex(p => p.id === id); if (i >= 0) past.splice(i, 1) }
export function undoLast() {
  const last = past.pop()
  if (!last) return void toast({ message: 'Nothing to undo.' })
  dismiss(last.id); last.run(); toast({ message: 'Undone' })
}

const timers = new Map<number, { left: number; at: number; timer: ReturnType<typeof setTimeout> | undefined }>()
const run = (id: number, ms: number) => timers.set(id, { left: ms, at: Date.now(), timer: setTimeout(() => dismiss(id), ms) })
/** A message waits while it is pointed at or holds the keyboard. */
const hold = () => { for (const t of timers.values()) if (t.timer) { clearTimeout(t.timer); t.timer = undefined; t.left -= Date.now() - t.at } }
const go = () => { for (const [id, t] of timers) if (!t.timer) run(id, Math.max(2500, t.left)) }

export function toast(t: Omit<Toast, 'id'>) {
  const id = ++seq, undo = undoOf(t)
  for (const old of toasts.slice(0, -1)) { const x = timers.get(old.id); clearTimeout(x?.timer); timers.delete(old.id) }
  toasts = [...toasts.slice(-1), { ...t, id }]
  if (undo) { past.push({ id, run: undo }); if (past.length > 30) past.shift() }
  emit()
  const ms = t.duration ?? (t.tone === 'error' ? 8000 : undo || t.action ? 7000 : 3500)
  if (ms > 0) run(id, ms)
  return id
}
export function dismiss(id: number) { clearTimeout(timers.get(id)?.timer); timers.delete(id); toasts = toasts.filter(t => t.id !== id); emit() }
export const clearToasts = () => { for (const t of timers.values()) clearTimeout(t.timer); timers.clear(); past.length = 0; toasts = []; emit() }

// Toasts render inside the topmost open modal dialog (the rest of the page is inert while a modal is open),
// so toast actions such as Undo or "Apply my edit" stay usable.
let hosts: HTMLElement[] = []
export function registerToastHost(el: HTMLElement) {
  hosts = [...hosts, el]; emit()
  return () => { hosts = hosts.filter(h => h !== el); emit() }
}

export function Toaster() {
  const list = useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => toasts)
  const host = useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb) }, () => hosts.at(-1) ?? document.body)
  return createPortal(
    <div className="toasts" aria-live="polite" aria-atomic="false" onPointerEnter={hold} onPointerLeave={go} onFocus={hold} onBlur={go}>
      {list.map(t => (
        <div key={t.id} className={`toast ${t.tone === 'error' ? 'error' : ''}`} role={t.tone === 'error' ? 'alert' : 'status'}>
          <p>{t.message}</p>
          {t.action && <button onClick={() => { forget(t.id); dismiss(t.id); t.action!.run() }}>{t.action.label}</button>}
          {t.undo && <button onClick={() => { forget(t.id); dismiss(t.id); t.undo!() }}>Undo</button>}
          <button className="x" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={16} /></button>
        </div>
      ))}
    </div>, host)
}
