// What comes from outside, opened: one event or piece of coursework, and the same thing inside a task. Google is only read. What is decided here is whether LifeOS shows it and which task stands for it.
import { useMemo, useState } from 'react'
import { href } from '../app/router'
import { useWorld } from '../app/world'
import { duties } from '../domain/briefing'
import type { CalItem } from '../domain/calendar'
import { formatDate, formatTime } from '../domain/dates'
import { SOURCE, STATUS, changeSaid, dated, daysOf, drift, health, isDone, moment, present, standIns, visible, type Shown } from '../domain/sources'
import { isOpen, safeUrl } from '../domain/tasks'
import type { TaskView } from '../domain/view'
import { cap } from '../domain/words'
import { Dialog } from '../ui/ui'
import { useTaskActions } from './actions'
import { openExternal, openTask } from './editors'

/** Said on the pages that show outside events, and only when a source needs the owner. */
export function Trouble() {
  const { external: { trouble: t } } = useWorld()
  return t && <p className="note warn" role="status">{t.text} <a href={href('/settings?part=connections')}>{t.act === 'sign in' ? 'Connect it again' : 'See the connection'}</a></p>
}

/** Coursework that a source calls late and that is no late task here. The pages count the owner's tasks, so it is named beside that number. */
export function Missing() {
  const { v, external: { rows, states } } = useWorld()
  const late = useMemo(() => duties(v, { items: rows, states }).all.filter(d => d.item && d.late && !d.task?.late), [v, rows, states]), from = [...new Set(late.map(d => d.item!.source))]
  if (!late.length) return null
  return <p className="also-late">{from.length === 1 ? `${from[0] === 'classroom_list' ? 'The ' : ''}${SOURCE[from[0]]}` : 'Classroom'} {late.some(d => d.task) || v.counts().late > 0 ? 'also lists' : 'lists'} {late.slice(0, 3).map((d, n) => <span key={d.item!.id}>{n > 0 && (n === Math.min(late.length, 3) - 1 && late.length <= 3 ? ' and ' : ', ')}<button type="button" className="live" onClick={() => openExternal({ key: `w:${d.item!.id}`, sourceId: d.item!.external_id, kind: 'deadline', title: d.item!.title, source: 'external' })}><span>{d.item!.title}</span></button></span>)}{late.length > 3 && ` and ${late.length - 3} more`} as late.</p>
}

/** Everything outside that may be shown, and which task stands for which coursework. */
export function useOutside() {
  const { v, external } = useWorld(), { rows, states } = external
  return useMemo(() => {
    const shown = visible(rows, states), works = shown.filter(i => i.kind === 'work' && present(i)), stand = standIns(works, v.db.tasks, v.tz)
    return { shown, works, stand, course: (i: Shown) => v.db.subjects.find(s => s.id === i.subject)?.name ?? i.container_name }
  }, [rows, states, v])
}
/** “Due Mon, Dec 28, 11:59 PM”, “Mon, Dec 28, 2:00 PM to 3:30 PM”, “Dec 28 to Dec 30, all day”. */
export function whenOf(i: Shown, tz: string): string {
  const days = daysOf(i, tz)
  if (i.kind === 'work') return !days ? 'No deadline given' : `Due ${dated(days[0], i.due_at, tz)}${i.due_at ? '' : ', no time given'}`
  const [a, b] = days!
  return i.start_at ? `${dated(a, i.start_at, tz)} to ${a === b ? formatTime(i.end_at!, tz) : dated(b, i.end_at, tz)}` : a === b ? `${dated(a, null, tz)}, all day` : `${formatDate(a)} to ${formatDate(b)}, all day`
}

export type Outer = Pick<CalItem, 'key' | 'sourceId' | 'kind' | 'title' | 'source'>
export function OutsideDialog({ item, onClose }: { item: Outer; onClose: () => void }) {
  const { v, external } = useWorld(), { tz, now } = v, actions = useTaskActions(), { shown, stand, course } = useOutside(), [other, setOther] = useState('')
  const i = shown.find(r => item.key === `w:${r.id}`) ?? shown.find(r => r.kind === 'event' && r.external_id === item.sourceId)
  const close = <button type="button" className="btn" onClick={onClose}>Close</button>
  if (!i) return <Dialog open small onClose={onClose} title={item.title} footer={close}><p>This is not in LifeOS any more. The source changed it, or it was hidden here.</p></Dialog>
  const work = i.kind === 'work', original = safeUrl(i.url), change = changeSaid(i, tz), state = external.states.find(s => s.source === i.source && s.account === i.account), name = SOURCE[i.source], task = work ? stand.get(i.id) : undefined, linked = !!task && i.task_id === task.id
  const mine = v.db.tasks.filter(t => isOpen(t) && !t.parent_id && t.id !== task?.id).sort((a, b) => Number(b.subject_id === i.subject) - Number(a.subject_id === i.subject) || a.title.localeCompare(b.title))
  return (
    <Dialog open onClose={onClose} title={i.title} footer={<><button type="button" className="btn btn-ghost left" onClick={async () => { onClose(); await actions.hide(i, true) }}>Hide in LifeOS</button>{close}{work && !linked && <button type="button" className="btn btn-primary" onClick={async () => { const id = await actions.adopt(i); if (id) { onClose(); openTask(id) } }}>Add to tasks</button>}</>}>
      <p className="lead num">{whenOf(i, tz)}</p>
      <dl className="kv">
        {work && <><dt>Status</dt><dd>{cap(STATUS[i.status])}</dd></>}
        <dt>{work ? 'Class' : 'Calendar'}</dt><dd>{work ? course(i) : i.container_name}</dd>
        {i.location && <><dt>Place</dt><dd>{i.location}</dd></>}
        {!work && i.status === 'tentative' && <><dt>Status</dt><dd>Tentative</dd></>}
        {change && i.changed_at && <><dt>Changed</dt><dd>{cap(change)}, seen {moment(i.changed_at, now, tz)}</dd></>}
      </dl>
      {original && <p className="row"><a className="btn" href={original} target="_blank" rel="noopener noreferrer">Open in {name}</a></p>}
      {work && <section><h3>{linked ? 'In your tasks' : 'Its task in LifeOS'}</h3>
        {linked ? <><p><button type="button" className="linkish" onClick={() => { onClose(); openTask(task.id) }}>{task.title}</button> stands for it{isDone(i.status) && isOpen(task) ? ', and is still open' : ''}.</p><button type="button" className="text" onClick={() => void actions.link(i, null)}>They are not the same</button></>
          : <>{task && <p>It looks like <button type="button" className="linkish" onClick={() => { onClose(); openTask(task.id) }}>{task.title}</button>, so LifeOS counts them once. <button type="button" className="text" onClick={() => void actions.link(i, task)}>It is the same</button></p>}
            <div className="row"><select className="select" aria-label="A task you have already" value={other} onChange={e => setOther(e.target.value)}><option value="">{task ? 'Another task of yours' : 'You have it already? Choose the task'}</option>{mine.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}</select>
              {other && <button type="button" className="btn" onClick={async () => { const t = mine.find(x => x.id === other); if (t && await actions.link(i, t)) setOther('') }}>Link</button>}</div></>}
      </section>}
      <p className="hint">{state ? `${health(state, now, tz).text} ` : ''}{i.source === 'classroom_list' ? 'You pasted this list yourself.' : `LifeOS only reads ${name}. Change it there and LifeOS follows.`}</p>
    </Dialog>
  )
}

/** The coursework behind the open task: its status, its original, and a deadline that no longer agrees. */
export function OutsidePart({ t }: { t: TaskView }) {
  const { v: { tz } } = useWorld(), actions = useTaskActions(), { works, stand, course } = useOutside(), i = works.find(w => stand.get(w.id)?.id === t.id)
  if (!i) return null
  const linked = i.task_id === t.id, name = SOURCE[i.source], original = safeUrl(i.url), other = linked && isOpen(t.raw) && !isDone(i.status) ? drift(i, t.raw, tz) : null
  return <section className="part" aria-label={name}><h2 className="field-label">{name}</h2>
    {!linked && <p>{course(i)} has “{i.title}”. Is it this task?</p>}
    <p className="quiet">{cap(STATUS[i.status])}.{!other && ` ${whenOf(i, tz)}.`}</p>
    {other && <p className="note warn">It is due {other.says} there. <button type="button" className="text" onClick={() => void actions.change([[t.raw, { due_at: other.due_at, due_date: other.due_date }]], `Deadline is ${other.says}`)}>Use that deadline</button></p>}
    <div className="row">
      {!linked && <><button type="button" className="btn" onClick={() => void actions.link(i, t.raw)}>It is the same</button><button type="button" className="text" onClick={async () => { const id = await actions.adopt(i); if (id) openTask(id) }}>Add it as its own task</button></>}
      {original && <a className="text" href={original} target="_blank" rel="noopener noreferrer">Open the original</a>}
      {linked && <button type="button" className="text quiet" onClick={() => void actions.link(i, null)}>Not the same work</button>}
    </div></section>
}
