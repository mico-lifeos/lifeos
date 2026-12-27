import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/** A small list that opens under its button. Escape gives the focus back to the button; a press elsewhere only closes it. Put `box` around both. */
export function usePop<T extends HTMLElement = HTMLElement>() {
  const [open, setOpen] = useState(false), box = useRef<T>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; e.stopPropagation(); setOpen(false); box.current?.querySelector<HTMLElement>('[aria-expanded]')?.focus() }
    addEventListener('pointerdown', away); addEventListener('focusin', away); addEventListener('keydown', key, true)
    return () => { removeEventListener('pointerdown', away); removeEventListener('focusin', away); removeEventListener('keydown', key, true) }
  }, [open])
  // Near the edge of the window, or of the hours that scroll, it moves back into view.
  useLayoutEffect(() => {
    const p = open ? box.current?.querySelector<HTMLElement>('.pop') : null
    if (!p || getComputedStyle(p).position === 'static') return
    const r = p.getBoundingClientRect(), x = Math.min(0, document.documentElement.clientWidth - 12 - r.right) || Math.max(0, 12 - r.left), roll = p.closest('.roll')?.getBoundingClientRect()
    const top = Math.max(0, roll?.top ?? 0) + 12, y = Math.max(top - r.top, Math.min(0, Math.min(innerHeight, roll?.bottom ?? innerHeight) - 12 - r.bottom))
    if (x || y) p.style.translate = `${x}px ${y}px`
  }, [open])
  return { open, setOpen, box, close: () => setOpen(false) }
}
