// The clockwork of the grade instrument. It carries the borders, the blade and the highlight to where they belong, and writes the same
// numbers on the page (--a --b --c --t, percent), so the blocks, their values and the handle move as one, with or without a graphics chip.
import { calm, storedLook, themeOf } from '../app/prefs'
import type { ThemeId } from '../app/themes'
import { LEVELS, Wall } from './engine'
import { drawGauge, picture, type Points } from './gauge'

const NAMES = ['--a', '--b', '--c', '--t']

/** `host` is as wide as the hundred points, `stage` holds the picture and stands out over it on all sides. */
export function meter(host: HTMLElement, stage: HTMLElement) {
  const cur = [0, 0, 0, 0, 0, 0, 0, 0, 0], off = new AbortController(), o = { signal: off.signal, passive: true } // four borders, four lights, out of reach
  let goal: Points | null = null, canvas: HTMLCanvasElement | null = null, wall: Wall | null = null, id: ThemeId = 'copper'
  let frame = 0, last = 0, drawn = 0, run = 12, seen = false, pace = 150, tired = false, pictures = 0

  const resting = () => calm() || tired || document.documentElement.dataset.backdrop !== 'moving'
  const asked = () => { if (!frame && seen && !document.hidden) frame = requestAnimationFrame(tick) }
  const write = () => NAMES.forEach((n, i) => host.style.setProperty(n, String(Math.round(cur[i] * 1e4) / 100)))
  const to = () => [...goal!.at, ...[0, 1, 2, 3].map(i => (goal!.lit === i ? 1 : 0)), goal!.over ? 1 : 0]
  const paint = () => drawGauge(wall!, id, cur.slice(0, 4), cur.slice(4, 8), cur[8], 60 + run * .4, run, [canvas!.clientWidth, canvas!.clientHeight], devicePixelRatio || 1, (canvas!.clientWidth - host.clientWidth) / 2)

  function tick(t: number) {
    frame = 0; if (!goal) return
    const dt = Math.min(64, t - last), jump = calm() || tired, a = jump ? 1 : 1 - Math.exp(-dt / pace), quick = jump ? 1 : 1 - Math.exp(-dt / 70); last = t
    let busy = false
    to().forEach((v, i) => { const d = v - cur[i]; if (Math.abs(d) < .0004) cur[i] = v; else { cur[i] += d * (i < 4 ? a : quick); busy = true } })
    write()
    if (wall && !wall.lost) {
      try {
        if (!wall.ready(id)) { asked(); return } // still being built: the plain blocks stand in
        if (busy || pictures < (wall.soft ? 2 : 5) || t - drawn > 38) { // 24 pictures a second are enough when nothing travels
          run += resting() ? 0 : Math.min(.1, (t - drawn) / 1000); drawn = t; pictures++
          if (pictures === 4 && !tired) { const ms = wall.time(paint); if (ms > 14) { if (wall.level < LEVELS.length - 1) { wall.level++; pictures = 1 } else tired = true } } else paint()
          if (pictures === 2) { wall.forget(id); host.dataset.on = '' }
        }
      } catch (e) { console.warn('Plain blocks in use:', e instanceof Error ? e.message : e); stop() }
    }
    if (busy || (wall && !wall.lost && (pictures < (wall.soft ? 2 : 5) || !resting()))) asked()
  }
  function stop() { delete host.dataset.on; wall?.free(); canvas?.remove(); wall = canvas = null }
  function start() {
    const look = storedLook(), next = themeOf(look)
    if (look.backdrop === 'plain') { stop(); return }
    if (next !== id || !wall) delete host.dataset.on
    id = next; pictures = 0
    if (!wall) {
      const c = stage.appendChild(document.createElement('canvas')); canvas = c
      wall = Wall.on(c, picture); if (!wall) { c.remove(); canvas = null; return } tired = wall.soft
      c.addEventListener('webglcontextlost', e => { if (c !== canvas || !wall) return; e.preventDefault(); wall.lost = true; delete host.dataset.on })
      c.addEventListener('webglcontextrestored', () => { if (c !== canvas || !wall) return; try { wall.build(); pictures = 0; asked() } catch { stop() } })
    }
    asked()
  }
  const eye = new IntersectionObserver(x => { seen = x[x.length - 1].isIntersecting; last = performance.now(); asked() }), rule = new ResizeObserver(() => { pictures = Math.min(pictures, 3); asked() })
  eye.observe(host); rule.observe(host); start()
  addEventListener('lifeos:look', start, o); document.addEventListener('visibilitychange', () => { last = performance.now(); asked() }, o)

  return {
    /** `quick`: the hand is on the blade. */
    set(p: Points, quick = false) { if (!goal) last = performance.now(); else pace = quick ? 55 : 150; goal = p; if (calm() || !seen) { if (calm()) to().forEach((v, i) => { cur[i] = v }); write() } asked() },
    free() { off.abort(); eye.disconnect(); rule.disconnect(); cancelAnimationFrame(frame); stop() },
  }
}
