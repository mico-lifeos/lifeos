// The wall's clockwork: carries the light from one scene to the next, keeps to what the computer can hold, and stands still when asked.
import { calm, storedLook, themeOf } from '../app/prefs'
import { THEMES, wallLimit, type ThemeId } from '../app/themes'
import { DEFAULTS, LEVELS, Wall, lerpable, type Look, type Scene, type State } from './engine'

const lookOf = (id: ThemeId): Look => ({ theme: id, dark: THEMES[id].scheme === 'dark', limit: wallLimit(THEMES[id]), late: THEMES[id].dusk })
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
/** Moves one number towards its goal; true while it is still under way. */
const near = (o: number[], k: number, to: number, a: number) => { const d = to - o[k]; if (Math.abs(d) < .002 * Math.max(1, Math.abs(to))) { o[k] = to; return false } o[k] += d * a; return true }

let host: HTMLElement | null = null, canvas: HTMLCanvasElement | null = null, wall: Wall | null = null, look: Look | null = null, shown: ThemeId | null = null
let goal: Scene | null = null, frame = 0, last = 0, drawn = 0, pictures = 0, checked = 0, tired = false, instant = true, pace = 120, slow = 0
const cur = { nums: lerpable.map(k => DEFAULTS[k]) as number[], axis: 0 as 0 | 1, time: 60, windows: [] as number[][], slats: new Map<string, number[]>(), open: new Map<string, number[]>(), hand: [0, 0] as [number, number] }
let handGoal: [number, number] = [0, 0]

const root = () => document.documentElement
const resting = () => calm() || tired || root().dataset.backdrop !== 'moving'
const size = (): [number, number] => [canvas!.clientWidth || innerWidth, canvas!.clientHeight || innerHeight]
const state = (): State => ({ ...Object.fromEntries(lerpable.map((k, i) => [k, cur.nums[i]])) as unknown as State, axis: cur.axis, time: cur.time, fade: 1, hand: cur.hand, windows: cur.windows, slats: [...cur.slats.values()], open: [...cur.open.values()] })
const paint = () => { const s = size(); wall!.draw(look!, state(), s, devicePixelRatio || 1, s[0] < 760 ? .62 : clamp(s[0] / 1440, .8, 1.25)) }
const asked = () => { if (!frame && !document.hidden) frame = requestAnimationFrame(tick) }
const fail = (e: unknown) => { console.warn('Plain background in use:', e instanceof Error ? e.message : e); wall = null; root().dataset.flat = '' }

function tick(t: number) {
  frame = 0; if (!wall || !canvas || !look || !goal || wall.lost) return
  try { if (!wall.ready(look.theme)) { asked(); return } } catch (e) { fail(e); return }
  const rest = resting(), dt = Math.min(64, t - last)
  if (!instant && !slow && !rest && t - drawn < 38) { asked(); return } // nothing travels: 24 pictures a second are enough for a slow material
  last = t; const a = instant || calm() || tired ? 1 : 1 - Math.exp(-dt / pace); instant = false
  const g = goal; let busy = false
  lerpable.forEach((k, i) => { const to = g[k] ?? DEFAULTS[k]; if (k === 'src' && cur.nums[lerpable.indexOf('lamp')] < .01) cur.nums[i] = to; else busy = near(cur.nums, i, to, a) || busy })
  g.windows.forEach((w, i) => { const c = (cur.windows[i] ??= [...w]); for (let k = 0; k < 4; k++) busy = near(c, k, w[k], a) || busy }); cur.windows.length = g.windows.length
  const slats = new Map(g.slats)
  for (const [k, w] of slats) { const c = cur.slats.get(k) ?? [w[0], w[1], w[2], 0]; cur.slats.set(k, c); for (let i = 0; i < 4; i++) busy = near(c, i, w[i], a) || busy }
  for (const [k, c] of cur.slats) if (!slats.has(k)) { if (near(c, 3, 0, a)) busy = true; else cur.slats.delete(k) }
  const open = new Map(g.open ?? [])
  for (const [k, w] of open) { const c = cur.open.get(k) ?? [...w]; cur.open.set(k, c); c[5] = w[5]; for (let i = 0; i < 5; i++) busy = near(c, i, w[i], a) || busy }
  for (const k of cur.open.keys()) if (!open.has(k)) cur.open.delete(k)
  const b = rest ? 1 : 1 - Math.exp(-dt / 700); for (const k of [0, 1] as const) near(cur.hand, k, rest ? 0 : handGoal[k], b)
  slow = busy ? 1 : 0; if (!rest && !g.still) cur.time += dt / 1000
  drawn = t; pictures++
  // The chip is asked now and then how long a picture takes. Too long: draw less finely, and in the end stand still, so that the page stays quick.
  if (!tired && (pictures === 4 || (pictures > 4 && t - checked > 20000))) {
    checked = t; const ms = wall.time(paint)
    if (ms > 14) { if (wall.level < LEVELS.length - 1) { wall.level++; pictures = 1 } else tired = true }
  } else paint()
  if (shown !== look.theme) { shown = look.theme; wall.forget(shown); canvas.dataset.on = ''; root().dataset.wall = shown }
  if (busy || (!rest && !g.still) || pictures < (wall?.soft ? 2 : 5)) asked()
}

/** Follows the chosen theme and background. The canvas goes dark, the material changes behind it, and it comes back. */
function change() {
  const l = storedLook(), id = themeOf(l)
  if (l.backdrop === 'plain') { if (wall) { wall.free(); wall = null; canvas!.remove(); canvas = sheet() } delete root().dataset.wall; root().dataset.flat = ''; shown = null; return }
  if (!canvas) return
  if (!wall) { wall = Wall.on(canvas); if (!wall) { root().dataset.flat = ''; return } delete root().dataset.flat; pictures = 0; tired = wall.soft; watch(canvas) }
  if (look?.theme === id && shown === id) { asked(); return }
  const next = lookOf(id); try { wall.ready(id) } catch (e) { fail(e); return }
  if (shown && !calm()) { delete canvas.dataset.on; setTimeout(() => { look = next; instant = true; asked() }, 180) } else { look = next; instant = true; asked() }
}
/** A drawing context cannot be given back, so every start gets its own canvas. */
const sheet = () => host!.appendChild(document.createElement('canvas'))
const watch = (c: HTMLCanvasElement) => {
  // Only for its own canvas: the event of a canvas that was just given up arrives after the next one has started.
  c.addEventListener('webglcontextlost', e => { if (c !== canvas || !wall) return; e.preventDefault(); wall.lost = true })
  c.addEventListener('webglcontextrestored', () => { if (c !== canvas || !wall) return; try { wall.build(); shown = null; instant = true; asked() } catch (e) { fail(e) } })
}

export const light = {
  mount(at: HTMLElement) {
    host = at; canvas = sheet(); change()
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse' && !resting()) { handGoal = [(.5 - e.clientY / innerHeight) * .12, (e.clientX / innerWidth - .5) * .38]; asked() } }
    const again = () => { last = performance.now(); instant = true; asked() }, off = new AbortController(), o = { signal: off.signal, passive: true }
    addEventListener('lifeos:look', change, o); addEventListener('pointermove', move, o); addEventListener('resize', again, o); document.addEventListener('visibilitychange', again, o)
    return () => { off.abort(); cancelAnimationFrame(frame); frame = 0; wall?.free(); canvas?.remove(); wall = canvas = host = null; shown = null; look = null }
  },
  set(g: Scene) {
    if ((g.axis ?? 0) !== cur.axis) { cur.axis = g.axis ?? 0; instant = true; cur.windows = []; cur.slats.clear(); cur.open.clear() }
    if (g.windows.length !== cur.windows.length) { cur.windows = []; if (!g.sweep) cur.slats.clear() }
    goal = g; if (g.now) { instant = true; pace = 120 }
    asked()
  },
  /** The first look at the day: one blind over the window goes down out of sight, so the light comes in from now towards the evening. */
  open() {
    if (!goal || calm()) return
    const g = goal; cur.nums = lerpable.map(k => g[k] ?? DEFAULTS[k]); cur.windows = g.windows.map(w => [...w]); for (const [k, w] of g.slats) cur.slats.set(k, [w[0], w[1], w[2], 0])
    goal = { ...g, slats: [...g.slats, ...g.windows.map((w, i) => { cur.slats.set(`shut${i}`, [w[0], w[1] - 60, w[2] + 60, 1]); return [`shut${i}`, [w[0], w[2] + 60, w[2] + 60, 1]] as Scene['slats'][number] })] }
    instant = false; pace = 260; setTimeout(() => (pace = 120), 1500); asked()
  },
  /** A picture takes long here, so only the ones that stay are worth drawing. */
  get tired() { return tired },
  /** For the readability test: darkest and brightest luminance behind a part of the page. */
  range: (rect: [number, number, number, number]) => (wall && look ? wall.range(paint, rect, size()[0]) : null),
}
