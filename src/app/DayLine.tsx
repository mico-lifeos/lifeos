// The day as a thin road under the header, on every page except Now: where you are, what is fixed, what comes next.
import { useMemo } from 'react'
import { href } from './router'
import { useSettings, useTables } from '../data/store'
import { formatTime, localMinutes, minutesLabel, today } from '../domain/dates'
import { itemsInRange } from '../domain/calendar'
import { road } from '../domain/road'
import { useNow } from '../views/useNow'

export function DayLine() {
  const { data, ready } = useTables('events', 'tasks')
  const { timezone: tz, plan_start, plan_end } = useSettings()
  const now = useNow(), d0 = today(tz, now), at = localMinutes(now, tz)
  const r = useMemo(() => road(itemsInRange(data.events, data.tasks, d0, d0, tz), [], { start: plan_start, end: plan_end }, at, tz, d0), [data.events, data.tasks, d0, tz, plan_start, plan_end, at])
  if (!ready) return <div className="dayline" aria-hidden="true" />
  const pc = (m: number) => `${((m - r.from) / (r.to - r.from)) * 100}%`
  const items = r.stretches.filter(s => s.kind === 'item')
  const on = items.find(s => s.start <= at && s.end > at), next = items.find(s => s.start > at)
  const text = on ? `${on.item.title} until ${formatTime(on.item.end!, tz)}` : next ? `${next.item.title} in ${minutesLabel(next.start - at)}` : 'Nothing more is set for today'
  return (
    <a className="dayline" href={href('/today')} aria-label={`${text}. Go to Now`}>
      <span className="dayline-road" aria-hidden="true">{items.map(s => <i key={s.key} className={s.item.kind === 'block' ? 'work' : ''} style={{ left: pc(s.start), width: `calc(${pc(s.end)} - ${pc(s.start)})` }} />)}<b style={{ left: pc(at) }} /></span>
      <span className="dayline-text" aria-hidden="true">{text}</span>
    </a>
  )
}
