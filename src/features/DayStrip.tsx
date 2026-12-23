// The planning window as one bar: commitments, planned work and what is free, with the current time marked.
import { busySlots, type DayLoad, type PlanSettings } from '../domain/plan'
import type { CalItem } from '../domain/calendar'
import { minutesLabel } from '../domain/dates'
import type { ISODate } from '../domain/types'
import { clock } from './PlanDay'

export function DayStrip({ items, day, load, nowMin, settings }: { items: CalItem[]; day: ISODate; load: DayLoad; nowMin: number; settings: PlanSettings }) {
  const win = { start: settings.plan_start, end: settings.plan_end }, span = win.end - win.start
  const pos = (m: number) => `${((m - win.start) / span) * 100}%`
  const fixed = busySlots(items.filter(i => i.kind !== 'block'), day, win), blocks = busySlots(items.filter(i => i.kind === 'block'), day, win)
  const total = (s: { start: number; end: number }[]) => s.reduce((n, x) => n + x.end - x.start, 0)
  const over = nowMin >= win.end
  return (
    <div className="daystrip">
      <div className="ds-bar" role="img" aria-label={`Planning hours ${clock(win.start)} to ${clock(win.end)}: ${minutesLabel(total(fixed))} of classes and events, ${minutesLabel(total(blocks))} of planned work, ${minutesLabel(load.free)} still free`}>
        {nowMin > win.start && <i className="ds-past" style={{ width: pos(Math.min(nowMin, win.end)) }} />}
        {fixed.map(s => <i key={`f${s.start}`} className="ds-fixed" style={{ left: pos(s.start), width: `${((s.end - s.start) / span) * 100}%` }} />)}
        {blocks.map(s => <i key={`b${s.start}`} className="ds-block" style={{ left: pos(s.start), width: `${((s.end - s.start) / span) * 100}%` }} />)}
        {nowMin >= win.start && !over && <i className="ds-now" style={{ left: pos(nowMin) }} />}
      </div>
      <p className="ds-text">
        {over ? <span>Planning hours are over for today.</span> : <>
          <strong className="num">{minutesLabel(load.free)}</strong> free until {clock(win.end)}
          {load.demand > 0 && <span className={load.over ? 'text-orange' : 'muted'}> · {load.over ? `${minutesLabel(load.over)} more work than fits` : `${minutesLabel(load.demand)} of work has no time yet`}{load.assumed > 0 && ` (${load.assumed} without an estimate)`}</span>}
        </>}
        <span className="ds-key" aria-hidden="true"><i className="ds-fixed" />Fixed<i className="ds-block" />Planned</span>
      </p>
    </div>
  )
}
