// The calendar speaks like Today: every day is a window, what is fixed or planned stands in it like shutters, and the light between is free time.
import type { CSSProperties, ReactNode } from 'react'
import { href, setQuery, useRoute, withQuery } from '../app/router'
import { useReach, useWorld } from '../app/world'
import { VIEWS, nameOf, turn, viewOf, type CalendarView } from '../domain/calendar'
import { addDays, clock, clockMark, daysText, diffDays, formatDate, minutesLabel, startOfMonth, startOfWeek, yearIf } from '../domain/dates'
import type { ISODate } from '../domain/types'
import { lower, type DayView, type TaskView } from '../domain/view'
import { many, words } from '../domain/words'
import { FROM, Gap, Slat, TO, css, every, plain, useDayTall, useRoll, useTall } from '../features/Day'
import { openEvent, openItem, openTask } from '../features/editors'
import { Trouble } from '../features/Outside'
import { swatch } from '../features/TaskRow'
import { PHONE, useMedia } from '../ui/useMedia'
import { usePop } from '../ui/usePop'

const long = (d: ISODate) => formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' })
const NAME: Record<CalendarView, string> = { day: 'Day', week: 'Week', month: 'Month', agenda: 'Agenda' }
const BACK: Record<CalendarView, string> = { day: 'Today', week: 'This week', month: 'This month', agenda: 'From today' }

export default function Calendar() {
  const { v, external } = useWorld(), { query } = useRoute(), phone = useMedia(PHONE)
  const { D0, S } = v, view = viewOf(query, S.default_calendar_view), asked = query.get('on'), on = asked && /^\d{4}-\d\d-\d\d$/.test(asked) ? asked : D0
  // A phone shows one day at a time with its week above it, so day and week are the same there.
  const columns = view === 'day' || view === 'week', week = view === 'week' || (phone && columns)
  const from = week ? startOfWeek(on, S.week_start) : view === 'month' ? startOfWeek(startOfMonth(on), S.week_start) : on
  const to = addDays(from, week ? 6 : view === 'month' ? 41 : view === 'agenda' ? 29 : 0)
  useReach(from, to)
  const go = (d: ISODate) => setQuery({ on: d === D0 ? null : d })
  const title = view === 'month' ? formatDate(on, { month: 'long', year: 'numeric' }) : view === 'day' && !week ? formatDate(on, { weekday: 'long', month: 'long', day: 'numeric', ...yearIf(on, D0) }) : view === 'agenda' && on === D0 ? 'The next 30 days' : daysText(from, to, D0)
  const clash = v.items(from, to).filter(i => i.conflict && i.endDate >= D0).length
  const side = <>
    <h1 className="mid" tabIndex={-1} aria-live="polite">{title}</h1>
    <div className="do">
      <button type="button" className="slab soft" onClick={() => go(turn(week ? 'week' : view, on, -1))} aria-label={`Previous ${view === 'agenda' ? '30 days' : week ? 'week' : view}`}>Previous</button>
      <button type="button" className="slab soft" onClick={() => go(D0)}>{BACK[week ? 'week' : view]}</button>
      <button type="button" className="slab soft" onClick={() => go(turn(week ? 'week' : view, on, 1))} aria-label={`Next ${view === 'agenda' ? '30 days' : week ? 'week' : view}`}>Next</button>
    </div>
    <div className="views" role="group" aria-label="Calendar view">{VIEWS.filter(k => !phone || k !== 'day').map(k => <button key={k} type="button" aria-pressed={k === view || (phone && columns && k === 'week')} onClick={() => setQuery({ view: k })}>{NAME[k]}</button>)}</div>
    <button type="button" className="text new" onClick={() => openEvent(undefined, on === D0 ? undefined : { start_at: v.at(on, 540), end_at: v.at(on, 600) })}>New event</button>
    {clash > 0 && <p className="late">{many(clash, 'item')} here overlap{clash === 1 ? 's' : ''} another.</p>}
    <Trouble />
    {external.to && !external.trouble && from > D0 && to > external.to && <p className="hint">Outside calendars are read up to {formatDate(external.to)}.</p>}
  </>
  if (view === 'agenda') return <div className="page wide two"><div className="aside">{side}</div><Agenda from={from} to={to} /></div>
  if (view === 'month') return <><div className="page side">{side}</div><Month from={from} on={on} phone={phone} /></>

  const days = week ? v.week(on) : [v.day(on)], shown = phone ? days.filter(d => d.iso === on) : days
  const loose = v.open().filter(t => t.start === null && !t.moment && t.group !== 'Later' && t.group !== 'Waiting')
  return <>
    <div className="page side">
      {side}
      {loose.length > 0 && (
        <section className="tray" aria-labelledby="tray-h">
          <h2 id="tray-h">Needs a time</h2>
          <p className="hint">{phone ? 'Press one to set its time.' : 'Drag one into the light, or press it to set a time.'}</p>
          <ul>{loose.slice(0, 5).map(t => <li key={t.id}><a href={withQuery({ task: t.id })} data-row={t.id} data-drag={t.id} draggable={false} onClick={plain(() => openTask(t.id))}><b>{t.title}</b><span>{t.takes}, <span className={t.late ? 'late' : undefined}>{t.dueText}</span></span></a></li>)}</ul>
          {loose.length > 5 && <a className="text" href={href('/tasks')}>{loose.length - 5} more in Tasks</a>}
        </section>
      )}
    </div>
    {phone && <div className="days" role="group" aria-label="Day">{days.map(d => <button key={d.iso} type="button" aria-pressed={d.iso === on} className={d.today ? 'today' : undefined} onClick={() => go(d.iso)}><span>{formatDate(d.iso, { weekday: 'short' })}</span><b className="num">{Number(d.iso.slice(8))}</b><span className="vh"> {formatDate(d.iso, { month: 'long' })}{d.today && ', today'}</span></button>)}</div>}
    <Columns shown={shown} />
  </>
}

/** The days side by side. Their names stay in place; the 24 hours under them scroll together. */
function Columns({ shown }: { shown: DayView[] }) {
  const { v } = useWorld(), tall = useDayTall(), wide = shown.length === 1, now = shown.some(d => d.today)
  const roll = useRoll(now ? v.minute : null, Math.min(...shown.flatMap(d => [d.start, ...d.items.map(i => i.start).filter(m => m >= FROM)])))
  return (
    <div className={`week${wide ? ' one' : ''}`}>
      <div className="col-heads">{shown.map(d => <Head key={d.iso} d={d} wide={wide} />)}</div>
      <div className="roll" ref={roll} role="group" aria-label="The hours, midnight to midnight" tabIndex={0}><div className="fullday" style={{ height: tall }}>
        {shown.map(d => <Column key={d.iso} d={d} tall={tall} wide={wide} />)}
        <div className="hours num" aria-hidden="true" style={css({ '--a': FROM, '--d': TO - FROM })}>
          {every(FROM, TO, 120).filter(h => !now || Math.abs(h - v.minute) > 28).map(h => <i key={h} style={css({ '--s': h })}>{clockMark(h)}</i>)}
          {now && <i className="at" style={css({ '--s': v.minute })}>{clock(v.minute)}</i>}
        </div>
      </div></div>
    </div>
  )
}

const state = (name: string, d: DayView) => [name, d.past && 'past', d.today && 'today'].filter(Boolean).join(' ')
function Head({ d, wide }: { d: DayView; wide: boolean }) {
  const { v } = useWorld(), { open, setOpen, box, close } = usePop<HTMLDivElement>()
  const whole = [...d.exams.map(t => t.name), ...d.allDay.map(nameOf)]
  const head = [whole.length === 1 ? whole[0] : whole.length ? `${whole.length} all day` : '', d.due.length + d.course.length ? `${d.due.length + d.course.length}\u00a0due` : ''].filter(Boolean).join(', ')
  return (
    <div className={state('col-head', d)} ref={box}>
      <h2><a href={withQuery({ view: wide ? 'week' : 'day', on: d.iso === v.D0 ? null : d.iso })}><span>{formatDate(d.iso, { weekday: wide ? 'long' : 'short' })}</span> <b className="num">{Number(d.iso.slice(8))}</b></a></h2>
      {head && <button type="button" className="heads" aria-expanded={open} onClick={() => setOpen(!open)}><span>{head}</span></button>}
      {open && <div className="pop">
        {whole.length > 0 && <><p>All day</p><ul>{d.exams.map(t => <li key={t.id}><a href={withQuery({ task: t.id })} onClick={plain(() => { close(); openTask(t.id) })}><span>{t.name}</span><i>no time given</i></a></li>)}{d.allDay.map(i => <li key={i.key}><button type="button" onClick={() => { close(); openItem(i) }}><span>{nameOf(i)}</span></button></li>)}</ul></>}
        {d.due.length + d.course.length > 0 && <><p>Due {lower(v.dayName(d.iso))}</p><ul>{d.due.map(t => <li key={t.id}><a href={withQuery({ task: t.id })} onClick={plain(() => { close(); openTask(t.id) })}><span className={t.done ? 'struck' : undefined}>{t.title}</span>{t.dueTime !== null && t.dueTime !== 1439 && <i className="num">{clock(t.dueTime)}</i>}</a></li>)}{d.course.map(i => <li key={i.key}><button type="button" onClick={() => { close(); openItem(i) }}><span className={i.done ? 'struck' : undefined}>{i.title}</span>{i.startMin !== undefined && <i className="num">{clock(i.startMin)}</i>}</button></li>)}</ul></>}
      </div>}
    </div>
  )
}

function Column({ d, tall, wide }: { d: DayView; tall: number; wide: boolean }) {
  const { v } = useWorld()
  const parts = [...d.items.map(i => ({ start: i.start, i })), ...d.gaps.filter(g => g.end - g.start >= 30).map(g => ({ start: g.start, end: g.end, i: null }))].sort((x, y) => x.start - y.start)
  return (
    <section className={state('col', d)} data-column={d.iso} aria-label={long(d.iso)} style={css({ '--a': FROM, '--d': TO - FROM, '--now': v.minute })}>
      <ol>{parts.map(p => (p.i ? <Slat key={p.i.key} i={p.i} d={d} tall={tall} /> : <Gap key={`g${p.end}`} start={p.start} end={p.end!} day={d.iso} bare={!wide} />))}</ol>
      {d.today && <div className="now num" style={css({ '--s': v.minute })}><span className="vh">Now, {clock(v.minute)}</span></div>}
    </section>
  )
}

/** What stands on a day, whole days first, then by time; what is due last. */
type Entry = { key: string; label: string; title: string; more: string; kind: 'whole' | 'time' | 'due'; color: string | null; done: boolean; late: boolean; open: () => void; to?: string }
function entries(d: DayView): Entry[] {
  const link = (id: string) => withQuery({ task: id })
  return [
    ...d.exams.map((t): Entry => ({ key: t.id, label: 'All day', title: t.name, more: [t.area.name !== t.title && t.area.name, 'no time given'].filter(Boolean).join(', '), kind: 'whole', color: t.area.color, done: false, late: t.late, open: () => openTask(t.id), to: link(t.id) })),
    ...d.allDay.map((i): Entry => ({ key: i.key, label: 'All day', title: nameOf(i), more: i.source === 'external' ? 'from your calendar' : '', kind: 'whole', color: null, done: false, late: false, open: () => openItem(i) })),
    ...d.items.map((i): Entry => ({ key: i.key, label: clock(i.start), title: i.title, more: [!i.openEnd && minutesLabel(i.len), i.place, i.area.name !== i.title && i.area.name, i.conflict && !i.past && 'overlaps'].filter(Boolean).join(', '), kind: 'time', color: i.area.color, done: i.done, late: false, open: () => { if (i.task) openTask(i.id); else if (i.item) openItem(i.item) }, to: i.task ? link(i.id) : undefined })),
    ...d.due.map((t: TaskView): Entry => ({ key: `due${t.id}`, label: t.dueTime !== null && t.dueTime !== 1439 ? `Due ${clock(t.dueTime)}` : 'Due', title: t.title, more: [t.area.name, t.stageLabel].filter(Boolean).join(', '), kind: 'due', color: t.area.color, done: t.done, late: t.late, open: () => openTask(t.id), to: link(t.id) })),
    ...d.course.map((i): Entry => ({ key: i.key, label: i.startMin !== undefined && i.startMin !== 1439 ? `Due ${clock(i.startMin)}` : 'Due', title: i.title, more: ['in', i.from ?? 'Google Classroom'].join(' '), kind: 'due', color: null, done: !!i.done, late: false, open: () => openItem(i) })),
  ]
}
const Press = ({ e, children, title }: { e: Entry; children: ReactNode; title?: string }) => e.to ? <a href={e.to} title={title} onClick={plain(e.open)}>{children}</a> : <button type="button" title={title} onClick={e.open}>{children}</button>

function Month({ from, on, phone }: { from: ISODate; on: ISODate; phone: boolean }) {
  const { v } = useWorld(), tall = useTall(), weeks = [0, 1, 2, 3, 4, 5].map(w => addDays(from, w * 7)).filter(m => m.slice(0, 7) <= on.slice(0, 7)), space = (tall + 64) / weeks.length - 52, room = phone ? 0 : Math.max(1, Math.floor(space / 24))
  const part = (m: number) => `${Math.min(100, Math.max(0, ((m - FROM) / (TO - FROM)) * 100))}%`
  return (
    <div className="month">
      <table>
        <caption className="vh">{formatDate(on, { month: 'long', year: 'numeric' })}</caption>
        <thead><tr>{Array.from({ length: 7 }, (_, i) => addDays(from, i)).map(d => <th key={d} scope="col"><abbr title={formatDate(d, { weekday: 'long' })}>{formatDate(d, { weekday: 'short' })}</abbr></th>)}</tr></thead>
        <tbody>{weeks.map(m => <tr key={m}>{Array.from({ length: 7 }, (_, i) => v.day(addDays(m, i))).map(d => {
          const list = entries(d), shown = list.length > room ? list.slice(0, Math.max(0, room - 1)) : list
          const each = list.length > room ? 1 : Math.max(1, Math.min(3, Math.floor(space / Math.max(1, list.length) / 19))) // lines for each: a quiet day has room for the whole name and the time
          return (
            <td key={d.iso} className={[d.iso.slice(0, 7) !== on.slice(0, 7) && 'out', d.past && 'past', d.today && 'today'].filter(Boolean).join(' ') || undefined}>
              <a className="month-day" href={withQuery({ view: phone ? 'week' : 'day', on: d.today ? null : d.iso })}><b className="num">{Number(d.iso.slice(8))}</b><span className="vh">{long(d.iso)}, {list.length ? many(list.length, 'item') : 'nothing'}. Open this day.</span></a>
              <div className="light" aria-hidden="true">{d.today && <i style={{ left: 0, width: part(v.minute) }} />}{!d.past && d.items.filter(i => !i.free && !i.done).map(i => <i key={i.key} style={{ left: part(i.start), width: `calc(${part(i.end)} - ${part(i.start)})` } as CSSProperties} />)}</div>
              {phone && <div className="dots" aria-hidden="true">{list.slice(0, 5).map(e => <i key={e.key} className={e.kind} style={{ color: `var(--${e.color ?? 'gray'})` }} />)}</div>}
              {!phone && <ul>{shown.map(e => { const time = each > 1 && /\d/.test(e.label), lines = each - (time ? 1 : 0); return <li key={e.key} className={[e.kind, e.done && 'done', e.late && 'late', each > 1 && 'roomy', lines > 1 && 'wraps'].filter(Boolean).join(' ')} style={css({ '--lines': lines })}><Press e={e} title={`${e.label}, ${e.title}`}>{swatch(e.color ?? 'gray')}<span className="vh">{e.label}: </span><b>{e.title}</b>{time && <em className="num" aria-hidden="true">{e.label}</em>}</Press></li> })}
                {list.length > shown.length && <li><a className="more" href={withQuery({ view: 'day', on: d.today ? null : d.iso })}>{list.length - shown.length} more</a></li>}</ul>}
            </td>
          )
        })}</tr>)}</tbody>
      </table>
      <p className="hint">The bar under a date is the whole day, midnight to midnight: what is lit is free.</p>
    </div>
  )
}

function Agenda({ from, to }: { from: ISODate; to: ISODate }) {
  const { v } = useWorld(), days = Array.from({ length: diffDays(from, to) + 1 }, (_, i) => v.day(addDays(from, i))).map(d => ({ d, list: entries(d) })).filter(x => x.list.length)
  return (
    <div className="work agenda">
      {!days.length && <p className="lead">Nothing stands in these 30 days.</p>}
      {days.map(({ d, list }) => (
        <section key={d.iso} className="group">
          <h2>{d.today ? 'Today' : v.dayName(d.iso)}<span>{d.today || !v.dayName(d.iso).includes(',') ? formatDate(d.iso, { month: 'long', day: 'numeric' }) : ''}</span></h2>
          <ul>{list.map(e => <li key={e.key} className={[e.kind, e.done && 'done'].filter(Boolean).join(' ')}><Press e={e}><b className={`num${e.late ? ' late' : ''}`}>{e.label}</b><span>{e.title}{e.more && <i>{e.color && swatch(e.color)}{e.more}</i>}</span></Press></li>)}</ul>
        </section>
      ))}
      <p className="hint">{words(days.length)} of these 30 days {days.length === 1 ? 'has' : 'have'} something in {days.length === 1 ? 'it' : 'them'}.</p>
    </div>
  )
}
