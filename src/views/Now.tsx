// Now: one sentence, the rest of today as a road, and the work that still needs a place on it.
import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { calm } from '../app/prefs'
import { href } from '../app/router'
import { useSettings, useTables, useWrite } from '../data/store'
import { brief as briefly } from '../domain/brief'
import { itemsInRange, itemsOn, markConflicts } from '../domain/calendar'
import { addDays, dayIn, dayLabel, diffDays, formatDate, formatTime, glue, localDate, localMinutes, minutesLabel, today } from '../domain/dates'
import { dueToday as habitDue } from '../domain/habits'
import { MIN_ACCURACY_SAMPLE, estimateAccuracy, paceFactor } from '../domain/insights'
import { column, resolveLayout, type CardId } from '../domain/layout'
import { workDay } from '../domain/level'
import { dayLoad, needed, planDay } from '../domain/plan'
import { compareTasks, dueDay, isOpen, isOverdue } from '../domain/tasks'
import { isDue, review } from '../domain/study'
import type { Task } from '../domain/types'
import { useTaskActions } from '../features/actions'
import { CustomizeToday } from '../features/CustomizeToday'
import { openTask } from '../features/editors'
import { useExternal } from '../features/External'
import { useFocus } from '../features/Focus'
import { HabitRow } from '../features/Habits'
import { Reschedule } from '../features/Reschedule'
import { Road } from '../features/Road'
import { TaskRow, swatch } from '../features/TaskRow'
import { Welcome } from '../features/Welcome'
import { Card, ErrorState, Loading } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'

let skipped = new Set<string>() // "Not now" lasts until the page is reloaded
let ownPace = true

export default function Now() {
  const { data, ready, error, refetch } = useTables('tasks', 'events', 'projects', 'subjects', 'academic_requirements', 'study_topics', 'habits', 'habit_logs', 'focus_sessions', 'inbox_items')
  const settings = useSettings()
  const { timezone: tz, review_ladder, week_start } = settings
  const write = useWrite()
  const actions = useTaskActions()
  const focus = useFocus()
  const now = useNow(30_000)
  const d0 = today(tz, now), d1 = addDays(d0, 1)
  const external = useExternal(d0, d1)
  const [customizing, setCustomizing] = useState(false)
  const [, redraw] = useState(0)
  const page = useRef<HTMLDivElement>(null)
  const moving = useRef<{ id: string; from: DOMRect } | null>(null)

  const v = useMemo(() => {
    const top = data.tasks.filter(t => !t.parent_id), open = top.filter(isOpen), cmp = compareTasks(now, tz)
    const items = markConflicts([...itemsInRange(data.events, data.tasks, d0, d1, tz), ...external.items])
    const mine = itemsOn(items, d0)
    const factor = paceFactor(data.tasks, data.focus_sessions), used = ownPace ? factor : 1
    const work = open.filter(t => workDay(t, d0, tz) === d0).sort((a, b) => (a.scheduled_start ?? '9').localeCompare(b.scheduled_start ?? '9') || Number(b.focus_date === d0) - Number(a.focus_date === d0) || cmp(a, b))
    const plan = planDay({ tasks: data.tasks.filter(t => !skipped.has(t.id)), items: mine, day: d0, now, tz, settings, factor: used })
    const load = dayLoad(data.tasks, mine, d0, now, tz, settings, used)
    const exam = (t: Task) => data.academic_requirements.some(r => r.task_id === t.id && r.requirement_type === 'exam')
    const upcoming = open.filter(t => { const d = dueDay(t, tz); return d && d > d0 && diffDays(d0, d) <= (exam(t) ? 21 : 7) }).sort((a, b) => dueDay(a, tz)!.localeCompare(dueDay(b, tz)!) || cmp(a, b))
    const active = data.projects.filter(p => p.status === 'active')
    return {
      items: mine, work, plan, load, factor, used, upcoming, exam,
      tomorrow: itemsOn(items, d1).filter(i => !i.allDay && i.kind !== 'deadline' && i.kind !== 'block' && i.start).sort((a, b) => a.start!.localeCompare(b.start!))[0],
      done: top.filter(t => t.status === 'completed' && t.completed_at && localDate(t.completed_at, tz) === d0),
      reviews: data.study_topics.filter(t => isDue(t, d0)),
      habits: data.habits.filter(h => habitDue(h, data.habit_logs, d0, week_start)).sort((a, b) => a.sort_order - b.sort_order),
      stuck: active.filter(p => !open.some(t => t.project_id === p.id)), active: active.length,
      inbox: data.inbox_items.filter(i => !i.processed_at).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    }
  }, [data, external.items, now, tz, d0, d1, week_start, settings]) // eslint-disable-line react-hooks/exhaustive-deps

  // A row that gets a time slides onto the road, so it is clear where it went.
  useLayoutEffect(() => {
    const m = moving.current, el = m && page.current?.querySelector<HTMLElement>(`.st-work [data-task="${m.id}"]`)
    if (!m || !el) return
    moving.current = null
    if (calm()) return
    const to = el.getBoundingClientRect()
    el.animate([{ transform: `translate(${m.from.left - to.left}px, ${m.from.top - to.top}px)`, zIndex: 5 }, { transform: 'none', zIndex: 5 }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' })
  })

  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading today" />

  const say = briefly({ tasks: data.tasks.filter(t => !skipped.has(t.id)), items: v.items, now, tz, settings, load: v.load, tomorrow: v.tomorrow, pace: v.used })
  const { order, hidden } = resolveLayout(settings.today_layout)
  const empty = !data.tasks.length && !data.events.length && !data.projects.length && !data.subjects.length
  const rowProps = { all: data.tasks, tz, now, subjects: data.subjects, projects: data.projects, reqs: data.academic_requirements }
  const running = say.task && focus.running?.task_id === say.task.id
  const skip = (id: string) => { skipped = new Set(skipped).add(id); redraw(n => n + 1) }
  const minutesOf = (t: Task) => v.plan.blocks.find(b => b.task.id === t.id)?.minutes ?? needed(t, settings.default_estimate, v.used)
  const unplaced = v.work.filter(t => !t.scheduled_start || localDate(t.scheduled_start, tz) !== d0 || new Date(t.scheduled_end!) <= now)
  const late = v.work.filter(t => isOverdue(t, now, tz))
  const paced = (t: Task) => (v.used !== 1 && t.estimate_min && needed(t, 0, v.used) !== t.estimate_min ? needed(t, 0, v.used) : undefined)
  // Once the planning hours are over, what is left can go to tomorrow in one press. Exams and quizzes stay on their day.
  const rest = localMinutes(now, tz) >= settings.plan_end ? unplaced.filter(t => !data.academic_requirements.some(r => r.task_id === t.id && ['exam', 'quiz', 'recitation'].includes(r.requirement_type))) : []

  async function tomorrow() {
    const saved = await Promise.all(rest.map(t => write.update('tasks', t.id, { focus_date: d1, scheduled_start: null, scheduled_end: null })))
    const n = saved.filter(Boolean).length
    if (n) toast({ message: `${n} task${n === 1 ? '' : 's'} set for tomorrow. Deadlines are unchanged.`, undo: () => rest.forEach((t, i) => { if (saved[i]) void write.update('tasks', t.id, { focus_date: t.focus_date, scheduled_start: t.scheduled_start, scheduled_end: t.scheduled_end }, { force: true }) }) })
  }

  async function place(list: { task: Task; start: string; minutes: number }[]) {
    if (list.length === 1) { const el = page.current?.querySelector(`.st-idea [data-task="${list[0].task.id}"], .now-work [data-row="${list[0].task.id}"]`); if (el) moving.current = { id: list[0].task.id, from: el.getBoundingClientRect() } }
    const saved = await Promise.all(list.map(b => write.update('tasks', b.task.id, { scheduled_start: b.start, scheduled_end: new Date(+new Date(b.start) + b.minutes * 60_000).toISOString() })))
    const n = saved.filter(Boolean).length
    if (!n) return
    toast({ message: n === 1 && list.length === 1 ? `“${list[0].task.title}” is set for ${formatTime(list[0].start, tz)}` : `${n} task${n === 1 ? '' : 's'} placed on today`, action: { label: 'Undo', run: () => list.forEach((b, i) => { if (saved[i]) void write.update('tasks', b.task.id, { scheduled_start: b.task.scheduled_start, scheduled_end: b.task.scheduled_end }, { force: true }) }) } })
  }

  const sections: Record<CardId, ReactNode> = {
    work: (
      <Card title="For today" className="now-work" count={v.work.length ? `${v.work.length}${v.load.demand ? `, ${minutesLabel(v.load.demand)} to place` : ''}` : undefined}
        actions={<>{late.length > 1 && <Reschedule tasks={late} label="Move all overdue tasks" />}{v.plan.blocks.length > 1 && <button type="button" className="btn btn-sm btn-primary" onClick={() => void place(v.plan.blocks)}>Place all {v.plan.blocks.length}</button>}</>}>
        {v.work.length ? <ul className="list">
          {v.work.map(t => {
            const idea = v.plan.blocks.find(b => b.task.id === t.id), why = v.plan.unplaced.find(u => u.task.id === t.id)?.why
            return <TaskRow key={t.id} task={t} {...rowProps} pace={paced(t)} side={<>{isOverdue(t, now, tz) && <Reschedule tasks={[t]} label={`Move ${t.title}`} compact />}{unplaced.includes(t) ? (idea
              ? <button type="button" className="btn btn-sm" data-row={t.id} title={idea.why} onClick={() => void place([idea])}>Place at {formatTime(idea.start, tz)}<span className="sr-only">, {t.title}</span></button>
              : <span className="small muted no-place">{skipped.has(t.id) ? 'Not now' : why ?? ''}</span>) : <span className="fig on-road">{formatTime(t.scheduled_start!, tz)}</span>}</>} />
          })}
        </ul> : <p className="muted">Nothing is due, late or chosen for today.{v.upcoming[0] && <> Next is “{v.upcoming[0].title}”, due {dayIn(dueDay(v.upcoming[0], tz)!, d0)}. <button type="button" className="linkish" onClick={() => void write.update('tasks', v.upcoming[0].id, { focus_date: d0 })}>Do it today</button></>}</p>}
        {v.factor !== 1 && unplaced.length > 0 && <label className="check small"><input type="checkbox" checked={ownPace} onChange={e => { ownPace = e.target.checked; redraw(n => n + 1) }} />Use my usual pace: work takes about {v.factor}× my estimate</label>}
        {v.factor === 1 && (n => n > 0 && n < MIN_ACCURACY_SAMPLE && <p className="small muted">Track {MIN_ACCURACY_SAMPLE - n} more finished task{MIN_ACCURACY_SAMPLE - n === 1 ? '' : 's'} and suggested times will use your real pace.</p>)(estimateAccuracy(data.tasks, data.focus_sessions).n)}
      </Card>
    ),
    reviews: v.reviews.length > 0 && (
      <Card title="Reviews due" count={v.reviews.length}>
        <ul className="list">{v.reviews.map(t => (
          <li key={t.id} className="task plain"><span className="task-main"><span className="task-title">{t.title}</span><span className="task-meta"><span>{data.subjects.find(s => s.id === t.subject_id)?.code ?? ''}</span></span></span>
            <span className="task-side"><button type="button" className="btn btn-sm" title="Could not recall it: start the intervals over" onClick={() => write.update('study_topics', t.id, review(t, 'again', d0, review_ladder))}>Again<span className="sr-only">: {t.title}</span></button>
              <button type="button" className="btn btn-sm" title="Recalled it: wait longer next time" onClick={() => write.update('study_topics', t.id, review(t, 'good', d0, review_ladder))}>Recalled<span className="sr-only">: {t.title}</span></button></span></li>))}</ul>
      </Card>
    ),
    done: v.done.length > 0 && <details className="done-today"><summary>{v.done.length} done today</summary><ul className="list">{v.done.map(t => <TaskRow key={t.id} task={t} {...rowProps} hideDue />)}</ul></details>,
    upcoming: (
      <Card title="Deadlines" actions={<a href={href('/ahead')}>Two weeks</a>}>
        {v.upcoming.length ? <ul className="dues">{v.upcoming.slice(0, 8).map(t => { const d = dueDay(t, tz)!, s = data.subjects.find(x => x.id === t.subject_id); return (
          <li key={t.id}><button type="button" onClick={() => openTask(t.id)}><span className="fig">{dayLabel(d)}</span><span><b>{t.title}</b><small className="muted">{s && <>{swatch(s.color)}{s.code ?? s.name}, </>}{diffDays(d0, d) === 1 ? 'tomorrow' : `in ${diffDays(d0, d)} days`}{v.exam(t) ? ', exam' : ''}</small></span></button></li>) })}</ul>
          : <p className="muted">None in the next 7 days.</p>}
      </Card>
    ),
    habits: v.habits.length > 0 && <Card title="Habits" actions={<a href={href('/goals')}>All</a>}><ul className="habits">{v.habits.map(h => <HabitRow key={h.id} habit={h} logs={data.habit_logs} today={d0} />)}</ul></Card>,
    inbox: v.inbox.length > 0 && <Card title="Inbox" count={v.inbox.length} actions={<a href={href('/inbox')}>Sort out</a>}><ul className="rows">{v.inbox.slice(0, 4).map(i => <li key={i.id}><a href={href('/inbox')}>{i.content.split('\n')[0].slice(0, 90)}</a></li>)}</ul></Card>,
    projects: v.stuck.length > 0 && <Card title="Projects without a next step" count={v.stuck.length}><ul className="rows">{v.stuck.map(p => <li key={p.id}><a href={href(`/projects/${p.id}`)}>{p.name}</a></li>)}</ul></Card>,
  }
  const col = (c: 'main' | 'side') => order.filter(id => column(id) === c && !hidden.has(id)).map(id => <Fragment key={id}>{sections[id]}</Fragment>)

  return (
    <div className="now" ref={page}>
      <header className="say">
        <p className="say-date">{formatDate(d0, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        <h1><mark>{glue(say.mark)}</mark>{glue(say.rest)}</h1>
        {!empty && <p className="say-line">{say.line}</p>}
        {say.task && <div className="row">
          {running ? <span className="badge">In focus now</span> : <button type="button" className="btn btn-primary" onClick={() => void focus.start(say.task!)}>Start it</button>}
          <button type="button" className="btn" onClick={() => void (running ? focus.finish(say.task!) : actions.complete(say.task!))}>Done</button>
          <button type="button" className="btn btn-ghost" onClick={() => skip(say.task!.id)}>Not now</button>
        </div>}
        {!say.task && rest.length > 0 && <div className="row"><button type="button" className="btn" onClick={() => void tomorrow()}>Do the other {rest.length === 1 ? 'task' : `${rest.length} tasks`} tomorrow</button></div>}
      </header>
      {external.error && <p className="note warn" role="status">{external.error}</p>}
      <Road items={v.items} ideas={v.plan.blocks} win={{ start: settings.plan_start, end: settings.plan_end }} now={localMinutes(now, tz)} day={d0} tz={tz}
        waiting={unplaced.map(task => ({ task, minutes: minutesOf(task) }))} soon={v.upcoming.filter(t => !t.scheduled_start && !v.exam(t)).slice(0, 5).map(task => ({ task, minutes: minutesOf(task) }))} onPlace={(task, start, minutes) => void place([{ task, start, minutes }])} />
      <div className="now-grid">
        <div className="stack">{empty && <Welcome />}{col('main')}</div>
        <div className="stack">{col('side')}<button type="button" className="btn btn-sm btn-ghost customize" onClick={() => setCustomizing(true)}>Arrange this page</button></div>
      </div>
      {customizing && <CustomizeToday onClose={() => setCustomizing(false)} />}
    </div>
  )
}
