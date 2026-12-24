// A text field that saves by itself and never loses what was typed: not when saving fails, the page is left or reloaded, or the same
// field changes on another device. Unsaved text is kept for this tab only and is cleared once saved or on sign-out.
import { useEffect, useRef, useState } from 'react'
import { session } from '../platform'
import { toast } from '../ui/toast'

const KEY = 'lifeos.unsaved'
interface Kept { v: string; base: string }
const all = (): Record<string, Kept> => { try { return JSON.parse(session.get(KEY) ?? '{}') as Record<string, Kept> } catch { return {} } }
export const keptText = (id: string): Kept | undefined => all()[id]
export function keepText(id: string, k: Kept | null) {
  const a = all()
  if (k) a[id] = k; else delete a[id]
  session.set(KEY, Object.keys(a).length ? JSON.stringify(a) : null)
}
export const unsavedTexts = () => Object.keys(all()).length
export const dropTexts = () => session.set(KEY, null)
addEventListener('beforeunload', e => { if (unsavedTexts()) e.preventDefault() })

interface Options {
  /** Names the field across the app, for example `note:<id>:body`. */
  id: string
  /** What is stored now. */
  value: string
  /** Resolves to something truthy once the server has it. */
  save: (v: string) => Promise<unknown>
  /** The form that is saved and compared. */
  clean?: (v: string) => string
  /** Text that may be saved; anything else is put back when the field is left. */
  accept?: (v: string) => boolean
  /** Save this long after the last key. Without it, only `commit` saves. */
  wait?: number
}

export function useDraft({ id, value, save, clean = s => s.trim(), accept = () => true, wait }: Options) {
  const [, setTick] = useState(0)
  const ref = useRef<{ v: string; base: string; sent: string | null; failed: boolean; alive: boolean; value: string; save: Options['save']; flight: Promise<void> | null }>(null!)
  if (!ref.current) { const k = keptText(id); ref.current = { v: k?.v ?? value, base: k?.base ?? clean(value), sent: null, failed: !!k, alive: true, value, save, flight: null } }
  const x = ref.current
  x.value = value; x.save = save
  const redraw = () => { if (x.alive) setTick(n => n + 1) }
  const dirty = () => clean(x.v) !== x.base
  /** Changed elsewhere since this text was started, and neither what we typed nor what we are sending. */
  const changed = () => dirty() && ![x.base, clean(x.v), x.sent].includes(clean(x.value))
  if (!dirty() && x.sent === null && clean(value) !== x.base) { x.v = value; x.base = clean(value) } // nothing typed: follow the record

  const keep = () => keepText(id, dirty() ? { v: x.v, base: x.base } : null)
  const set = (v: string) => { x.v = v; keep(); redraw() }
  const reset = () => { x.v = x.value; x.base = clean(x.value); x.failed = false; keep(); redraw() }
  /** Saves what is typed. While a save is under way, resolves with it. */
  function commit(): Promise<void> {
    if (x.flight) return x.flight
    if (!dirty() || changed()) return Promise.resolve()
    const next = clean(x.v)
    if (!accept(next)) { reset(); return Promise.resolve() }
    return x.flight = send(next)
  }
  async function send(next: string): Promise<void> {
    x.sent = next; redraw()
    const ok = await x.save(next)
    x.sent = null; x.flight = null; x.failed = !ok
    if (ok) x.base = next
    keep(); redraw()
    if (ok && dirty() && (!x.alive || wait !== undefined)) return commit() // typed on while it was being saved
    if (!ok && !x.alive) toast({ tone: 'error', message: 'Not saved. Your text is kept in this tab: open it again to go on.' })
  }
  const keepMine = () => { x.base = clean(x.value); keep(); void commit() }

  useEffect(() => { if (wait === undefined) return; const t = setTimeout(() => void commit(), wait); return () => clearTimeout(t) }, [x.v, wait]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // try again on its own once something can have changed
    if (!x.failed) return
    const again = () => void commit(), t = setInterval(again, 15_000), soon = setTimeout(again, 1500) // soon: another field of the record had changed, which is in by now
    addEventListener('online', again)
    return () => { clearInterval(t); clearTimeout(soon); removeEventListener('online', again) }
  }, [x.failed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    x.alive = true
    const now = () => void commit()
    addEventListener('pagehide', now); addEventListener('lifeos:flush', now)
    return () => { x.alive = false; removeEventListener('pagehide', now); removeEventListener('lifeos:flush', now); now() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return { v: x.v, set, commit, reset, keepMine, dirty, failed: x.failed && dirty(), theirs: changed() ? x.value : null }
}
export type Draft = ReturnType<typeof useDraft>
