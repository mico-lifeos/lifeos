import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, addMonths, formatDate, formatTime, localMinutes, startOfMonth, startOfWeek, today, zoned } from '../domain/dates'
import { itemsInRange, itemsOn, layoutDay, markConflicts, timedOn, type CalItem } from '../domain/calendar'
import { openEvent, openExternal, openTask } from '../features/editors'
import { useExternal } from '../features/External'
import { swatch } from '../features/TaskRow'
import { Empty, ErrorState, Loading, Segmented } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'

type View = 'day' | 'week' | 'month' | 'agenda'
const SNAP = 15
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const KIND_LABEL: Record<string, string> = { event: 'Event', class: 'Class', exam: 'Exam', block: 'Planned work', deadline: 'Deadline' }

function open(i: CalItem) { if (i.source === 'external') openExternal(i); else if (i.source === 'task') openTask(i.sourceId); else openEvent(i.sourceId, undefined, i.occurrence) }

export default function Calendar() {
  const { data, ready, error, refetch } = useTables('events', 'tasks')
  const settings = useSettings()
  const tz = settings.timezone
  const now = useNow()
  const d0 = today(tz, now)
  // A 7-column week is unreadable on a phone: start on Day there unless the user picks otherwise.
  const [view, setView] = useState<View>(() => settings.default_calendar_view === 'week' && matchMedia('(max-width: 640px)').matches ? 'day' : settings.default_calendar_view)
  const [anchor, setAnchor] = useState(d0)
  const ws = settings.week_start

  const [from, to] = useMemo((): [string, string] => {
    switch (view) {
      case 'day': return [anchor, anchor]
      case 'week': { const s = startOfWeek(anchor, ws); return [s, addDays(s, 6)] }
      case 'month': { const s = startOfWeek(startOfMonth(anchor), ws); return [s, addDays(s, 41)] }
      case 'agenda': return [anchor, addDays(anchor, 30)]
    }
  }, [view, anchor, ws])
  const external = useExternal(from, to)
  const items = useMemo(() => markConflicts([...itemsInRange(data.events, data.tasks, from, to, tz), ...external.items]), [data.events, data.tasks, external.items, from, to, tz])

  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading calendar" />

  const step = (n: number) => setAnchor(a => view === 'month' ? addMonths(startOfMonth(a), n) : addDays(a, n * (view === 'week' ? 7 : view === 'agenda' ? 30 : 1)))
  const title = view === 'month' ? formatDate(startOfMonth(anchor), { month: 'long', year: 'numeric' })
    : view === 'day' ? formatDate(anchor, { weekday: 'long', month: 'long', day: 'numeric', ...(anchor.slice(0, 4) !== d0.slice(0, 4) && { year: 'numeric' }) })
    : `${formatDate(from, { month: 'short', day: 'numeric' })} – ${formatDate(to, { month: 'short', day: 'numeric', year: 'numeric' })}`
  const conflicts = items.filter(i => i.conflict).length

  return (
    <>
      <header className="cal-head">
        <h1 aria-live="polite"><span className="sr-only">Timetable, </span>{title}</h1>
        <div className="pager">
          <button className="icon-btn" aria-label="Previous" onClick={() => step(-1)}><ChevronLeft size={18} /></button>
          <button className="btn btn-sm" onClick={() => setAnchor(d0)}>Today</button>
          <button className="icon-btn" aria-label="Next" onClick={() => step(1)}><ChevronRight size={18} /></button>
        </div>
        <span className="spacer" />
        <Segmented label="Calendar view" value={view} onChange={setView} options={[['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['agenda', 'Agenda']]} />
        <button className="btn btn-primary" onClick={() => openEvent(undefined, { start_at: zoned(anchor, '09:00', tz), end_at: zoned(anchor, '10:00', tz) })}>
          <Plus size={16} aria-hidden="true" /><span>New event</span></button>
      </header>
      {conflicts > 0 && <p className="text-red cal-note">{conflicts} items here overlap.</p>}

      {external.error && <p className="note warn" role="status" style={{ marginBottom: 12 }}>{external.error}</p>}
      {view === 'month' ? <Month from={from} anchor={anchor} items={items} d0={d0} onPick={d => { setAnchor(d); setView('day') }} />
        : view === 'agenda' ? <Agenda from={from} to={to} items={items} d0={d0} tz={tz} />
        : <TimeGrid days={Array.from({ length: view === 'week' ? 7 : 1 }, (_, i) => addDays(from, i))} items={items} d0={d0} tz={tz} now={now} />}

      <p className="legend"><span><i className="lg-fixed" />Class or event</span><span><i className="lg-plan" />Your work</span><span><i className="lg-exam" />Exam</span><span><i className="lg-due" />Deadline</span><span><i className="lg-conflict" />Overlap</span></p>
    </>
  )
}

// ---------------------------------------------------------------- day / week time grid with drag-to-move
function TimeGrid({ days, items, d0, tz, now }: { days: string[]; items: CalItem[]; d0: string; tz: string; now: Date }) {
  const { data } = useTables('events', 'tasks')
  const write = useWrite()
  const scroller = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<{ key: string; dy: number; day: string } | null>(null)
  const dragInfo = useRef<{ item: CalItem; startY: number; moved: boolean; hour: number } | null>(null)

  useEffect(() => { // scroll to 07:00 (or now) on mount
    const el = scroller.current
    if (el) el.scrollTop = Math.max(0, (days.includes(d0) ? localMinutes(now, tz) / 60 - 2 : 7) * 48)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const movable = (i: CalItem) => i.startMin! >= 0 && (i.kind === 'block' || (i.source === 'event' && !i.recurring)) && !i.allDay

  function onDown(e: RPointerEvent, item: CalItem) {
    if (!movable(item) || e.button !== 0) return
    const hour = parseFloat(getComputedStyle(e.currentTarget.closest('.cal-grid')!).getPropertyValue('--hour')) || 48
    dragInfo.current = { item, startY: e.clientY, moved: false, hour }
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
  }
  function onMove(e: RPointerEvent) {
    const d = dragInfo.current
    if (!d) return
    const dy = e.clientY - d.startY
    if (Math.abs(dy) > 4) d.moved = true
    if (!d.moved) return
    const col = document.elementsFromPoint(e.clientX, e.clientY).find(el => (el as HTMLElement).dataset?.date) as HTMLElement | undefined
    setDrag({ key: d.item.key, dy: Math.round(dy / (d.hour / 60) / SNAP) * SNAP, day: col?.dataset.date ?? d.item.date })
  }
  async function onUp(item: CalItem) {
    const d = dragInfo.current
    dragInfo.current = null
    if (!d?.moved || !drag) { setDrag(null); if (!d?.moved) open(item); return }
    const startMin = Math.max(0, Math.min(24 * 60 - SNAP, item.startMin! + drag.dy))
    const len = (item.endMin ?? item.startMin! + 30) - item.startMin!
    const start = zoned(drag.day, hhmm(startMin), tz)
    const end = new Date(+new Date(start) + len * 60000).toISOString()
    setDrag(null)
    if (start === item.start) return
    const ok = item.source === 'task'
      ? await write.update('tasks', item.sourceId, { scheduled_start: start, scheduled_end: end })
      : await write.update('events', item.sourceId, { start_at: start, end_at: end })
    if (ok) {
      const prev = item.source === 'task' ? data.tasks.find(t => t.id === item.sourceId) : data.events.find(x => x.id === item.sourceId)
      toast({ message: `Moved to ${formatDate(drag.day, { weekday: 'short', month: 'short', day: 'numeric' })}, ${formatTime(start, tz)}`,
        action: prev ? { label: 'Undo', run: () => void (item.source === 'task'
          ? write.update('tasks', item.sourceId, { scheduled_start: item.start, scheduled_end: item.end }, { force: true })
          : write.update('events', item.sourceId, { start_at: item.start, end_at: item.end }, { force: true })) } : undefined })
    }
  }

  const allDayRows = days.map(d => itemsOn(items, d).filter(i => i.allDay))
  return (
    <div className="cal-grid" style={{ ['--days' as string]: days.length }}>
      <div className="cal-colhead" aria-hidden="true" />
      {days.map(d => (
        <div key={d} className={`cal-colhead ${d === d0 ? 'is-today' : ''}`}>
          {formatDate(d, { weekday: 'short' })}<strong>{Number(d.slice(8))}</strong>
        </div>
      ))}
      <div className="cal-allday-label">all-day</div>
      {allDayRows.map((list, i) => (
        <div key={days[i]} className="cal-allday">
          {list.map(it => <Chip key={it.key} item={it} d0={d0} />)}
        </div>
      ))}
      <div className="cal-scroll" ref={scroller}>
        <div className="cal-hours" aria-hidden="true">{Array.from({ length: 23 }, (_, h) => <span key={h} style={{ top: `calc(var(--hour) * ${h + 1})` }}>{(h + 1) % 12 || 12} {h + 1 < 12 ? 'AM' : 'PM'}</span>)}</div>
        {days.map(d => {
          const laid = layoutDay(timedOn(items, d))
          return (
            <div key={d} className={`cal-day ${d === d0 ? 'is-today' : ''}`} data-date={d} role="group" aria-label={formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' })}>
              {Array.from({ length: 48 }, (_, s) => (
                <button key={s} type="button" tabIndex={-1} aria-hidden="true" className="cal-slot" style={{ top: `calc(var(--hour) / 2 * ${s})` }} aria-label={`New event at ${hhmm(s * 30)}`}
                  onClick={() => openEvent(undefined, { start_at: zoned(d, hhmm(s * 30), tz), end_at: zoned(d, hhmm(Math.min(s * 30 + 60, 1439)), tz) })} />
              ))}
              {d === d0 && <div className="now-line" style={{ top: `calc(var(--hour) * ${localMinutes(now, tz) / 60})` }} aria-hidden="true" />}
              {laid.map(i => {
                const before = i.startMin! < 0 // began the evening before: only its last part is here, and it is moved from its own day
                const dragging = drag?.key === i.key && !before
                const top = Math.max(0, i.startMin!) + (dragging ? drag.dy : 0)
                const end = i.kind === 'deadline' ? i.startMin! + 22 : Math.min(i.endMin!, 1440)
                const hidden = dragging && drag.day !== d
                return (
                  <button key={i.key} type="button"
                    className={`ev k-${i.kind} ${isLate(i, now, d0) ? 'late' : ''} ${i.done ? 'done' : ''} ${i.conflict ? 'conflict' : ''} ${dragging ? 'dragging' : ''}`}
                    style={{ top: `calc(var(--hour) * ${top / 60})`, height: `max(20px, calc(var(--hour) * ${(end - Math.max(0, i.startMin!)) / 60} - 2px))`,
                      left: `calc(${(i.lane / i.lanes) * 100}% + 2px)`, width: `calc(${100 / i.lanes}% - 4px)`, visibility: hidden ? 'hidden' : undefined,
                      cursor: movable(i) ? 'grab' : 'pointer' }}
                    onPointerDown={e => onDown(e, i)} onPointerMove={onMove} onPointerUp={() => onUp(i)}
                    onPointerCancel={() => { dragInfo.current = null; setDrag(null) }}
                    onClick={e => { if (!movable(i)) open(i); e.preventDefault() }}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(i) } }}>
                    <span className="sr-only">{KIND_LABEL[i.kind]}: </span><span><Tint item={i} />{i.kind === 'deadline' && <span aria-hidden="true">⚑ </span>}{i.title}</span>
                    {i.kind !== 'deadline' && i.start && <> <span className={end - i.startMin! >= 45 ? 't' : 'sr-only'}>{formatTime(i.start, tz)}{i.end && ` – ${formatTime(i.end, tz)}`}</span></>}{i.conflict && <span className="sr-only">, overlaps another item</span>}
                  </button>
                )
              })}
              {drag && drag.day === d && !laid.some(l => l.key === drag.key && l.startMin! >= 0) && (() => {
                const it = items.find(x => x.key === drag.key)
                if (!it) return null
                const top = it.startMin! + drag.dy
                return <div className={`ev k-${it.kind} dragging`} style={{ top: `calc(var(--hour) * ${top / 60})`, height: `calc(var(--hour) * ${((it.endMin ?? top + 30) - it.startMin!) / 60})`, left: 2, right: 2 }}>{it.title}</div>
              })()}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** A deadline is marked red once it has passed, not before. */
const isLate = (i: CalItem, now: Date, d0: string) => i.kind === 'deadline' && !i.done && (i.start ? new Date(i.start) < now : i.date < d0)
function Tint({ item }: { item: CalItem }) {
  const s = useTables('subjects').data.subjects.find(x => x.id === item.subjectId)
  return s ? swatch(s.color) : null
}

function Chip({ item, d0 }: { item: CalItem; d0: string }) {
  return (
    <button type="button" className={`chip k-${item.kind} ${isLate(item, new Date(), d0) ? 'late' : ''} ${item.done ? 'done' : ''} ${item.conflict ? 'conflict' : ''}`} onClick={() => open(item)}
      title={item.title}>
      <span className="sr-only">{KIND_LABEL[item.kind]}: </span><Tint item={item} />{item.kind === 'deadline' && <span aria-hidden="true">⚑ </span>}{item.title}
    </button>
  )
}

function Month({ from, anchor, items, d0, onPick }: { from: string; anchor: string; items: CalItem[]; d0: string; onPick: (d: string) => void }) {
  const days = Array.from({ length: 42 }, (_, i) => addDays(from, i))
  const month = anchor.slice(0, 7)
  return (
    <div className="month" role="grid" aria-label="Month">
      {days.slice(0, 7).map(d => <div key={d} className="month-dow" role="columnheader">{formatDate(d, { weekday: 'short' })}</div>)}
      {days.map(d => {
        const list = itemsOn(items, d).sort((a, b) => Number(b.allDay) - Number(a.allDay) || (a.startMin ?? 0) - (b.startMin ?? 0))
        return (
          <div key={d} role="gridcell" className={`month-cell ${d.slice(0, 7) !== month ? 'out' : ''}`}>
            <button className={`month-date ${d === d0 ? 'is-today' : ''}`} onClick={() => onPick(d)} aria-label={`${formatDate(d, { weekday: 'long', month: 'long', day: 'numeric' })}, ${list.length} items. Open day.`}>
              {Number(d.slice(8))}
            </button>
            {list.slice(0, 4).map(i => <Chip key={i.key} item={i} d0={d0} />)}
            {list.length > 4 && <button className="chip" style={{ background: 'none', color: 'var(--ink-2)' }} onClick={() => onPick(d)}>+{list.length - 4} more</button>}
          </div>
        )
      })}
    </div>
  )
}

function Agenda({ from, to, items, d0, tz }: { from: string; to: string; items: CalItem[]; d0: string; tz: string }) {
  const days: string[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) if (itemsOn(items, d).length) days.push(d)
  if (!days.length) return <div className="card"><Empty title="Nothing in the next 30 days" /></div>
  return (
    <section className="card" aria-label="Agenda">
      {days.map(d => (
        <div key={d} className="agenda-day">
          <h3>{formatDate(d, { weekday: 'long' })}<span>{formatDate(d, { month: 'long', day: 'numeric' })}{d === d0 ? ' · Today' : ''}</span></h3>
          <ul className="timeline">
            {itemsOn(items, d).sort((a, b) => Number(b.allDay) - Number(a.allDay) || (a.startMin ?? 0) - (b.startMin ?? 0)).map(i => (
              <li key={i.key} className="tl-item">
                <span className="tl-time">{i.allDay ? 'All day' : i.start ? formatTime(i.start, tz) : ''}</span>
                <button className={`tl-body k-${i.kind} ${i.done ? 'done' : ''}`} onClick={() => open(i)}>
                  <span style={{ display: 'block', fontWeight: 500 }}><Tint item={i} />{i.title}</span>
                  <span className="small muted">{KIND_LABEL[i.kind]}{i.end && i.kind !== 'deadline' && !i.allDay ? ` · until ${formatTime(i.end, tz)}` : ''}{i.conflict ? ' · overlaps' : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
