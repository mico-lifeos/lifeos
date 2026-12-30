import { useState } from 'react'
import { Check } from 'lucide-react'
import { useSettings, useWrite } from '../data/store'
import { addDays, formatDate, startOfWeek } from '../domain/dates'
import { loggedOn, weekStatus } from '../domain/habits'
import { stableId } from '../domain/ids'
import type { Habit, HabitLog, ISODate } from '../domain/types'

/** Marks or clears a day. The log id comes from the habit and date, so two devices cannot record the same day twice. */
export function useHabitLog(logs: HabitLog[]) {
  const write = useWrite()
  return (h: Habit, day: ISODate, amount: number | null = null) => {
    const log = loggedOn(h, logs, day)
    if (log && amount === null) return write.remove('habit_logs', [log.id])
    if (log) return write.update('habit_logs', log.id, { amount })
    return write.insert('habit_logs', [{ id: stableId('habit', h.id, day), habit_id: h.id, log_date: day, amount }])
  }
}

/** One habit with its week. `pick` shows seven day buttons; otherwise only today is a control. */
export function HabitRow({ habit: h, logs, today, pick, trend, side }: { habit: Habit; logs: HabitLog[]; today: ISODate; pick?: boolean; trend?: boolean; side?: React.ReactNode }) {
  const { week_start } = useSettings()
  const log = useHabitLog(logs)
  const w = weekStatus(h, logs, today, week_start)
  const now = loggedOn(h, logs, today)
  const [amount, setAmount] = useState('')
  const shown = amount || (now?.amount?.toString() ?? '')
  const saveAmount = () => { const n = Number(amount); if (amount && Number.isFinite(n) && n >= 0) void log(h, today, n); setAmount('') }
  return (
    <li className={`habit ${pick ? 'pick' : ''}`} style={{ ['--k' as string]: `var(--${h.color})` }}>
      {!pick && <button type="button" role="checkbox" aria-checked={!!now} aria-label={`${h.name}, today`} className="habit-check" onClick={() => void log(h, today)}><Check size={16} strokeWidth={3} aria-hidden="true" /></button>}
      <div className="habit-main"><span className="habit-name">{h.name}</span><span className="small muted">{w.done} of {w.target} this week</span></div>
      {h.unit && <label className="habit-amount small muted"><input className="input num" inputMode="decimal" aria-label={`${h.name}: ${h.unit} today`} value={shown} onChange={e => setAmount(e.target.value)} onBlur={saveAmount} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />{h.unit}</label>}
      {pick ? (
        <div className="habit-week" role="group" aria-label={`${h.name}, this week`}>
          {w.days.map(d => (
            <button key={d.day} type="button" role="checkbox" aria-checked={!!d.log} disabled={d.day > today || d.day < h.start_date} className={`${d.planned ? '' : 'extra'}${d.day === today ? ' now' : ''}`}
              aria-label={formatDate(d.day, { weekday: 'long', month: 'short', day: 'numeric' })} onClick={() => void log(h, d.day)}><span aria-hidden="true">{formatDate(d.day, { weekday: 'narrow' })}</span></button>
          ))}
        </div>
      ) : (
        <span className="habit-dots" aria-hidden="true">{w.days.map(d => <i key={d.day} className={`${d.log ? 'on' : ''} ${d.day === today ? 'now' : ''} ${d.planned ? '' : 'extra'}`} />)}</span>
      )}
      {side}
      {trend && h.unit && <Trend h={h} logs={logs} today={today} weekStart={week_start} />}
    </li>
  )
}

/** Twelve weekly totals. Shows what was entered and says nothing about whether it is good for you. */
function Trend({ h, logs, today, weekStart }: { h: Habit; logs: HabitLog[]; today: ISODate; weekStart: 0 | 1 | 6 }) {
  const first = addDays(startOfWeek(today, weekStart), -77)
  const weeks = Array.from({ length: 12 }, (_, i) => { const from = addDays(first, i * 7), to = addDays(from, 6); return { from, sum: logs.filter(l => l.habit_id === h.id && l.log_date >= from && l.log_date <= to).reduce((n, l) => n + (l.amount ?? 0), 0) } })
  const top = Math.max(...weeks.map(w => w.sum)), n = (v: number) => `${Math.round(v * 10) / 10} ${h.unit}`
  if (!top) return null
  return <div className="trend"><div className="trend-bars" role="img" aria-label={`${h.name}, ${h.unit} per week for 12 weeks: ${weeks.map(w => `${formatDate(w.from)} ${n(w.sum)}`).join(', ')}`}>{weeks.map(w => <i key={w.from} title={`Week of ${formatDate(w.from)}: ${n(w.sum)}`} style={{ height: `${(w.sum / top) * 100}%` }} />)}</div>
    <p className="small muted"><span>12 weeks</span><span>most in a week {n(top)}</span><span>this week {n(weeks[11].sum)}</span></p></div>
}
