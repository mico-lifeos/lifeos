// Movement explains a change. Nothing waits for it, and calm mode leaves it out.
import { useLayoutEffect, useRef } from 'react'
import { calm } from './prefs'

export const EASE = { out: 'cubic-bezier(.23,1,.32,1)', inout: 'cubic-bezier(.77,0,.175,1)', sheet: 'cubic-bezier(.32,.72,0,1)' }
export const anim = (el: Element | null | undefined, frames: Keyframe[], { ms = 320, ease = EASE.out, delay = 0 } = {}) => (el && !calm() ? el.animate(frames, { duration: ms, easing: ease, delay, fill: 'backwards' }) : null)

let held: AbortController | undefined
/** Goes to a part of the page, with the focus on its headline. It stays there while the parts above are still filling, until someone moves on. */
export function goTo(part: string, slow = true) {
  const el = document.getElementById(part), say = el?.querySelector<HTMLElement>('h1, h2')
  if (!el) return
  held?.abort()
  const mine = held = new AbortController(), end = () => mine.abort(), above = new ResizeObserver(() => el.scrollIntoView({ behavior: slow && !calm() ? 'smooth' : 'instant' })) // runs once by itself at the start
  above.observe(el.parentElement!); mine.signal.addEventListener('abort', () => above.disconnect())
  for (const e of ['wheel', 'touchstart', 'pointerdown', 'keydown']) addEventListener(e, end, { signal: mine.signal, passive: true })
  setTimeout(end, 4000)
  if (say) { say.tabIndex = -1; say.focus({ preventScroll: true }) }
}
/** The part that the address names: there at once when the page opens, gone to when it changes. */
export function usePart(part: string | null, ready = true) {
  const open = useRef(false)
  useLayoutEffect(() => {
    if (!ready) return
    const slow = open.current; open.current = true
    if (part) requestAnimationFrame(() => goTo(part, slow))
  }, [part, ready])
}

/** Work that has just got its time: its shutter closes once, wherever it now stands. */
const arrived = new Set<string>()
export const arrive = (ids: string[]) => { arrived.clear(); ids.forEach(i => arrived.add(i)); setTimeout(() => arrived.clear(), 1500) }
export const hasArrived = (id: string) => arrived.delete(id)

/** A finished task's shutter swings open, and its light comes in. */
export function swing(id: string) {
  const s = document.querySelector<HTMLElement>(`.slat:has([data-row="${CSS.escape(id)}"])`)
  if (!s || calm()) return
  const r = s.getBoundingClientRect(), g = s.cloneNode(true) as HTMLElement
  g.classList.add('leaving'); g.inert = true; g.style.cssText += `;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px`; document.body.append(g)
  g.animate([{ transform: 'perspective(900px) rotateY(0)' }, { transform: 'perspective(900px) rotateY(-88deg)', opacity: .2 }], { duration: 460, easing: EASE.inout }).onfinish = () => g.remove()
}
