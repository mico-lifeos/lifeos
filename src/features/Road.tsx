// Today drawn as a road. Solid = fixed, outlined = work you gave a time, dashed = suggested, open road = free.
// One list in the page for every screen: across on wide screens, down on phones (styles/pages.css).
import { useState, type CSSProperties, type ReactNode } from 'react'
import { dayIn, formatTime, localDate, localMinutes, minutesLabel, zoned } from '../domain/dates'
import type { CalItem } from '../domain/calendar'
import type { Proposal, Slot } from '../domain/plan'
import { road, type Stretch } from '../domain/road'
import { dueDay } from '../domain/tasks'
import type { ISODate, Task } from '../domain/types'
import { Dialog, Field } from '../ui/ui'
import { openEvent, openItem } from './editors'

const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export const clock = (m: number) => { const h = Math.floor(m / 60) % 24; return `${h % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}` }
const short = (m: number) => `${Math.floor(m / 60) % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, '0')}` : ''}`
const KIND: Record<string, string> = { event: 'Event', class: 'Class', exam: 'Exam', block: 'Your work' }

interface Pick { task: Task; minutes: number }
export function Road({ items, ideas, win, now, day, tz, waiting, soon, onPlace }: {
  items: CalItem[]; ideas: Proposal[]; win: Slot; now: number; day: ISODate; tz: string
  /** Work without a time, for the question "what goes here?". */
  waiting: Pick[]
  /** Work for the coming days, for a stretch that today does not fill. */
  soon: Pick[]
  onPlace: (task: Task, start: string, minutes: number) => unknown
}) {
  const [gap, setGap] = useState<Slot | null>(null)
  const [earlier, setEarlier] = useState(false)
  const r = road(items, ideas, win, now, tz, day)
  const span = r.to - r.from, pc = (m: number) => ((m - r.from) / span) * 100
  const past = r.stretches.filter(s => s.past).length
  const style = (s: Stretch): CSSProperties => ({ ['--s' as string]: `${pc(s.start)}%`, ['--l' as string]: `${pc(s.end) - pc(s.start)}%`, ['--m' as string]: s.end - s.start,
    ...(s.kind === 'item' && { ['--lane' as string]: s.lane, ['--lanes' as string]: s.lanes }) })
  const allDay = items.filter(i => i.allDay && i.kind !== 'deadline')
  /** What is drawn is short; what is read out is the whole fact. */
  const text = (title: string, sub: ReactNode, said: string, before = '') => <span className="st-text"><b>{before && <span className="sr-only">{before} </span>}{title}</b><small aria-hidden="true">{sub}</small><span className="sr-only">, {said}</span></span>
  const next = r.stretches.find(s => s.end > now) // the marker stands before it on a phone

  return (
    <section className="road" aria-label="Today, hour by hour">
      {allDay.length > 0 && <p className="road-allday"><span>All day</span>{allDay.map(i => <button key={i.key} type="button" onClick={() => openItem(i)}>{i.title}</button>)}</p>}
      <div className="road-band" style={{ ['--hour' as string]: `${(60 / span) * 100}%` }}>
        <div className="road-hours" aria-hidden="true">{Array.from({ length: span / 60 }, (_, i) => r.from + i * 60).filter(m => m < now - 5 || m > now + span * .04).map(m => <span key={m} className={(m / 60) % 2 ? 'odd' : ''} style={{ left: `${pc(m)}%` }}>{short(m)}{m % 720 === 0 || m === r.from ? (m % 1440 < 720 ? ' AM' : ' PM') : ''}</span>)}</div>
        {past > 0 && <button type="button" className="road-earlier" aria-expanded={earlier} onClick={() => setEarlier(!earlier)}>{earlier ? 'Hide earlier' : `Earlier today: ${past}`}</button>}
        <ol className={earlier ? 'with-past' : ''}>
          {r.stretches.map(s => {
            // An item keeps its own times, also when it began yesterday or ends tomorrow; the road only shows today's part.
            const own = s.kind === 'item' ? s.item : null, crosses = !!own && (localDate(own.start!, tz) !== day || s.end >= 1440)
            const from = formatTime(own ? own.start! : zoned(day, hhmm(s.start), tz), tz), to = own ? formatTime(own.end!, tz) : s.end >= 1440 ? 'midnight' : formatTime(zoned(day, hhmm(s.end), tz), tz), long = minutesLabel(s.end - s.start)
            return (
              <li key={s.key} className={`st st-${s.kind === 'item' ? (s.item.kind === 'block' ? 'work' : 'fixed') : s.kind} ${s.past ? 'past' : ''} ${s === next ? 'next' : ''}`} style={style(s)}>
                <span className="st-time" aria-hidden="true">{short(s.start)}</span>
                {s.kind === 'item' ? (
                  <button type="button" data-task={s.item.kind === 'block' ? s.item.sourceId : undefined} onClick={() => openItem(s.item)} title={`${s.item.title}, ${from} to ${to}`}>
                    {text(s.item.title, `${short(own ? localMinutes(own.start!, tz) : s.start)} to ${crosses ? to : short(s.end)}${s.item.conflict ? ', overlaps' : ''}`, `${from} to ${to}. ${s.item.source === 'external' ? 'Google Calendar' : KIND[s.item.kind]}${s.item.conflict ? ', overlaps another item' : ''}${s.item.done ? ', done' : ''}`)}</button>
                ) : s.kind === 'idea' ? (
                  <button type="button" data-task={s.idea.task.id} onClick={() => onPlace(s.idea.task, s.idea.start, s.idea.minutes)} title={`Suggested: ${s.idea.task.title}, ${from} to ${to}`}>
                    {text(s.idea.task.title, <>{short(s.start)}, {long}<span className="st-hint">, press to place</span></>, `${from} to ${to}, ${s.idea.why}. Place it here`, 'Suggested:')}</button>
                ) : (
                  <button type="button" onClick={() => setGap({ start: s.start, end: s.end })} title={`Free, ${from} to ${to}`}>{text('Free', long, `${from} to ${to}, ${long}. Choose what goes here`)}</button>
                )}
              </li>
            )
          })}
        </ol>
        <div className="road-now" style={{ left: `${pc(now)}%` }} aria-hidden="true"><span>{short(now)}</span></div>
      </div>
      {gap && <GapDialog key={gap.start} gap={gap} day={day} tz={tz} waiting={waiting} soon={soon} onPlace={onPlace} onClose={() => setGap(null)} />}
    </section>
  )
}

/** Puts something in a free stretch, at an exact time. The same by touch, mouse and keyboard, so nothing needs dragging. */
function GapDialog({ gap, day, tz, waiting, soon, onPlace, onClose }: { gap: Slot; day: ISODate; tz: string; waiting: Pick[]; soon: Pick[]; onPlace: (t: Task, start: string, minutes: number) => unknown; onClose: () => void }) {
  const [time, setTime] = useState(hhmm(gap.start))
  const at = Number(time.slice(0, 2)) * 60 + Number(time.slice(3)), room = gap.end - at, ok = time !== '' && at >= gap.start && at < gap.end
  const fits = waiting.filter(w => w.minutes <= room), early = soon.filter(w => w.minutes <= room), long = waiting.filter(w => w.minutes > room)
  const go = (t: Task, m: number) => { onClose(); void onPlace(t, zoned(day, time, tz), m) }
  return (
    <Dialog open onClose={onClose} title={`${clock(gap.start)} to ${clock(gap.end)}`} footer={<>
      <button type="button" className="btn left" disabled={!ok} onClick={() => { onClose(); openEvent(undefined, { start_at: zoned(day, time, tz), end_at: zoned(day, hhmm(Math.min(at + 60, gap.end, 1439)), tz) }) }}>New event here</button>
      <button type="button" className="btn" onClick={onClose}>Leave it free</button></>}>
      <Field label="Start at" error={ok ? undefined : `Choose a time from ${clock(gap.start)} to before ${clock(gap.end)}.`}><input className="input narrow" type="time" value={time} onChange={e => setTime(e.target.value)} /></Field>
      {ok && <section aria-label="Work that fits"><h3 className="group-title">Fits in {minutesLabel(room)}</h3>
        {fits.length ? <ul className="picks">{fits.map((w, i) => <li key={w.task.id}><button type="button" data-focus={i === 0 || undefined} onClick={() => go(w.task, w.minutes)}><span>{w.task.title}</span><span className="fig">{minutesLabel(w.minutes)}</span></button></li>)}</ul> : <p className="small muted">No work for today is short enough.</p>}</section>}
      {ok && early.length > 0 && <section aria-label="Due soon"><h3 className="group-title">Due soon</h3>
        <ul className="picks">{early.map((w, i) => <li key={w.task.id}><button type="button" data-focus={(!fits.length && i === 0) || undefined} onClick={() => go(w.task, w.minutes)}><span>{w.task.title}<small className="muted block">due {dayIn(dueDay(w.task, tz)!, day)}</small></span><span className="fig">{minutesLabel(w.minutes)}</span></button></li>)}</ul></section>}
      {ok && long.length > 0 && room >= 25 && <section aria-label="Longer work"><h3 className="group-title">Start on something longer</h3>
        <ul className="picks">{long.map(w => <li key={w.task.id}><button type="button" onClick={() => go(w.task, room)}><span>{w.task.title}</span><span className="fig">{minutesLabel(room)} of {minutesLabel(w.minutes)}</span></button></li>)}</ul></section>}
    </Dialog>
  )
}
