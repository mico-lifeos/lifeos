// Measurements that lead to a decision. Every card says how it is counted, shows its sample size, and stays blank rather than guessing.
import { useMemo, useState } from 'react'
import { useSettings, useTables } from '../data/store'
import { addDays, formatDate, formatDateTime, minutesLabel, startOfWeek, today } from '../domain/dates'
import { METRICS, MIN_ACCURACY_SAMPLE, completedIn, estimateAccuracy, focusBy, habitAdherence, onTime, overdueAge, sessionMinutes, paceFactor } from '../domain/insights'
import { openTask } from '../features/editors'
import { useEditSession } from '../features/Focus'
import { Card, ErrorState, Loading, PageHead, Segmented } from '../ui/ui'
import { useNow } from './useNow'

const How = ({ id }: { id: keyof typeof METRICS }) => <details className="how"><summary>How this is counted</summary><p>{METRICS[id]}</p></details>
const pct = (n: number | null) => (n === null ? '–' : `${Math.round(n * 100)}%`)

export default function Insights() {
  const { data, ready, error, refetch } = useTables('tasks', 'focus_sessions', 'habits', 'habit_logs', 'subjects')
  const { timezone: tz, week_start } = useSettings()
  const now = useNow()
  const [range, setRange] = useState<'7' | '30' | '90'>('30')
  const d0 = today(tz, now)
  const edit = useEditSession()
  const v = useMemo(() => {
    const n = Number(range), from = addDays(d0, 1 - n), before = [addDays(from, -n), addDays(from, -1)] as const
    const done = completedIn(data.tasks, from, d0, tz).length, was = completedIn(data.tasks, before[0], before[1], tz).length
    const minutes = (a: string, b: string) => [...focusBy(data.focus_sessions, a, b, tz, () => null).values()].reduce((x, y) => x + y, 0)
    const bySubject = [...focusBy(data.focus_sessions, from, d0, tz, s => s.subject_id)].map(([id, m]) => { const s = data.subjects.find(x => x.id === id); return { label: s ? s.code ?? s.name : 'No subject', value: m } }).sort((a, b) => b.value - a.value)
    const monday = startOfWeek(d0, week_start)
    const weeks = Array.from({ length: 8 }, (_, i) => { const a = addDays(monday, (i - 7) * 7); return { from: a, value: completedIn(data.tasks, a, addDays(a, 6), tz).length } })
    return { from, done, was, focus: minutes(from, d0), bySubject, weeks, onTime: onTime(data.tasks, from, d0, now, tz), overdue: overdueAge(data.tasks, now, tz),
      acc: estimateAccuracy(data.tasks, data.focus_sessions), habits: habitAdherence(data.habits, data.habit_logs, from, d0, d0) }
  }, [data, range, d0, now, tz, week_start])
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading insights" />
  const sessions = data.focus_sessions.filter(s => s.ended_at).sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, 15)

  return (
    <>
      <PageHead title="Measures" sub={`${formatDate(v.from)} to ${formatDate(d0)}, counted from your own records`}>
        <Segmented label="Period" value={range} onChange={setRange} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} />
      </PageHead>

      <div className="tiles figures">
        <Figure label="Tasks completed" value={String(v.done)} note={v.was || v.done ? `${v.was} in the ${range} days before` : 'Nothing completed yet'} how="completed" />
        <Figure label="Finished on time" value={pct(v.onTime.rate)} note={v.onTime.total ? `${v.onTime.met} of ${v.onTime.total} deadlines` : 'No deadlines passed in this period'} how="onTime" />
        <Figure label="Tracked focus" value={v.focus ? minutesLabel(v.focus) : '–'} note={v.focus ? `${minutesLabel(Math.round(v.focus / Number(range)))} a day on average` : 'Start a focus session to track time'} how="focus" />
        <Figure label="Overdue now" value={String(v.overdue.count)} note={v.overdue.count ? `Typically ${v.overdue.median} day${v.overdue.median === 1 ? '' : 's'} late, oldest ${v.overdue.oldest}` : 'All caught up'} how="overdue" tone={v.overdue.count ? 'text-red' : ''} />
      </div>

      <div className="grid-2 insights-grid">
        <Card title="Estimates against real time" count={`${v.acc.n} task${v.acc.n === 1 ? '' : 's'}`}>
          {v.acc.ratio !== null ? <><p className="big-num">{paceFactor(data.tasks, data.focus_sessions)}×</p>
            <p className="small muted">{v.acc.ratio > 1.1 ? 'Work usually takes longer than you plan. The times suggested on Now allow for this.' : v.acc.ratio < 0.9 ? 'You usually finish sooner than you plan.' : 'Your estimates are close to reality.'}</p></>
            : <p className="small muted">Needs {MIN_ACCURACY_SAMPLE} finished tasks with an estimate and tracked time. You have {v.acc.n}.</p>}
          {v.acc.rows.length > 0 && <ul className="rows">{[...v.acc.rows].sort((a, b) => b.task.completed_at!.localeCompare(a.task.completed_at!)).slice(0, 6).map(r => <li key={r.task.id}><button type="button" className="linkish" onClick={() => openTask(r.task.id)}>{r.task.title}</button><span className="small muted num">{minutesLabel(r.actual)} of {minutesLabel(r.task.estimate_min!)}</span></li>)}</ul>}
          <How id="accuracy" />
        </Card>
        <Card title="Focus by subject" count={v.focus ? minutesLabel(v.focus) : undefined}>
          {v.bySubject.length ? <Bars rows={v.bySubject} format={minutesLabel} /> : <p className="small muted">No tracked time in this period.</p>}
          {sessions.length > 0 && <details className="how"><summary>Recent sessions</summary><ul className="rows">{sessions.map(s => { const name = data.tasks.find(t => t.id === s.task_id)?.title ?? 'No task'; return (
            <li key={s.id}><span style={{ minWidth: 0 }}>{name}<span className="small muted" style={{ display: 'block' }}>{formatDateTime(s.started_at, tz)}, {minutesLabel(sessionMinutes(s))}</span></span>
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
