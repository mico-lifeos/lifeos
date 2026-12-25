// Two weeks ahead as fourteen windows: each as tall as the room its day has, the work stacked on the sill, what does not fit standing above it.
// Evening out moves whole tasks to the nearest day with room. It is a preview, worked out from the records each time, until it is kept.
import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { EASE, anim } from '../app/motion'
import { href, setQuery, useRoute } from '../app/router'
import { useReach, useWorld } from '../app/world'
import { addDays, daysText, formatDate, glue, minutesLabel } from '../domain/dates'
import type { ISODate } from '../domain/types'
import { lower } from '../domain/view'
import { many } from '../domain/words'
import { useTaskActions } from './actions'
import { openTask } from './editors'
import { Row } from './TaskRow'

const DAYS = 14
const full = (d: ISODate) => formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' })
const vars = (o: Record<string, number>) => o as CSSProperties

export function TwoWeeks() {
  const { v, external } = useWorld(), actions = useTaskActions(), even = useRoute().query.get('even') === '1', box = useRef<HTMLElement>(null)
  const [weeks, setWeeks] = useState(0), [pinned, setPinned] = useState<ISODate | null>(null), [at, setAt] = useState<ISODate | null>(null)
  const from = addDays(v.D0, weeks * 7), to = addDays(from, DAYS - 1)
  useReach(from, to)
  const { say, days, moves } = useMemo(() => v.outlook(DAYS, even, from), [v, even, from])
  const top = Math.max(600, ...days.map(d => Math.max(d.total, d.capacity))), part = (m: number) => `${(m / top) * 100}%`
  const worst = days.reduce((a, b) => (b.over > a.over ? b : a)), shown = days.find(d => d.iso === at) ?? days.find(d => d.iso === pinned) ?? (worst.over ? worst : days[0])
  const lengths = days.filter(d => d.work.length > 0 && (d.over > 0 || d.iso === pinned)), most = Math.max(1, ...lengths.map(d => Math.max(d.total, d.capacity)))
  const open = useMemo(() => v.open(), [v]), loose = open.filter(t => !t.day), later = open.filter(t => t.day && t.day > to).length
  const load = (d: (typeof days)[number]) => `${d.total ? `${minutesLabel(d.total)} of work` : 'no work yet'}, ${d.capacity ? `room for ${minutesLabel(d.capacity)}` : 'no room'}`
  const about = even ? moves.length ? `${many(moves.length, 'task')} would move. Only the day you work on ${moves.length === 1 ? 'it' : 'them'} changes: deadlines stay, and nothing is saved until you keep it.` : worst.over ? 'No move would help: the days around it are full, or the work is due.' : 'Nothing has to move.' : ''

  /** The buttons change with the preview, so the focus goes to the first of the new ones. A piece that changes its day travels there. */
  function show(on: boolean, keep = false) {
    const root = box.current!, blocks = () => [...root.querySelectorAll<HTMLElement>('[data-block]')], chart = () => root.querySelector('.chart')!.getBoundingClientRect(), c = chart()
    const was = new Map(blocks().map(el => { const r = el.getBoundingClientRect(); return [el.dataset.block!, [r.left - c.left, r.top - c.top]] }))
    if (keep) void actions.keepMoves(moves)
    setQuery({ even: on ? '1' : null })
    requestAnimationFrame(() => {
      (root.querySelector<HTMLElement>('.do button') ?? root.querySelector<HTMLElement>('h1'))?.focus({ preventScroll: true })
      const n = chart()
      for (const el of blocks()) {
        const a = was.get(el.dataset.block!), r = el.getBoundingClientRect(), x = a && a[0] - (r.left - n.left), y = a && a[1] - (r.top - n.top)
        if (a && Math.abs(x!) + Math.abs(y!) > 1) anim(el, [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { ms: 480, ease: EASE.inout })
      }
    })
  }

  return (
    <section id="weeks" ref={box} aria-labelledby="weeks-say">
      <h1 className="mid" id="weeks-say" tabIndex={-1}>{say[0]}<b>{glue(say[1])}</b>{say[2]}</h1>
      <p className="vh" role="status">{about}</p>
      {even ? <div className="evened">
        <p aria-hidden="true">{about}</p>
        {moves.length > 0 && <ul className="moves">{moves.map(m => <li key={m.task.id}><b>{m.task.title}</b> <span>from {lower(v.dayName(m.from))} to {lower(v.dayName(m.to))}</span></li>)}</ul>}
        <div className="do">{moves.length ? <><button type="button" className="slab" onClick={() => show(false, true)}>Keep this</button><button type="button" className="slab soft" onClick={() => show(false)}>Leave it as it was</button></> : <button type="button" className="slab" onClick={() => show(false)}>OK</button>}</div>
      </div> : worst.over > 0 && <div className="do"><button type="button" className="slab" onClick={() => show(true)}>Even it out</button></div>}

      <div className="chart"><ul onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)}>{days.map(d => (
        <li key={d.iso} className={`${d.over > 0 ? 'over' : ''}${d.iso === v.D0 ? ' today' : ''}`}>
          <button type="button" aria-pressed={pinned === d.iso} onPointerEnter={() => setAt(d.iso)} onFocus={() => setAt(d.iso)} onClick={() => setPinned(p => (p === d.iso ? null : d.iso))}>
            <span className="shaft" aria-hidden="true">
              <i className="open" style={{ height: part(d.capacity) }} />
              <span className="stack">{d.work.map(w => <i key={w.id} data-block={w.id} style={{ height: part(w.minutes) }} />)}</span>
              {d.over > 0 && <i className="spill" style={{ bottom: part(d.capacity), height: part(d.over) }} />}
            </span>
            <b>{formatDate(d.iso, { weekday: 'short' })}</b> <span className="num">{Number(d.iso.slice(8))}</span><span className="vh">: {load(d)}</span>
          </button>
          {d.exams[0] && <em>{d.exams[0].title}{d.exams.length > 1 && ` and ${d.exams.length - 1} more`}</em>}
        </li>))}</ul></div>
      <div className="under-chart">
        <p className="readout">{full(shown.iso)}: {load(shown)}.{shown.committed > 0 && ` Classes and events take ${minutesLabel(shown.committed)}.`}</p>
        <div className="pager"><button type="button" className="text" aria-disabled={!weeks} onClick={() => weeks && setWeeks(weeks - 1)}>A week earlier</button><span aria-live="polite">{daysText(from, to, v.D0)}</span><button type="button" className="text" onClick={() => setWeeks(weeks + 1)}>A week later</button></div>
      </div>
      {external.error && <p className="note warn">Your connected calendars could not be read, so their events are missing here.</p>}

      {lengths.map(d => {
        let start = 0
        return <div key={d.iso} className="lengths" role="group" aria-label={full(d.iso)}>
          <p><a href={href(`/calendar?view=day&on=${d.iso}`)}>{full(d.iso)}</a> <span>{minutesLabel(d.total)} of work{d.over > 0 && <b className="late">, {minutesLabel(d.over)} too much</b>}</span></p>
          <ul>{d.work.map(w => {
            const a = start / most, n = w.minutes / most, side = a + n < .62 ? 'after' : a > .38 ? 'before' : 'on'
            const fits = Math.min(1, Math.max(0, (d.capacity - start) / w.minutes)); start += w.minutes
            return <li key={w.id} className={side} style={vars({ '--a': a, '--n': n, '--fits': fits })}><button type="button" onClick={() => openTask(w.id)}><i aria-hidden="true" /><span><b>{w.title}</b> {w.assumed && 'about '}{minutesLabel(w.minutes)}</span></button></li>
          })}</ul>
          <p className={`room num${d.capacity / most > .75 ? ' end' : ''}`} style={vars({ '--a': d.capacity / most })}>{d.capacity ? `room for ${minutesLabel(d.capacity)}` : 'no room'}</p>
        </div>
      })}

      <div className="more-of">
        {loose.length > 0 && <details><summary>{many(loose.length, 'task')} without a day</summary><p className="hint">Open one to choose the day you will work on it.</p><ul className="tlist">{loose.map(t => <Row key={t.id} t={t} />)}</ul></details>}
        <details><summary>Show as a table</summary><div className="table-wrap"><table className="data">
          <caption className="vh">Work and room, {daysText(from, to, v.D0)}</caption>
          <thead><tr><th scope="col">Day</th><th scope="col">Work</th><th scope="col">Room</th><th scope="col">Classes and events</th><th scope="col">Too much</th><th scope="col">Tasks</th></tr></thead>
          <tbody>{days.map(d => <tr key={d.iso}><th scope="row">{v.dayName(d.iso)}</th><td>{minutesLabel(d.total)}</td><td>{minutesLabel(d.capacity)}</td><td>{minutesLabel(d.committed)}</td><td>{d.over ? minutesLabel(d.over) : ''}</td><td>{[...d.exams, ...d.work].map(w => w.title).join(', ')}</td></tr>)}</tbody>
        </table></div></details>
        <details><summary>How this is counted</summary><p>Work counts on the time you gave it, else on the day you chose, else on its deadline. Late work counts today. A full day is {minutesLabel(v.S.daily_limit)} of work, less when classes and events take the time. Work without an estimate counts as {minutesLabel(v.S.default_estimate)}. Evening out moves whole tasks to the nearest day with room, never past a deadline.</p></details>
        {later > 0 && <p className="hint">{many(later, 'more task')} {later === 1 ? 'is' : 'are'} set for after {formatDate(to, { month: 'long', day: 'numeric' })}.</p>}
      </div>
    </section>
  )
}
