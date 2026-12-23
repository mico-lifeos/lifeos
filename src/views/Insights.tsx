// Measurements that lead to a decision. Every card says how it is counted, shows its sample size, and stays blank rather than guessing.
import { useMemo, useState, type ReactNode } from 'react'
import { useSettings, useTables } from '../data/store'
import { addDays, formatDate, formatDateTime, minutesLabel, startOfWeek, today } from '../domain/dates'
import { itemsInRange } from '../domain/calendar'
import { METRICS, MIN_ACCURACY_SAMPLE, completedIn, estimateAccuracy, focusBy, habitAdherence, onTime, overdueAge, sessionMinutes, workload } from '../domain/insights'
import { openTask } from '../features/editors'
import { useExternal } from '../features/External'
import { useEditSession } from '../features/Focus'
import { Card, ErrorState, Loading, PageHead, Segmented } from '../ui/ui'
import { useNow } from './useNow'

const How = ({ id }: { id: keyof typeof METRICS }) => <details className="how"><summary>How this is counted</summary><p>{METRICS[id]}</p></details>
const pct = (n: number | null) => (n === null ? '–' : `${Math.round(n * 100)}%`)

export default function Insights() {
  const { data, ready, error, refetch } = useTables('tasks', 'events', 'focus_sessions', 'habits', 'habit_logs', 'subjects')
  const settings = useSettings()
  const { timezone: tz, week_start } = settings
  const now = useNow()
  const [range, setRange] = useState<'7' | '30' | '90'>('30')
  const d0 = today(tz, now), d13 = addDays(d0, 13)
  const external = useExternal(d0, d13)
  const edit = useEditSession()
  const v = useMemo(() => {
    const n = Number(range), from = addDays(d0, 1 - n), before = [addDays(from, -n), addDays(from, -1)] as const
    const done = completedIn(data.tasks, from, d0, tz).length, was = completedIn(data.tasks, before[0], before[1], tz).length
    const minutes = (a: string, b: string) => [...focusBy(data.focus_sessions, a, b, tz, () => null).values()].reduce((x, y) => x + y, 0)
    const bySubject = [...focusBy(data.focus_sessions, from, d0, tz, s => s.subject_id)].map(([id, m]) => { const s = data.subjects.find(x => x.id === id); return { label: s ? s.code ?? s.name : 'No subject', value: m } }).sort((a, b) => b.value - a.value)
    const monday = startOfWeek(d0, week_start)
    const weeks = Array.from({ length: 8 }, (_, i) => { const a = addDays(monday, (i - 7) * 7); return { from: a, value: completedIn(data.tasks, a, addDays(a, 6), tz).length } })
    return { from, done, was, focus: minutes(from, d0), bySubject, weeks, onTime: onTime(data.tasks, from, d0, now, tz), overdue: overdueAge(data.tasks, now, tz),
      load: workload(data.tasks, [...itemsInRange(data.events, [], d0, d13, tz), ...external.items], d0, 14, tz, settings, now), acc: estimateAccuracy(data.tasks, data.focus_sessions), habits: habitAdherence(data.habits, data.habit_logs, from, d0, d0) }
  }, [data, external.items, range, d0, d13, now, tz, week_start, settings])
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading insights" />
  const sessions = data.focus_sessions.filter(s => s.ended_at).sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, 15)

  const heavy = v.load.filter(d => d.demand > d.free)
  const peak = Math.max(60, ...v.load.map(d => Math.max(d.demand, d.free)))
  return (
    <>
      <PageHead title="Insights" sub={`${formatDate(v.from)} to ${formatDate(d0)}, counted from your own records`}>
        <Segmented label="Period" value={range} onChange={setRange} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} />
      </PageHead>

      <div className="tiles figures">
        <Figure label="Tasks completed" value={String(v.done)} note={v.was || v.done ? `${v.was} in the ${range} days before` : 'Nothing completed yet'} how="completed" />
        <Figure label="Finished on time" value={pct(v.onTime.rate)} note={v.onTime.total ? `${v.onTime.met} of ${v.onTime.total} deadlines` : 'No deadlines passed in this period'} how="onTime" />
        <Figure label="Tracked focus" value={v.focus ? minutesLabel(v.focus) : '–'} note={v.focus ? `${minutesLabel(Math.round(v.focus / Number(range)))} a day on average` : 'Start a focus session to track time'} how="focus" />
        <Figure label="Overdue now" value={String(v.overdue.count)} note={v.overdue.count ? `Typically ${v.overdue.median} day${v.overdue.median === 1 ? '' : 's'} late, oldest ${v.overdue.oldest}` : 'All caught up'} how="overdue" tone={v.overdue.count ? 'text-red' : ''} />
      </div>

      <Card title="Work due, next 14 days" count={heavy.length ? `${heavy.length} day${heavy.length === 1 ? '' : 's'} over capacity` : 'Fits your planning hours'}>
        <div className="loadchart" role="img" aria-label={`Estimated work due per day. ${v.load.filter(d => d.demand).map(d => `${formatDate(d.day, { weekday: 'short', day: 'numeric' })}: ${minutesLabel(d.demand)} due, ${minutesLabel(d.free)} free`).join('. ') || 'No work due.'}`}>
          {v.load.map(d => (
            <div key={d.day} className={`lc-day ${d.demand > d.free ? 'over' : ''}`} title={`${formatDate(d.day, { weekday: 'long', month: 'short', day: 'numeric' })}: ${minutesLabel(d.demand)} due (${d.tasks} task${d.tasks === 1 ? '' : 's'}${d.assumed ? `, ${d.assumed} assumed` : ''}), ${minutesLabel(d.free)} free`}>
              <span className="lc-plot"><i className="lc-bar" style={{ height: `${(d.demand / peak) * 100}%` }}>{d.demand > 0 && <b>{d.demand < 60 ? `${d.demand}m` : `${Math.round((d.demand / 60) * 10) / 10}h`}</b>}</i><i className="lc-free" style={{ bottom: `${(d.free / peak) * 100}%` }} /></span>
              <small>{formatDate(d.day, { weekday: 'narrow' })}<br />{Number(d.day.slice(8))}</small>
            </div>
          ))}
        </div>
        <p className="legend"><span><i style={{ background: 'var(--accent)' }} />Estimated work due</span><span><i className="lc-key" />Free time in planning hours</span></p>
        {heavy.length > 0 && <p className="small">Start early on work due {heavy.slice(0, 3).map(d => formatDate(d.day, { weekday: 'long', month: 'short', day: 'numeric' })).join(', ')}.</p>}
        <DataTable head={['Day', 'Work due', 'Free', 'Tasks', 'Without estimate']} rows={v.load.map(d => [formatDate(d.day, { weekday: 'short', month: 'short', day: 'numeric' }), minutesLabel(d.demand), minutesLabel(d.free), d.tasks, d.assumed])} />
        <How id="workload" />
      </Card>

      <div className="grid-2 insights-grid">
        <Card title="Estimates against real time" count={`${v.acc.n} task${v.acc.n === 1 ? '' : 's'}`}>
          {v.acc.ratio !== null ? <><p className="big-num">{(Math.round(v.acc.ratio * 100) / 100).toString()}×</p>
            <p className="small muted">{v.acc.ratio > 1.1 ? 'Work usually takes longer than you plan. “Plan my day” can allow for this.' : v.acc.ratio < 0.9 ? 'You usually finish sooner than you plan.' : 'Your estimates are close to reality.'}</p></>
            : <p className="small muted">Needs {MIN_ACCURACY_SAMPLE} finished tasks with an estimate and tracked time. You have {v.acc.n}.</p>}
          {v.acc.rows.length > 0 && <ul className="rows">{[...v.acc.rows].sort((a, b) => b.task.completed_at!.localeCompare(a.task.completed_at!)).slice(0, 6).map(r => <li key={r.task.id}><button type="button" className="linkish" onClick={() => openTask(r.task.id)}>{r.task.title}</button><span className="small muted num">{minutesLabel(r.actual)} of {minutesLabel(r.task.estimate_min!)}</span></li>)}</ul>}
          <How id="accuracy" />
        </Card>
        <Card title="Focus by subject" count={v.focus ? minutesLabel(v.focus) : undefined}>
          {v.bySubject.length ? <Bars rows={v.bySubject} format={minutesLabel} /> : <p className="small muted">No tracked time in this period.</p>}
          {sessions.length > 0 && <details className="how"><summary>Recent sessions</summary><ul className="rows">{sessions.map(s => { const name = data.tasks.find(t => t.id === s.task_id)?.title ?? 'No task'; return (
            <li key={s.id}><span style={{ minWidth: 0 }}>{name}<span className="small muted" style={{ display: 'block' }}>{formatDateTime(s.started_at, tz)} · {minutesLabel(sessionMinutes(s))}</span></span>
              <button type="button" className="btn btn-sm btn-ghost" aria-label={`Change session: ${name}, ${formatDateTime(s.started_at, tz)}`} onClick={() => void edit(s, name)}>Change</button></li>) })}</ul></details>}
          <How id="focus" />
        </Card>
        <Card title="Completed per week" count="Last 8 weeks">
          <Bars rows={v.weeks.map(w => ({ label: formatDate(w.from), value: w.value }))} format={String} />
          <How id="completed" />
        </Card>
        <Card title="Habits" count={v.habits.planned ? `${v.habits.done} of ${v.habits.planned} days` : undefined}>
          {v.habits.rate !== null ? <><p className="big-num">{pct(v.habits.rate)}</p><p className="small muted">of planned days logged. If this stays low, plan fewer days rather than trying harder.</p></> : <p className="small muted">No habits in this period.</p>}
          <How id="habits" />
        </Card>
      </div>
    </>
  )
}

function Figure({ label, value, note, how, tone = '' }: { label: string; value: string; note: string; how: keyof typeof METRICS; tone?: string }) {
  return <section className="card figure" aria-label={label}><h2 className="small">{label}</h2><p className={`big-num ${tone}`}>{value}</p><p className="small muted">{note}</p><How id={how} /></section>
}
/** Horizontal bars with the value written at each end; one hue because there is one measure. */
function Bars({ rows, format }: { rows: { label: string; value: number }[]; format: (n: number) => string }) {
  const max = Math.max(1, ...rows.map(r => r.value))
  return <ul className="hbars">{rows.map(r => <li key={r.label}><span className="small">{r.label}</span><span className="hb-track"><i style={{ width: `${(r.value / max) * 100}%` }} /></span><span className="small num">{format(r.value)}</span></li>)}</ul>
}
function DataTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return <details className="how"><summary>Show as a table</summary><div className="table-wrap"><table className="data"><thead><tr>{head.map((h, i) => <th key={h} className={i ? 'num' : ''}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? 'num' : ''}>{c}</td>)}</tr>)}</tbody></table></div></details>
}
