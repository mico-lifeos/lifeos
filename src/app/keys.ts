import { useEffect, useRef } from 'react'
import { useWorld } from './world'
import { navigate } from './router'
import { storedLook } from './prefs'
import { addDays } from '../domain/dates'
import { useTaskActions } from '../features/actions'
import { useFocus } from '../features/Focus'
import { openTask } from '../features/editors'
import { undoLast } from '../ui/toast'

const FIELD = 'input:not([type=checkbox], [type=radio], [type=button]), textarea, select, [contenteditable]'
const PLACES = ['/today', '/tasks', '/calendar', '/study', '/review']
/** Single keys for what is done all day. They can be switched off, because someone who speaks to the computer would set them off by accident. */
export function useKeys(o: { page: string; write: (start?: string) => void }) {
  const world = useWorld(), actions = useTaskActions(), focus = useFocus(), live = useRef({ ...o, world, actions, focus })
  live.current = { ...o, world, actions, focus }
  useEffect(() => {
    // A second press in the same place within a blink was meant for what stood there before. A key in between means it was not.
    let was = { t: -1e9, x: 0, y: 0 }
    const key = (e: KeyboardEvent) => {
      was.t = -1e9
      const { write, page, world: { v }, actions, focus } = live.current, el = e.target as HTMLElement, field = !!el.closest(FIELD), ctrl = e.metaKey || e.ctrlKey, k = e.key.toLowerCase()
      if (ctrl && k === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open]')) write(); return }
      if (ctrl && k === 'z' && !e.shiftKey && !field) { if (undoLast()) e.preventDefault(); return }
      if (ctrl || e.altKey || field || document.querySelector('dialog[open]')) return
      if (k === '/') { e.preventDefault(); return write() }
      const row = el.closest<HTMLElement>('[data-main]')
      if ((k === 'arrowdown' || k === 'arrowup') && (row || el === document.body || el.id === 'main')) {
        const all = [...document.querySelectorAll<HTMLElement>('#main [data-main]')].filter(x => x.offsetParent), i = row ? all.indexOf(row) : k === 'arrowdown' ? -1 : 0, next = all[i + (k === 'arrowdown' ? 1 : -1)]
        if (next) { e.preventDefault(); next.focus() }
        return
      }
      if (e.repeat || storedLook().keys === 'off') return
      if (/^[1-5]$/.test(k)) return navigate(PLACES[Number(k) - 1])
      if (k === 'p') return navigate('/today?plan=1')
      const id = el.closest<HTMLElement>('[data-id]')?.dataset.id ?? el.dataset.row ?? (el.closest('.sheet') || page === 'focus' ? new URLSearchParams(location.hash.split('?')[1]).get('task') : null), t = id ? v.task(id) : null
      if (!t || el.closest('button')) return
      const near = document.querySelectorAll<HTMLElement>('#main [data-main]'), at = [...near].findIndex(x => x.dataset.row === t.id)
      const stay = () => requestAnimationFrame(() => { if (document.activeElement === document.body) (document.querySelectorAll<HTMLElement>('#main [data-main]')[at] ?? document.querySelector<HTMLElement>('#main'))?.focus() })
      if (k === 'x') void actions.toggle(t.raw).then(stay)
      else if (k === 't' && !t.done) void actions.moveTo(t.raw, addDays(v.D0, 1)).then(stay)
      else if (k === 's' && !t.done) void focus.begin(t.raw)
      else if (k === 'e') openTask(t.id)
    }
    const press = (e: MouseEvent) => {
      if (!e.detail) return
      if ((e.target as Element).closest('input, select, textarea, label, .stepper, .segmented, [data-again]')) { was.t = -1e9; return }
      if (e.timeStamp - was.t < 400 && Math.hypot(e.clientX - was.x, e.clientY - was.y) < 24) { e.preventDefault(); e.stopPropagation(); return }
      was = { t: e.timeStamp, x: e.clientX, y: e.clientY }
    }
    const over = (e: PointerEvent) => document.documentElement.toggleAttribute('data-touch', e.pointerType === 'touch') // a laptop can have both a mouse and a touch screen
    addEventListener('keydown', key); addEventListener('click', press, true); addEventListener('pointerover', over, true)
    return () => { removeEventListener('keydown', key); removeEventListener('click', press, true); removeEventListener('pointerover', over, true) }
  }, [])
}
