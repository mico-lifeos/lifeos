import { useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

export interface Toast { id: number; message: string; tone?: 'info' | 'error'; action?: { label: string; run: () => void }; undo?: () => void; duration?: number }
let toasts: Toast[] = []
let seq = 0
const subs = new Set<() => void>()
const emit = () => subs.forEach(s => s())

export function toast(t: Omit<Toast, 'id'>) {
  const id = ++seq
  toasts = [...toasts.slice(-2), { ...t, id }]
  emit()
  const ms = t.duration ?? (t.tone === 'error' ? 8000 : t.action || t.undo ? 6000 : 3000)
  if (ms > 0) setTimeout(() => dismiss(id), ms)
  return id
}
export function dismiss(id: number) { toasts = toasts.filter(t => t.id !== id); emit() }
export const clearToasts = () => { toasts = []; emit() }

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
    <div className="toasts" aria-live="polite" aria-atomic="false">
      {list.map(t => (
        <div key={t.id} className={`toast ${t.tone === 'error' ? 'error' : ''}`} role={t.tone === 'error' ? 'alert' : 'status'}>
          <p>{t.message}</p>
          {t.action && <button onClick={() => { dismiss(t.id); t.action!.run() }}>{t.action.label}</button>}
          {t.undo && <button onClick={() => { dismiss(t.id); t.undo!() }}>Undo</button>}
          <button className="x" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={16} /></button>
        </div>
      ))}
    </div>, host)
}
