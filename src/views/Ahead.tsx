// Ahead: two weeks of work against the time each day really has, and one action that evens it out.
import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { loadSentence } from '../domain/brief'
import { itemsInRange } from '../domain/calendar'
import { addDays, dayLabel, formatDate, formatTime, glue, minutesLabel, relativeDay, today, weekday } from '../domain/dates'
import { ahead, applyMoves, level, workDay, type DayLine, type Move } from '../domain/level'
import { compareTasks, dueDay, isOpen } from '../domain/tasks'
import type { ISODate, Subject, Project, Task } from '../domain/types'
import { openItem, openTask } from '../features/editors'
import { useExternal } from '../features/External'
import { swatch } from '../features/TaskRow'
import { ErrorState, Loading } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'

const DAYS = 14
const hours = (m: number) => (m < 60 ? `${m}m` : `${Math.round((m / 60) * 10) / 10}h`)

export default function Ahead() {
  const { data, ready, error, refetch } = useTables('tasks', 'events', 'academic_requirements', 'subjects', 'projects')
  const settings = useSettings()
  const tz = settings.timezone
  const write = useWrite()
  const now = useNow()
  const d0 = today(tz, now)
  const [weeks, setWeeks] = useState(0)
  const [moves, setMoves] = useState<Move[] | null>(null)
  // The buttons change with the preview: the focus goes to the first of the new ones, and the result is read out.
  const acts = useRef<HTMLDivElement>(null), refocus = useRef(false)
  useEffect(() => { if (refocus.current) { refocus.current = false; acts.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus() } }, [moves])
  const preview = (m: Move[] | null) => { refocus.current = true; setMoves(m) }
  const [busy, setBusy] = useState(false)
  const from = addDays(d0, weeks * 7), to = addDays(from, DAYS - 1)
  const external = useExternal(from, to)
  const lines = useMemo(() => ahead({ tasks: data.tasks, items: [...itemsInRange(data.events, data.tasks, from, to, tz), ...external.items], reqs: data.academic_requirements, from, days: DAYS, now, tz, settings }), [data.tasks, data.events, data.academic_requirements, external.items, from, to, now, tz, settings])
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading the days ahead" />

  // A preview whose task changed meanwhile is dropped rather than kept half true.
  const live = moves?.filter(m => lines.some(l => l.day === m.from && l.work.some(w => w.task.id === m.task.id && w.task.updated_at === m.task.updated_at))) ?? null
  const shown = live ? applyMoves(lines, live) : lines
  const say = loadSentence(shown, d0, live ? live.length : null)
  const over = lines.some(l => l.over > 0)
  const top = Math.max(settings.daily_limit * 1.25, ...shown.map(l => l.committed + Math.max(l.total, l.capacity)))
  const open = data.tasks.filter(t => isOpen(t) && !t.parent_id)
  const dayless = open.filter(t => workDay(t, d0, tz) === null).sort(compareTasks(now, tz)), later = open.filter(t => { const d = workDay(t, d0, tz); return d && d > to }).length

  async function keep() {
    const list = live!
    setBusy(true)
    const saved = await Promise.all(list.map(m => write.update('tasks', m.task.id, { focus_date: m.to })))
    setBusy(false); preview(null)
    const n = saved.filter(Boolean).length
    if (n) toast({ message: `${n} task${n === 1 ? '' : 's'} moved. Deadlines are unchanged.`, action: { label: 'Undo', run: () => list.forEach((m, i) => { if (saved[i]) void write.update('tasks', m.task.id, { focus_date: m.task.focus_date }, { force: true }) }) } })
  }

  return (
    <div className="ahead">
      <header className="say">
        <h1><mark>{glue(say.mark)}</mark>{glue(say.rest)}</h1>
        <p className="sr-only" role="status">{live ? `${say.mark}${say.rest}` : ''}</p>
        <p className="say-line">{live ? 'Only the day you work on it changes. Deadlines stay, and nothing is saved until you keep it.'
          : over ? 'Levelling moves whole tasks to the nearest day with room, never past a deadline.' : `A full day is ${minutesLabel(settings.daily_limit)} of work, less when classes take the time.`}</p>
        <div className="row" ref={acts}>
          {live ? <>{live.length > 0 && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void keep()}>{busy ? 'Saving…' : 'Keep these moves'}</button>}<button type="button" className="btn" onClick={() => preview(null)}>{live.length ? 'Put everything back' : 'OK'}</button></>
            : over && <button type="button" className="btn btn-primary" onClick={() => preview(level(lines, d0, tz))}>Level the load</button>}
          <span className="spacer" />
          <span className="pager"><button type="button" className="icon-btn" aria-label="A week earlier" disabled={weeks === 0} onClick={() => { setMoves(null); setWeeks(w => w - 1) }}><ChevronLeft size={18} /></button>
          <span className="fig" aria-live="polite">{formatDate(from)} to {formatDate(to)}</span>
          <button type="button" className="icon-btn" aria-label="A week later" onClick={() => { setMoves(null); setWeeks(w => w + 1) }}><ChevronRight size={18} /></button></span>
        </div>
        {live && live.length > 0 && <ul className="moves" aria-label="Suggested moves">{live.map(m => <li key={m.task.id}><b>{m.task.title}</b> <span className="fig">from {dayLabel(m.from)} to {dayLabel(m.to)}</span></li>)}</ul>}
      </header>
      {external.error && <p className="note warn" role="status">{external.error}</p>}

      <div className="days">{shown.map(l => <Day key={l.day} l={l} top={top} d0={d0} tz={tz} moves={live} subjects={data.subjects} projects={data.projects} />)}</div>
      <p className="legend"><span><i className="lg-work" />Work</span><span><i className="lg-class" />Classes and events</span><span><i className="lg-over" />Over</span><span><i className="lg-limit" />What the day can take</span></p>
      <details className="how"><summary>Show as a table</summary><div className="table-wrap"><table className="data">
        <thead><tr><th>Day</th><th className="num">Work</th><th className="num">Room</th><th className="num">Classes and events</th><th className="num">Over</th><th>Tasks</th></tr></thead>
        <tbody>{shown.map(l => <tr key={l.day}><td>{formatDate(l.day, { weekday: 'short', month: 'short', day: 'numeric' })}</td><td className="num">{minutesLabel(l.total)}</td><td className="num">{minutesLabel(l.capacity)}</td><td className="num">{minutesLabel(l.committed)}</td><td className="num">{l.over ? minutesLabel(l.over) : 'no'}</td><td>{[...l.moments, ...l.work.map(w => w.task)].map(t => t.title).join(', ')}</td></tr>)}</tbody>
      </table></div></details>

      {(dayless.length > 0 || later > 0) && <section className="card dayless" aria-labelledby="dayless"><div className="card-head"><h2 id="dayless">No day yet</h2><span className="count">{dayless.length}</span></div>
        <p className="muted small">Open one to choose the day you will work on it.{later > 0 && ` ${later} more ${later === 1 ? 'is' : 'are'} set for after ${formatDate(to)}.`}</p>
        <ul className="chips">{dayless.map(t => <li key={t.id}><Chip t={t} minutes={t.estimate_min ?? settings.default_estimate} subjects={data.subjects} projects={data.projects} /></li>)}</ul></section>}
    </div>
  )
}

function Chip({ t, minutes, subjects, projects, was, moment }: { t: Task; minutes: number; subjects: Subject[]; projects: Project[]; was?: ISODate; moment?: boolean }) {
  const s = subjects.find(x => x.id === t.subject_id), p = projects.find(x => x.id === t.project_id)
  const of = s ? s.code ?? s.name : p?.name
  return <button type="button" className={`chip ${was ? 'moved' : ''} ${moment ? 'moment' : ''}`} onClick={() => openTask(t.id)}><b>{t.title}</b>
    <small>{s && swatch(s.color)}{[of, moment ? 'on this day' : minutesLabel(minutes), was && `from ${dayLabel(was)}`].filter(Boolean).join(', ')}</small></button>
}

function Day({ l, top, d0, tz, moves, subjects, projects }: { l: DayLine; top: number; d0: ISODate; tz: string; moves: Move[] | null; subjects: Subject[]; projects: Project[] }) {
  const pc = (m: number) => `${(m / top) * 100}%`, inside = Math.min(l.total, l.capacity)
  const name = formatDate(l.day, { weekday: 'long', month: 'long', day: 'numeric' })
  return (
    <section className={`day ${weekday(l.day) % 6 === 0 ? 'weekend' : ''} ${l.day === d0 ? 'is-today' : ''} ${l.over ? 'is-over' : ''}`} aria-label={`${name}: ${minutesLabel(l.total)} of work, room for ${minutesLabel(l.capacity)}${l.over ? `, ${minutesLabel(l.over)} over` : ''}`}>
      <h2><span>{relativeDay(l.day, d0) === 'Today' ? 'Today' : formatDate(l.day, { weekday: 'short' })}</span> {Number(l.day.slice(8))}{Number(l.day.slice(8)) === 1 && <small> {formatDate(l.day, { month: 'short' })}</small>}</h2>
      <div className="bars" aria-hidden="true" style={{ ['--c' as string]: pc(l.committed), ['--w' as string]: pc(inside), ['--o' as string]: pc(l.over), ['--cap' as string]: pc(l.committed + l.capacity) }}>
        <i className="b-class" /><i className="b-work" />{l.over > 0 && <i className="b-over" />}<i className="b-limit" />
      </div>
      <p className="day-sum fig">{l.total ? <>{hours(l.total)}<span className="muted"> of {hours(l.capacity)}</span></> : <span className="muted">{l.capacity ? 'free' : 'no room'}</span>}</p>
      <ul className="day-list">
        {l.moments.map(t => <li key={t.id}><Chip t={t} minutes={0} moment subjects={subjects} projects={projects} /></li>)}
        {l.work.map(w => <li key={w.task.id}><Chip t={w.task} minutes={w.minutes} was={moves?.find(m => m.task.id === w.task.id)?.from} subjects={subjects} projects={projects} />{dueDay(w.task, tz) === l.day && <span className="sr-only">Due this day</span>}</li>)}
        {l.fixed.map(i => <li key={i.key}><button type="button" className="fixed" onClick={() => openItem(i)}><span className="fig">{i.allDay ? 'All day' : formatTime(i.start!, tz).replace(':00', '')}</span> {i.title}</button></li>)}
      </ul>
    </section>
  )
}
