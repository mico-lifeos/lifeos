// "Plan my day": proposes time blocks around fixed commitments. Nothing is saved until accepted, and accepting can be undone.
import { useMemo, useState } from 'react'
import { useSettings, useTables, useWrite } from '../data/store'
import { formatTime, minutesLabel, relativeDay, today } from '../domain/dates'
import type { CalItem } from '../domain/calendar'
import { MIN_ACCURACY_SAMPLE, estimateAccuracy, paceFactor } from '../domain/insights'
import { planDay } from '../domain/plan'
import type { ISODate } from '../domain/types'
import { Dialog, Empty } from '../ui/ui'
import { toast } from '../ui/toast'

export function PlanDay({ day, items, onClose }: { day: ISODate; items: CalItem[]; onClose: () => void }) {
  const { data } = useTables('tasks', 'focus_sessions')
  const settings = useSettings()
  const tz = settings.timezone
  const write = useWrite()
  const [now] = useState(() => new Date())
  const [off, setOff] = useState<Set<string>>(new Set())
  const [pace, setPace] = useState(true)
  const [busy, setBusy] = useState(false)
  const factor = paceFactor(data.tasks, data.focus_sessions)
  const sample = estimateAccuracy(data.tasks, data.focus_sessions).n
  // Leaving a task out frees its time for the others.
  const plan = useMemo(() => planDay({ tasks: data.tasks.filter(t => !off.has(t.id)), items, day, now, tz, settings, factor: pace ? factor : 1 }), [data.tasks, off, items, day, now, tz, settings, factor, pace])
  const left = data.tasks.filter(t => off.has(t.id))

  async function accept() {
    setBusy(true)
    const before = plan.blocks.map(b => b.task)
    const saved = await Promise.all(plan.blocks.map(b => write.update('tasks', b.task.id, { scheduled_start: b.start, scheduled_end: b.end })))
    setBusy(false)
    const n = saved.filter(Boolean).length
    if (!n) return
    toast({ message: `${n} block${n === 1 ? '' : 's'} added to your schedule`, action: { label: 'Undo', run: () => { before.forEach((t, i) => { if (saved[i]) void write.update('tasks', t.id, { scheduled_start: t.scheduled_start, scheduled_end: t.scheduled_end }, { force: true }) }) } } })
    onClose()
  }

  return (
    <Dialog open onClose={onClose} title={`Plan ${relativeDay(day, today(tz)).toLowerCase()}`} wide footer={<>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={busy || !plan.blocks.length} onClick={accept}>{busy ? 'Saving…' : `Add ${plan.blocks.length || ''} to schedule`}</button>
    </>}>
      <p className="small muted">Fills free time between {clock(settings.plan_start)} and {clock(settings.plan_end)}, most pressing first and in time for deadlines, with 10-minute gaps. Classes and events stay where they are.</p>
      {factor !== 1 && <label className="check small"><input type="checkbox" checked={pace} onChange={e => setPace(e.target.checked)} />Use my usual pace: work takes about {factor}× my estimate ({sample} tracked tasks)</label>}
      {factor === 1 && sample > 0 && sample < MIN_ACCURACY_SAMPLE && <p className="small muted">Track {MIN_ACCURACY_SAMPLE - sample} more finished task{MIN_ACCURACY_SAMPLE - sample === 1 ? '' : 's'} and plans will adjust to your real pace.</p>}
      {plan.blocks.length ? (
        <ol className="plan-list">
          {plan.blocks.map(b => (
            <li key={b.task.id}>
              <span className="num plan-time">{formatTime(b.start, tz)}<br /><span className="muted">{formatTime(b.end, tz)}</span></span>
              <span className="plan-body"><strong>{b.task.title}</strong>
                <span className="small muted">{b.why} · {minutesLabel(b.minutes)}{b.assumed ? ' (assumed, no estimate)' : ''}{b.partial ? ` of ${minutesLabel(b.partial)}: the longest gap left` : ''}</span></span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setOff(s => new Set(s).add(b.task.id))} aria-label={`Leave out ${b.task.title}`}>Leave out</button>
            </li>
          ))}
        </ol>
      ) : <Empty title="Nothing to place">{plan.unplaced.length ? 'The work below has no place today; each line says why.' : 'Work for this day already has a time, or there is none.'}</Empty>}
      {plan.unplaced.length > 0 && <section aria-label="Not placed"><h3 className="small strong">Not placed</h3>
        <ul className="plan-rest">{plan.unplaced.map(u => <li key={u.task.id}><span>{u.task.title}</span><span className="small muted">{u.why}</span></li>)}</ul></section>}
      {left.length > 0 && <section aria-label="Left out"><h3 className="small strong">Left out</h3>
        <ul className="plan-rest">{left.map(t => <li key={t.id}><span>{t.title}</span><button type="button" className="btn btn-sm btn-ghost" onClick={() => setOff(s => { const n = new Set(s); n.delete(t.id); return n })}>Put back</button></li>)}</ul></section>}
    </Dialog>
  )
}
export const clock = (m: number) => { const h = Math.floor(m / 60) % 24; return `${h % 12 || 12}${m % 60 ? `:${String(m % 60).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}` }
