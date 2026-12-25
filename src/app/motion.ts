// Movement explains a change. Nothing waits for it, and calm mode leaves it out.
import { calm } from './prefs'

export const EASE = { out: 'cubic-bezier(.23,1,.32,1)', inout: 'cubic-bezier(.77,0,.175,1)', sheet: 'cubic-bezier(.32,.72,0,1)' }
export const anim = (el: Element | null | undefined, frames: Keyframe[], { ms = 320, ease = EASE.out, delay = 0 } = {}) => (el && !calm() ? el.animate(frames, { duration: ms, easing: ease, delay, fill: 'backwards' }) : null)

/** Goes to a part of the page, with the focus on its headline. */
export function goTo(part: string) {
  const el = document.getElementById(part), say = el?.querySelector<HTMLElement>('h1, h2')
  el?.scrollIntoView({ behavior: calm() ? 'instant' : 'smooth' })
  if (say) { say.tabIndex = -1; say.focus({ preventScroll: true }) }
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
