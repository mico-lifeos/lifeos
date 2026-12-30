import type { ReactNode } from 'react'
import { useWorld } from '../app/world'
import { withQuery } from '../app/router'
import { addDays, glue } from '../domain/dates'
import { safeUrl } from '../domain/tasks'
import type { Task } from '../domain/types'
import type { TaskView } from '../domain/view'
import { useTaskActions } from './actions'
import { plain } from './Day'
import { openTask, usePanel } from './editors'
import { useFocus } from './Focus'

export const swatch = (color: string) => <i className="swatch" style={{ background: `var(--${color})` }} aria-hidden="true" />
const PRESSING: Record<number, string> = { 4: 'urgent', 3: 'high priority' }

/** What a task's second line says: where it belongs and how long it takes, and anything else only when it is so. */
export const facts = (t: TaskView, bare = false, own = false) => [!own && t.area.name, !t.done && t.takes, !t.done && PRESSING[t.priority], t.started && !t.done && 'started', t.waiting && 'waiting', t.steps.length > 0 && `${t.steps.filter(s => s.done).length} of ${t.steps.length} steps`, t.repeat && !bare && 'repeats',
  t.stage && !['not_started', 'in_progress'].includes(t.stage) && t.stageLabel.toLowerCase()].filter((x): x is string => !!x)

/** One line of work. The box finishes it, the line opens it, and Tomorrow and Start stand ready on the right. */
export function Row({ t, when, select, side, soon = true, own }: {
  t: TaskView
  /** What stands on the right; by default the deadline. */ when?: ReactNode
  /** Choosing several: the box chooses instead of finishing. */ select?: { on: boolean; set: (on: boolean) => void }
  /** One action of the list itself, always in view. */ side?: ReactNode; /** Offers Tomorrow and Start. */ soon?: boolean; /** The list stands under its own subject, so the line does not name it again. */ own?: boolean
}) {
  const actions = useTaskActions(), focus = useFocus(), { v } = useWorld(), open = usePanel()
  const link = t.raw.links.map(l => safeUrl(l.url)).find(Boolean), said = facts(t, false, own)
  return (
    <li className={`trow${t.done ? ' done' : ''}${select?.on ? ' chosen' : ''}${side ? ' acts' : ''}`} data-id={t.id}>
      <label className="check">{select ? <input type="checkbox" className="pick" checked={select.on} aria-label={`Select ${t.title}`} onChange={e => select.set(e.target.checked)} />
        : <input type="checkbox" checked={t.done} data-p={t.priority} aria-label={`${t.done ? 'Reopen' : 'Complete'} ${t.title}`} onChange={() => void actions.toggle(t.raw)} />}</label>
      <a data-main data-row={t.id} data-drag={t.done ? undefined : t.id} draggable={false} href={withQuery({ task: t.id })} aria-current={open === t.id || undefined} onClick={plain(() => openTask(t.id))}>
        <b>{t.title}</b>{said.length > 0 && <span>{!own && t.area.color && swatch(t.area.color)}{glue(said.join(', '))}</span>}
      </a>
      <span className={`when num${t.late && when === undefined ? ' late' : ''}`}>{when ?? (t.done || !t.due ? t.whenText : t.dueText)}</span>
      {(side || soon) && <span className="trow-do">{side}{link && <a className="text" href={link} target="_blank" rel="noopener noreferrer">Link<span className="vh"> for {t.title}</span></a>}
        {soon && !t.done && !select && <><button type="button" className="text" onClick={() => void actions.moveTo(t.raw, addDays(v.D0, 1))}>Tomorrow<span className="vh">: {t.title}</span></button><button type="button" className="text" onClick={() => void focus.begin(t.raw)}>Start<span className="vh">: {t.title}</span></button></>}</span>}
    </li>
  )
}
/** The same line for a plain record. */
export function TaskRow({ task, selectable, selected, onSelect, side, hideDue }: { task: Task; selectable?: boolean; selected?: boolean; onSelect?: (on: boolean) => void; side?: ReactNode; hideDue?: boolean }) {
  const { v } = useWorld()
  return <Row t={v.taskView(task)} side={side} soon={!side} when={hideDue ? '' : undefined} select={selectable ? { on: !!selected, set: on => onSelect?.(on) } : undefined} />
}
