// The day as a window: what is fixed or planned stands in it like shutters, and the gaps between them are the free time. Today, the calendar and the phone strip all draw it from here.
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type CSSProperties, type MouseEvent as RMouseEvent, type ReactNode } from 'react'
import { EASE, anim, hasArrived } from '../app/motion'
import { withQuery } from '../app/router'
import { useWorld } from '../app/world'
import type { CalItem } from '../domain/calendar'
import { clock, clockMark, clockRange, formatDate, long, minutesLabel, zonedAt } from '../domain/dates'
import { WHOLE_DAY } from '../domain/plan'
import { hoursOf, type DayView, type ItemView } from '../domain/view'
import { PHONE, useMedia } from '../ui/useMedia'
import { usePop } from '../ui/usePop'
import { useTaskActions } from './actions'
import { openEvent, openItem, openTask } from './editors'

export const css = (o: Record<string, number | string>) => o as CSSProperties
export const every = (a: number, b: number, step: number) => { const out: number[] = []; for (let h = Math.ceil(a / step) * step; h <= b; h += step) out.push(h); return out }
const height = (cb: () => void) => { addEventListener('resize', cb); return () => removeEventListener('resize', cb) }
/** The height that a day window has on screen. */
export const useTall = () => { const phone = useMedia(PHONE), h = useSyncExternalStore(height, () => Math.round(innerHeight / 24) * 24); return phone ? 736 : h - 208 }
/** The time line of every day window: all 24 hours. */
export const [FROM, TO] = [WHOLE_DAY.plan_start, WHOLE_DAY.plan_end]
/** The height of all 24 hours. A window shows about 14 of them at once and the rest by scrolling, so an hour never gets thin. */
export const useDayTall = () => Math.max(1056, Math.round((useTall() * 24) / 14))
/** Opens the scrolling day at the present moment, a quarter down the window; a day without it opens at `rest`. */
export function useRoll(minute: number | null, rest: number) {
  const el = useRef<HTMLDivElement>(null), opened = useRef(false), live = minute !== null
  useLayoutEffect(() => {
    const roll = el.current, day = roll?.firstElementChild as HTMLElement | undefined
    if (!roll || !day || (!live && opened.current)) return
    opened.current = true
    roll.scrollTop = ((live ? minute : rest) / TO) * day.offsetHeight - (live ? roll.clientHeight / 4 : 0)
  }, [live]) // eslint-disable-line react-hooks/exhaustive-deps
  return el
}

/** One appointment of your own can be taken elsewhere; a series and an outside calendar's cannot. */
const movable = (i: CalItem | null) => !!i && i.source === 'event' && !i.recurring && !i.allDay && i.startMin! >= 0
/** A link to a task on this page (it can open in a new tab), or a button for an event. */
export function Open({ i, children, className, focusable = true }: { i: ItemView; children: ReactNode; className?: string; focusable?: boolean }) {
  const o = { className, tabIndex: focusable ? undefined : -1 }
  return i.task ? <a {...o} href={withQuery({ task: i.id })} data-row={i.id} data-drag={i.done || i.kind === 'exam' ? undefined : i.id} draggable={false} onClick={plain(() => openTask(i.id))}>{children}</a>
    : <button {...o} type="button" data-row={i.key} data-drag={movable(i.item) ? i.key : undefined} onClick={() => i.item && openItem(i.item)}>{children}</button>
}
/** A plain press stays on the page; with Ctrl, Cmd or Shift the browser does what it always does with a link. */
export const plain = (run: () => void) => (e: RMouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); run() }

const beside = (i: ItemView, d: DayView) => d.items.some(o => o.lane !== i.lane && o.start < i.end && o.end > i.start && Math.abs(o.start - i.start) < 45)
export function Slat({ i, d, tall }: { i: ItemView; d: DayView; tall: number }) {
  const el = useRef<HTMLLIElement>(null)
  useLayoutEffect(() => { if (i.task && hasArrived(i.id)) anim(el.current?.firstElementChild, [{ transform: 'perspective(900px) rotateY(-88deg)' }, { transform: 'perspective(900px) rotateY(0)' }], { ms: 420, ease: EASE.sheet }) }, [i.task, i.id, i.start])
  // A later item can lie on top of this one: only what stays in view counts for the words.
  // What lies before or after midnight belongs to the day beside this one.
  const px = tall / TO, from = Math.max(FROM, i.start), to = Math.min(TO, i.end), over = Math.min(to, ...d.items.filter(o => o.lane > i.lane && o.start > i.start && o.start < i.end && !beside(o, d)).map(o => o.start)), seen = (over - from) * px, lines = Math.max(1, Math.floor(seen < 42 ? (seen - 4) / 16 : (seen - 6) / 17))
  const cls = ['slat', i.past && 'past', i.now && 'live-now', i.task && i.kind !== 'exam' && 'work', i.idea && 'idea', i.done && 'done', i.free && 'loose', to - from < 50 && 'thin', lines === 1 && 'single', seen < 42 && 'short', i.lanes > 1 && (beside(i, d) ? 'half' : i.lane > 0 && 'atop')].filter(Boolean).join(' ')
  const more = [i.place, i.done && 'done', i.conflict && !i.past && 'overlaps', i.idea && 'suggested'].filter(Boolean)
  return (
    <li ref={el} className={cls} data-key={i.key} title={[i.title, hoursOf(i), ...more].join(', ')} style={css({ '--s': i.start, '--e': i.end, '--l': i.lane, '--n': i.lanes, '--lines': lines > 3 ? lines - 1 : lines, '--under': `${Math.round((to - over) * px)}px` })}>
      <Open i={i}><b>{i.title}</b><span className="num"><i>{clock(i.start)}</i>{!i.openEnd && <i className="rest"> to {clock(i.end)}</i>}{more.map(m => <i key={m as string} className={m === 'overlaps' ? 'rest flag' : 'rest'}><i className="sep">, </i>{m}</i>)}</span></Open>
    </li>
  )
}

/** What could fill a free stretch. Pressing one gives it its time there. */
export function Fit({ start, end, day, close }: { start: number; end: number; day: string; close: () => void }) {
  const { v } = useWorld(), actions = useTaskActions(), at = Math.ceil(start / 5) * 5, list = v.fitting(end - at), today = day === v.D0
  const add = () => {
    close()
    if (today) dispatchEvent(new CustomEvent('lifeos:capture', { detail: ` at ${clock(at).replace(' ', '').toLowerCase()}` }))
    else openEvent(undefined, { start_at: zonedAt(day, at, v.tz), end_at: zonedAt(day, Math.min(at + 60, end), v.tz) })
  }
  return (
    <div className="pop">
      <p className="num">Free from {clock(start)} to {clock(end)}</p>
      {list.length > 0 ? <ul>{list.map(t => <li key={t.id}><button type="button" onClick={() => { close(); void actions.place(t.raw, day, at, end - at) }}><span>{t.title}</span><i className="num">{t.takes}</i></button></li>)}</ul> : <p>Nothing open is short enough for this gap.</p>}
      <button type="button" className="text" onClick={add}>Add something at {clock(at)}</button>
    </div>
  )
}
export function Gap({ start, end, day, bare }: { start: number; end: number; day: string; /** Only light, no words: the calendar's narrow days. */ bare?: boolean }) {
  const { open, setOpen, box, close } = usePop<HTMLLIElement>()
  return (
    <li className="gap" ref={box} style={css({ '--s': start, '--e': end })}>
      <button type="button" aria-expanded={open} aria-label={bare ? `${long(end - start)} free, ${clockRange(start, end)}` : undefined} onClick={() => setOpen(!open)}>{!bare && <span>{long(end - start)} free</span>}</button>
      {open && <Fit start={start} end={end} day={day} close={close} />}
    </li>
  )
}

const pieces = (d: DayView, least: number) => [...d.items.map(i => ({ start: i.start, end: i.end, i })), ...d.gaps.filter(g => g.end - g.start >= least).map(g => ({ start: g.start, end: g.end, i: null }))].sort((a, b) => a.start - b.start || a.end - b.end)
let risen = false
/** Today, from midnight to midnight. */
export function Rail({ d }: { d: DayView }) {
  const { v } = useWorld(), tall = useDayTall(), el = useRef<HTMLElement>(null), roll = useRoll(d.today ? v.minute : null, d.start)
  useLayoutEffect(() => { if (risen) return; risen = true; el.current?.querySelectorAll('ol > li').forEach((li, n) => anim(li, [{ opacity: 0, transform: 'perspective(900px) rotateY(-70deg)', transformOrigin: '0 50%' }, { opacity: 1, transform: 'none', transformOrigin: '0 50%' }], { ms: 520, delay: Math.min(n, 8) * 45 })) }, [])
  return (
    <section ref={el} className="rail" data-column={d.iso} aria-label={`${d.today ? 'Today' : v.dayName(d.iso)} from ${clockMark(FROM)} to ${clockMark(TO)}`} style={css({ '--a': FROM, '--d': TO - FROM, '--now': d.today ? v.minute : FROM })}>
      <div className="roll" ref={roll}><div className="fullday" style={{ height: tall }}>
      <ol>{pieces(d, 30).map(p => (p.i ? <Slat key={p.i.key} i={p.i} d={d} tall={tall} /> : <Gap key={`g${p.end}`} start={p.start} end={p.end} day={d.iso} />))}</ol>
      <div className="hours num" aria-hidden="true">{every(FROM, TO, 120).map(h => <i key={h} style={css({ '--s': h })}>{clockMark(h)}</i>)}</div>
      {d.today && <div className="now num" style={css({ '--s': v.minute })}><span className="vh">Now, </span>{clock(v.minute)}</div>}
      </div></div>
      <p className="date">{formatDate(d.iso, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
    </section>
  )
}
/** The same window lying down, for the top of a phone. The list below says it in words. */
export function Strip({ d }: { d: DayView }) {
  const { v } = useWorld()
  return <>
    <div className="strip" aria-hidden="true" style={css({ '--a': FROM, '--d': TO - FROM })}>
      <i className="gone" style={css({ '--s': FROM, '--e': v.minute })} />
      {d.items.map(i => <i key={i.key} data-key={i.key} className={[i.past && 'past', i.now && 'live-now', i.task && i.kind !== 'exam' && 'work', i.done && 'done'].filter(Boolean).join(' ')} style={css({ '--s': i.start, '--e': i.end })} />)}
    </div>
    <div className="strip-hours num" aria-hidden="true" style={css({ '--a': FROM, '--d': TO - FROM })}>{every(FROM + 60, TO - 60, 240).map(h => <i key={h} style={css({ '--s': h })}>{clockMark(h)}</i>)}</div>
  </>
}
export function DayList({ d }: { d: DayView }) {
  return (
    <section className="daylist"><h2>The day</h2><ol>
      {pieces(d, 10).map(p => (p.i ? <li key={p.i.key} className={[p.i.done && 'done', p.i.idea && 'idea', p.i.past && 'past'].filter(Boolean).join(' ')}><Open i={p.i}><b className="num">{clock(p.i.start)}</b><span>{p.i.title}<i>{[!p.i.openEnd && minutesLabel(p.i.len), p.i.place, p.i.now && 'now', p.i.done && 'done', p.i.idea && 'suggested'].filter(Boolean).join(', ')}</i></span></Open></li> : <FreeRow key={`g${p.end}`} start={p.start} end={p.end} day={d.iso} />))}
    </ol></section>
  )
}
function FreeRow({ start, end, day }: { start: number; end: number; day: string }) {
  const { open, setOpen, box, close } = usePop<HTMLLIElement>()
  return <li className="free" ref={box}><button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><b className="num">{clock(start)}</b><span>{long(end - start)} free</span></button>{open && <Fit start={start} end={end} day={day} close={close} />}</li>
}

/** Taking a task to a time with the mouse: it snaps to quarter hours over a day window. Fingers and keys use the task's own time field. */
export function useDrag() {
  const { v } = useWorld(), actions = useTaskActions(), live = useRef({ v, actions })
  live.current = { v, actions }
  useEffect(() => {
    const stop = new AbortController(), o = { signal: stop.signal }
    addEventListener('dragstart', e => { if ((e.target as Element).closest?.('[data-drag]')) e.preventDefault() }, o)
    addEventListener('pointerdown', e => {
      const at = e.target as Element, src = at.closest<HTMLElement>('[data-drag]'), inner = at.closest('button, input, label')
      if (e.button || e.pointerType !== 'mouse' || !src || (inner && inner !== src) || !document.querySelector('[data-column]')) return
      const own = live.current.v.task(src.dataset.drag!), from = src.closest<HTMLElement>('[data-column]')?.dataset.column, event = own || !from ? null : live.current.v.day(from).items.find(i => i.key === src.dataset.drag)?.item
      if (own ? own.done : !event) return
      const t = own ?? { title: event!.title, minutes: event!.endMin! - event!.startMin! }
      const x0 = e.clientX, y0 = e.clientY, grab = src.closest('.slat') ? y0 - src.getBoundingClientRect().top : 14, mine = new AbortController(), m = { signal: mine.signal }
      let ghost: HTMLElement | null = null, drop: { day: string; minute: number } | null = null, last: PointerEvent | null = null, pull = 0
      const end = (keep: boolean) => {
        mine.abort(); cancelAnimationFrame(pull); delete src.dataset.lifted
        if (!ghost) return
        ghost.remove(); dispatchEvent(new Event('lifeos:light'))
        const swallow = (c: Event) => { c.preventDefault(); c.stopPropagation() } // the press that ended the drag must not also open the task
        addEventListener('click', swallow, true); setTimeout(() => removeEventListener('click', swallow, true), 0)
        if (keep && drop) void (own ? live.current.actions.place(own.raw, drop.day, drop.minute) : live.current.actions.moveEvent(event!, drop.day, drop.minute))
      }
      const move = (p: PointerEvent) => {
        last = p
        if (!ghost) {
          if (Math.hypot(p.clientX - x0, p.clientY - y0) < 5) return
          ghost = document.createElement('div'); ghost.className = 'ghost num'; document.body.append(ghost); src.dataset.lifted = ''; getSelection()?.removeAllRanges()
        }
        const col = [...document.querySelectorAll<HTMLElement>('[data-column]')].find(c => { const r = c.getBoundingClientRect(); return p.clientX >= r.left - 8 && p.clientX <= r.right + 8 && (!own || c.dataset.column! >= live.current.v.D0) })
        const name = document.createElement('b')
        if (col) {
          const r = col.querySelector('ol')!.getBoundingClientRect(), a = Number(col.style.getPropertyValue('--a')), d = Number(col.style.getPropertyValue('--d'))
          const minute = Math.min(a + d - 15, Math.max(a, // what is longer runs on past midnight
            Math.round((a + ((p.clientY - grab - r.top) / r.height) * d) / 15) * 15))
          drop = { day: col.dataset.column!, minute }; name.textContent = clock(minute)
          ghost.style.cssText = `left:${r.left}px;top:${r.top + ((minute - a) / d) * r.height}px;width:${r.width}px;height:${Math.max(18, (Math.min(t.minutes, a + d - minute) / d) * r.height)}px`
          ghost.replaceChildren(name, ` ${t.title}`); ghost.dataset.in = ''
        } else { drop = null; name.textContent = t.title; ghost.style.cssText = `left:${p.clientX + 10}px;top:${p.clientY - 12}px;max-width:260px`; ghost.replaceChildren(name); delete ghost.dataset.in }
        dispatchEvent(new Event('lifeos:light'))
      }
      // Held near the upper or lower edge, the day rolls on, so every hour can be reached.
      const edge = () => {
        pull = requestAnimationFrame(edge)
        const roll = ghost && last && document.querySelector<HTMLElement>('[data-column] .roll, .roll:has([data-column])'); if (!roll) return
        const r = roll.getBoundingClientRect(), y = last!.clientY, by = !drop ? 0 : y < r.top + 40 ? -8 : y > r.bottom - 40 ? 8 : 0, was = roll.scrollTop
        if (by) { roll.scrollTop += by; if (roll.scrollTop !== was) move(last!) }
      }
      pull = requestAnimationFrame(edge)
      addEventListener('pointermove', move, m)
      addEventListener('pointerup', () => end(true), m); addEventListener('pointercancel', () => end(false), m); addEventListener('blur', () => end(false), m)
      addEventListener('keydown', k => { if (k.key === 'Escape' && ghost) { k.stopPropagation(); end(false) } }, { ...m, capture: true })
    }, o)
    return () => stop.abort()
  }, [])
}
