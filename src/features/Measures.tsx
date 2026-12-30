// Plans against reality, and the measures of a period, in sentences and figures. Every definition stands in domain/insights;
// what cannot be known from the records stays blank instead of being guessed.
import { useMemo, useState, type CSSProperties } from 'react'
import { useWorld } from '../app/world'
import { addDays, formatDate, formatDateTime, minutesLabel, startOfWeek } from '../domain/dates'
import { METRICS, MIN_ACCURACY_SAMPLE, completedIn, focusBy, habitAdherence, onTime, overdueAge, sessionMinutes } from '../domain/insights'
import { many } from '../domain/words'
import { Segmented } from '../ui/ui'
import { openTask } from './editors'
import { useEditSession } from './Focus'

const share = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`)

export function Estimates() {
  const { v } = useWorld(), acc = useMemo(() => v.accuracy(), [v]), off = Math.round(((acc.ratio ?? 1) - 1) * 100)
  const rows = [...acc.rows].sort((a, b) => b.task.completed_at!.localeCompare(a.task.completed_at!)).slice(0, 6), most = Math.max(1, ...rows.map(r => Math.max(r.actual, r.task.estimate_min!)))
  return (
    <section id="estimates" aria-labelledby="estimates-say">
      <h2 id="estimates-say">{acc.ratio === null ? 'Not enough timed work yet to compare plans with reality.' : Math.abs(off) < 5 ? <>Work takes you <b>about as long</b> as you plan.</> : <>Work takes you <b>{Math.abs(off)}% {off > 0 ? 'longer' : 'less time'}</b> than you plan.</>}</h2>
      {rows.length > 0 && <ul className="versus">{rows.map(({ task, actual }) => {
        const plan = task.estimate_min!, w = (m: number) => ({ width: `${(m / most) * 100}%` })
        return <li key={task.id}><button type="button" onClick={() => openTask(task.id)}><b>{task.title}</b></button>
          <span className="track" aria-hidden="true"><i className="planned" style={w(Math.min(plan, actual))} />{actual > plan ? <i className="extra" style={w(actual - plan)} /> : <i className="saved" style={w(plan - actual)} />}</span>
          <span className="num">{minutesLabel(plan)} planned, took {minutesLabel(actual)}</span></li>
      })}</ul>}
      <p className="hint">{acc.ratio === null ? `It takes ${MIN_ACCURACY_SAMPLE} finished tasks that had an estimate and a timer. So far there ${acc.n === 1 ? 'is' : 'are'} ${acc.n}.` : `Median of ${acc.n} finished tasks that had an estimate and a timer.`}</p>
    </section>
  )
}

export function Measures() {
  const { v } = useWorld(), edit = useEditSession(), [range, setRange] = useState('30'), { db, D0: d0, now, tz } = v
  const m = useMemo(() => {
    const days = Number(range), from = addDays(d0, 1 - days), monday = startOfWeek(d0, v.S.week_start), sessions = db.focus_sessions
    const minutes = (key: (id: string | null) => string | null) => focusBy(sessions, from, d0, tz, s => key(s.subject_id))
    return {
      done: completedIn(db.tasks, from, d0, tz).length, was: completedIn(db.tasks, addDays(from, -days), addDays(from, -1), tz).length,
      onTime: onTime(db.tasks, from, d0, now, tz), late: overdueAge(db.tasks, now, tz), habits: habitAdherence(db.habits, db.habit_logs, from, d0, d0),
      focus: minutes(() => null).get(null) ?? 0,
      bySubject: [...minutes(id => id)].map(([id, value]) => { const s = db.subjects.find(x => x.id === id); return { label: s ? s.code ?? s.name : 'No subject', value } }).sort((a, b) => b.value - a.value),
      weeks: Array.from({ length: 8 }, (_, i) => { const a = addDays(monday, (i - 7) * 7); return { label: formatDate(a), value: completedIn(db.tasks, a, addDays(a, 6), tz).length } }),
      recent: sessions.filter(s => s.ended_at).sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, 15),
    }
  }, [v, db, d0, now, tz, range])
  const more = m.done - m.was, before = `the ${range} days before`
  return (
    <section id="measures" aria-labelledby="measures-say">
      <h2 id="measures-say">{m.done || m.was ? <><b>{many(m.done, 'task')}</b> done in the last {range} days, {more ? `${Math.abs(more)} ${more > 0 ? 'more' : 'fewer'} than in ${before}.` : `as many as in ${before}.`}</> : `Nothing was finished in the last ${range} days.`}</h2>
      <div className="tools"><Segmented label="Period" value={range} onChange={setRange} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']]} /></div>
      <dl className="figures">
        <div><dt>On time</dt><dd className="num">{share(m.onTime.rate)}</dd><dd>{m.onTime.total ? `${m.onTime.met} of ${many(m.onTime.total, 'deadline')}` : 'No deadlines passed in this period'}</dd></div>
        <div><dt>Late now</dt><dd className={`num${m.late.count ? ' late' : ''}`}>{m.late.count}</dd><dd>{m.late.count ? `Typically ${many(m.late.median ?? 0, 'day')} late, oldest ${m.late.oldest}` : 'All caught up'}</dd></div>
        <div><dt>Tracked focus</dt><dd className="num">{m.focus ? minutesLabel(m.focus) : '–'}</dd><dd>{m.focus ? `${minutesLabel(Math.round(m.focus / Number(range)))} a day on average` : 'Start a focus session to track time'}</dd></div>
        <div><dt>Habits</dt><dd className="num">{share(m.habits.rate)}</dd><dd>{m.habits.rate === null ? 'No habits in this period' : `${m.habits.done} of ${many(m.habits.planned, 'planned day')} logged.${m.habits.rate < .6 ? ' If this stays low, plan fewer days rather than trying harder.' : ''}`}</dd></div>
      </dl>
      <div className="cols">
        <Bars name="Done per week" rows={m.weeks} />
        {m.bySubject.length > 0 ? <Bars name="Focus by subject" rows={m.bySubject} format={minutesLabel} /> : <div><h3>Focus by subject</h3><p className="hint">No tracked time in this period.</p></div>}
      </div>
      <div className="more-of">
        {m.recent.length > 0 && <details><summary>Recent focus sessions</summary><ul className="lines">{m.recent.map(s => {
          const name = db.tasks.find(t => t.id === s.task_id)?.title ?? 'No task', when = formatDateTime(s.started_at, tz)
          return <li key={s.id}><span><b>{name}</b> {when}, {minutesLabel(sessionMinutes(s))}</span><button type="button" className="text" aria-label={`Change session: ${name}, ${when}`} onClick={() => void edit(s, name)}>Change</button></li>
        })}</ul></details>}
        <details><summary>How this is counted</summary><dl className="meanings">{([['completed', 'Done'], ['onTime', 'On time'], ['overdue', 'Late'], ['accuracy', 'Estimates against real time'], ['focus', 'Tracked focus'], ['habits', 'Habits']] as [keyof typeof METRICS, string][]).map(([id, name]) => <div key={id}><dt>{name}</dt><dd>{METRICS[id]}</dd></div>)}</dl></details>
      </div>
    </section>
  )
}

/** Horizontal bars with the value written at each end; one colour, because there is one measure. */
function Bars({ name, rows, format = String }: { name: string; rows: { label: string; value: number }[]; format?: (n: number) => string }) {
  const most = Math.max(1, ...rows.map(r => r.value))
  return <div><h3>{name}</h3><ul className="bars">{rows.map(r => <li key={r.label}><span>{r.label}</span><i aria-hidden="true" style={{ '--w': r.value / most } as CSSProperties} /><span className="num">{format(r.value)}</span></li>)}</ul></div>
}
