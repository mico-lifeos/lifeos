// Tells the wall where the day is free. It measures what the page shows (the day window, its appointments, the calendar's days)
// and turns that into windows, shutters and light, so the backdrop always says the same as the words.
import { useEffect, useRef } from 'react'
import type { Scene } from '../light/engine'
import { light } from '../light/wall'
import { useWorld } from './world'

type Slat = Scene['slats'][number]; type Place = NonNullable<Scene['open']>[number]
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const $ = (s: string) => document.querySelector<HTMLElement>(s), all = (s: string, in_: ParentNode = document) => [...in_.querySelectorAll<HTMLElement>(s)]
/** The part of a day that its scrolling window shows. */
function pane(ol: HTMLElement) { const r = ol.getBoundingClientRect(), w = ol.closest('.roll')!.getBoundingClientRect(), top = clamp(r.top, w.top, w.bottom); return { left: r.left, right: r.right, day: r.top, tall: r.height, top, bottom: clamp(r.bottom, top, w.bottom) } }
const num = (el: HTMLElement, k: string) => Number(el.style.getPropertyValue(k)) || 0

export interface Sky { minute: number; start: number; end: number; items: { key: string; start: number; end: number; free: boolean; done: boolean }[] }
function scene(sky: Sky): Scene {
  const W = innerWidth, H = innerHeight, m = sky.minute, page = document.documentElement.dataset.page, finding = !!$('#find[open]')
  const tan = .14 + .17 * Math.sin(Math.PI * clamp((m - 360) / 840, 0, 1)), hour = clamp((m - 360) / 840, 0, 1), evening = m >= 1080 ? 1 : 0
  const words: Place = ['words', [-200, -100, W * .52, H + 100, -1, 150]]
  const rail = $('.rail:not([aria-hidden])'), strip = $('.strip'), cols = all('.week .col')
  if (rail && rail.offsetWidth) {
    const r = pane($('.rail ol')!), a = num(rail, '--a'), d = num(rail, '--d') || 1, y = (x: number) => clamp(r.day + ((x - a) / d) * r.tall, r.top, r.bottom), now = y(m)
    const left = [now, r.bottom], slats: Slat[] = [['past', [r.left, r.top - 80, now, 1]]]
    for (const el of all('.slat', rail)) if (!el.classList.contains('done')) { const s = num(el, '--s'), e = num(el, '--e'); slats.push([el.dataset.key ?? `${s}`, [r.left, y(s), y(e), el.matches(':hover') ? .55 : el.classList.contains('idea') ? .8 : 1]]) }
    const calm = finding ? .4 : 1
    return { windows: [[r.left, r.top, r.bottom, calm]], slats, open: [['rail', [r.left, now, r.right, r.bottom, calm, 0]], ['gap', [Math.min(W * .67, r.left - 60), H * .14, r.left, H * .97, 0, 60]], words], tan, reach: 1500, hour, lamp: evening, src: (left[0] + left[1]) / 2, dist: 150 }
  }
  if (strip && strip.offsetWidth) {
    const r = strip.getBoundingClientRect(), a = num(strip, '--a'), d = num(strip, '--d') || 1, x = (v: number) => r.left + clamp((v - a) / d, 0, 1) * r.width, now = x(m), on = finding ? .12 : 1
    const slats: Slat[] = [['past', [r.bottom, r.left - 80, now, 1]]]
    for (const el of all('i', strip)) if (!el.matches('.done, .gone')) slats.push([el.dataset.key ?? '', [r.bottom, x(num(el, '--s')), x(num(el, '--e')), 1]])
    return { axis: 1, windows: [[r.bottom, r.left, r.right, on]], slats, open: [['strip', [now, r.top - 4, r.right, r.bottom, on, 0]], ['words', [-100, r.bottom + 90, W + 100, H * 4, -1, 90]]], tan: tan * .8, reach: 620, soft: 4, hour, lamp: evening, src: (now + r.right) / 2, dist: 150 }
  }
  if (cols.length) {
    const open: Place[] = cols.flatMap((c, i): Place[] => {
      const ol = c.querySelector('ol')!, r = pane(ol), a = num(c, '--a'), d = num(c, '--d') || 1, past = c.classList.contains('past'), today = c.classList.contains('today'), on = finding ? .1 : 1
      const now = today ? clamp(r.day + ((m - a) / d) * r.tall, r.top, r.bottom) : r.top
      return today && now > r.top + 2 ? [[`g${i}`, [r.left, r.top, r.right, now, .12, 0]], [`c${i}`, [r.left, now, r.right, r.bottom, on, 0]]] : [[`c${i}`, [r.left, r.top, r.right, r.bottom, past ? .12 : on, 0]]]
    })
    return { windows: [], slats: [], open, tan, hour, reach: 400, lamp: 0 }
  }
  const y = (v: number) => H * .06 + ((v - sky.start) / Math.max(60, sky.end - sky.start)) * H * .9
  if (page === 'focus') { const f = $('[data-left]'), left = clamp(Number(f?.dataset.left ?? 1), .02, 1), mid = H * .46; return { windows: [[W + 30, mid - H * .34 * left, mid + H * .34 * left, 1]], slats: [], open: [words], tan: .05, reach: W * .95, soft: 16, hour: .5 } }
  return { windows: [[W + 30, -40, H + 40, finding ? .3 : .72]], sweep: true, slats: [['past', [W + 30, -120, y(m), 1]], ...sky.items.filter(i => !i.free && !i.done).map((i): Slat => [i.key, [W + 30, y(i.start), y(i.end), 1]])], open: [['words', [-200, -100, W * .72, H + 100, -1, 200]]], tan: .16, reach: W * .62, soft: 12, hour }
}

export function Backdrop() {
  const { v } = useWorld(), host = useRef<HTMLDivElement>(null), sky = useRef<Sky | null>(null)
  const d = v.day()
  sky.current = { minute: v.minute, start: d.start, end: d.end, items: d.items.map(i => ({ key: i.key, start: i.start, end: i.end, free: i.free, done: i.done })) }
  useEffect(() => {
    const off = light.mount(host.current!), main = document.getElementById('main')!, stop = new AbortController(), o = { passive: true, signal: stop.signal }
    let frame = 0, opened = false
    const ask = () => { frame ||= requestAnimationFrame(measure) }
    function measure() {
      frame = 0; if (document.hidden || !sky.current) return
      light.set(scene(sky.current)); if (!opened && document.querySelector('.rail:not([aria-hidden]), .strip')) { opened = true; light.open() }
      // While a page swings in, its columns are not where they will stand: the light goes with them, or on a slow machine once they have come to rest.
      const moving = main.getAnimations({ subtree: true }).filter(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime))
      if (moving.length) { if (light.tired) void Promise.allSettled(moving.map(a => a.finished)).then(ask); else ask() }
    }
    // Whatever changes on the page, the light follows it one frame later.
    const watch = new MutationObserver(ask); watch.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'data-left'] }); watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-page', 'data-open', 'data-finding'] })
    addEventListener('resize', ask, o); addEventListener('scroll', ask, { ...o, capture: true }); addEventListener('lifeos:light', ask, o); main.addEventListener('pointerover', ask, o)
    document.fonts?.ready.then(ask); ask()
    return () => { stop.abort(); watch.disconnect(); cancelAnimationFrame(frame); off() }
  }, [])
  useEffect(() => { dispatchEvent(new Event('lifeos:light')) }, [v])
  return <div id="wall" ref={host} aria-hidden="true" />
}

/** Before LifeOS opens there is no day to show: one high opening at the right, and its light on the wall. */
export function Threshold() {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const off = light.mount(host.current!), set = () => { const W = innerWidth, H = innerHeight; light.set({ windows: [[W + 30, H * .1, H * .92, 1]], sweep: true, slats: [], open: [['words', [-200, -100, Math.max(W * .42, 620), H + 100, -1, 180]]], tan: .12, reach: W * .8, soft: 14, hour: .5 }); light.open() }
    set(); addEventListener('resize', set)
    return () => { removeEventListener('resize', set); off() }
  }, [])
  return <div id="wall" className="bare" ref={host} aria-hidden="true" />
}
