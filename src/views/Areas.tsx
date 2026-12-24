// Areas: every subject, project and goal as one line on the same three weeks, so what is heavy, stuck or quiet shows at a glance.
import { useMemo } from 'react'
import { href } from '../app/router'
import { useSettings, useTables } from '../data/store'
import { addDays, dayIn, diffDays, formatDate, relativeDay, today, weekday } from '../domain/dates'
import { computeGrades } from '../domain/grades'
import { cadence, goalProgress, weekStatus } from '../domain/habits'
import { projectProgress } from '../domain/insights'
import { formatMoney, monthSummary } from '../domain/money'
import { compareTasks, dueDay, isOpen } from '../domain/tasks'
import type { ISODate, Task } from '../domain/types'
import { openTask } from '../features/editors'
import { swatch } from '../features/TaskRow'
import { usePlatform } from '../platform'
import { ErrorState, Loading } from '../ui/ui'
import { useNow } from './useNow'

const SPAN = 21
interface Line { key: string; name: string; to: string; color?: string; state: string; marks: { day: ISODate; title: string; id?: string; end?: boolean }[]; next?: Task; idle: string }

export default function Areas() {
  const { data, ready, error, refetch } = useTables('subjects', 'terms', 'projects', 'milestones', 'goals', 'tasks', 'grading_categories', 'assessments', 'habits', 'habit_logs', 'inbox_items', 'notes', 'money_entries', 'money_budgets')
  const { timezone: tz, week_start, currency } = useSettings()
  const { ask } = usePlatform()
  const now = useNow()
  const d0 = today(tz, now), end = addDays(d0, SPAN - 1)

  const v = useMemo(() => {
    const open = data.tasks.filter(t => isOpen(t) && !t.parent_id), cmp = compareTasks(now, tz)
    const marks = (list: Task[]) => list.flatMap(t => { const day = dueDay(t, tz); return day && day <= end ? [{ day: day < d0 ? d0 : day, title: `${t.title}, due ${dayIn(day, d0)}`, id: t.id }] : [] })
    const term = data.terms.find(t => t.is_current) ?? data.terms[0]
    const subjects = data.subjects.filter(s => !s.archived && (!term || s.term_id === term.id)).map((s): Line => {
      const mine = open.filter(t => t.subject_id === s.id), g = computeGrades(data.grading_categories.filter(c => c.subject_id === s.id), data.assessments.filter(a => a.subject_id === s.id), s.grading_method, s.target_percent)
      return { key: s.id, name: s.code ? `${s.code}, ${s.name}` : s.name, to: `/academics/subjects/${s.id}`, color: s.color, state: g.current === null ? 'No grades yet' : `${g.current.toFixed(1)}% so far${s.target_percent ? `, aiming for ${s.target_percent}%` : ''}`, marks: marks(mine), next: [...mine].sort(cmp)[0], idle: 'No open work' }
    })
    const projects = data.projects.filter(p => p.status === 'active').map((p): Line => {
      const mine = open.filter(t => t.project_id === p.id), prog = projectProgress(p, data.milestones, data.tasks)
      const stones = data.milestones.filter(m => m.project_id === p.id && !m.completed_at && m.due_date && m.due_date >= d0 && m.due_date <= end).map(m => ({ day: m.due_date!, title: `Milestone: ${m.title}, ${relativeDay(m.due_date!, d0)}` }))
      return { key: p.id, name: p.name, to: `/projects/${p.id}`, state: prog ? prog.label : 'No milestones yet', next: [...mine].sort(cmp)[0], idle: 'No next step',
        marks: [...marks(mine), ...stones, ...(p.deadline && p.deadline >= d0 && p.deadline <= end ? [{ day: p.deadline, title: `Project deadline, ${relativeDay(p.deadline, d0)}`, end: true }] : [])] }
    })
    const goals = data.goals.filter(g => g.status === 'active').map((g): Line => {
      const own = data.projects.filter(p => p.goal_id === g.id).map(p => p.id), mine = open.filter(t => t.project_id && own.includes(t.project_id)), p = goalProgress(g, data.projects, data.milestones, data.tasks)
      return { key: g.id, name: g.title, to: '/goals', state: p?.label ?? 'No measure yet', next: [...mine].sort(cmp)[0], idle: g.metric_target ? 'Tracked by its number' : 'No linked work',
        marks: g.target_date && g.target_date >= d0 && g.target_date <= end ? [{ day: g.target_date, title: `Target date, ${relativeDay(g.target_date, d0)}`, end: true }] : [] }
    })
    const rest = open.filter(t => !t.subject_id && !t.project_id)
    return { open: open.length, groups: [
      { name: 'Subjects', add: '/academics', empty: 'No subjects this term. Paste your registration form in Study to add them at once.', lines: subjects },
      { name: 'Projects', add: '/projects', empty: 'No active projects.', lines: projects },
      { name: 'Goals', add: '/goals', empty: 'No goals yet.', lines: goals },
      { name: 'Everything else', add: '/tasks', empty: 'Nothing outside a subject or project.', lines: rest.length ? [{ key: 'rest', name: 'Tasks on their own', to: '/tasks', state: `${rest.length} open`, marks: marks(rest), next: [...rest].sort(cmp)[0], idle: '' } as Line] : [] },
    ] }
  }, [data, now, tz, d0, end])
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading your areas" />

  const stuck = v.groups[1].lines.filter(l => !l.next).length, soon = v.groups.flatMap(g => g.lines).sort((a, b) => b.marks.length - a.marks.length)[0]
  const habits = data.habits.filter(h => !h.archived), kept = habits.filter(h => { const w = weekStatus(h, data.habit_logs, d0, week_start); return w.done >= w.target }).length
  const month = monthSummary(data.money_entries, data.money_budgets, d0.slice(0, 7), d0), inbox = data.inbox_items.filter(i => !i.processed_at).length
  const doors: [string, string, string][] = [
    ['/tasks', 'All work', `${v.open} open`], ['/inbox', 'Inbox', inbox ? `${inbox} to sort out` : 'Empty'], ['/academics', 'Study', data.terms.find(t => t.is_current)?.name ?? 'Terms and grades'],
    ['/projects', 'Projects', `${v.groups[1].lines.length} active`], ['/goals', 'Goals and habits', habits.length ? `${kept} of ${habits.length} habits done this week` : 'Nothing set'],
    ['/money', 'Money', month.perDay !== null ? `${formatMoney(month.perDay, currency)} a day left` : month.spent ? `${formatMoney(month.spent, currency)} this month` : 'Nothing entered'],
    ['/notes', 'Notes', data.notes.length ? `${data.notes.length} kept` : 'None yet'], ...(ask ? [['/claude', 'Ask Claude', 'About your own plans'] as [string, string, string]] : [])]
  const ticks = Array.from({ length: SPAN }, (_, i) => addDays(d0, i))

  return (
    <div className="areas">
      <header className="say">
        <h1>{stuck ? <><mark>{stuck} project{stuck === 1 ? '' : 's'}</mark> {stuck === 1 ? 'has' : 'have'} no next step.</> : soon?.marks.length ? <><mark>{soon.name.split(',')[0]}</mark> has {soon.marks.length} thing{soon.marks.length === 1 ? '' : 's'} due in three weeks, the most.</> : <><mark>Nothing is due</mark> in the next three weeks.</>}</h1>
      </header>
      <nav className="doors" aria-label="Pages in Areas">{doors.map(([to, name, fact]) => <a key={to} href={href(to)}><b>{name}</b><span>{fact}</span></a>)}</nav>
      <div className="register" style={{ ['--n' as string]: SPAN }}>
        <div className="reg-head" aria-hidden="true"><span /><span className="axis">{ticks.map((d, i) => <i key={d} className={weekday(d) % 6 === 0 ? 'weekend' : ''}>{i === 0 ? 'Today' : weekday(d) === 1 ? formatDate(d) : ''}</i>)}</span><span /></div>
        {v.groups.map(g => (
          <section key={g.name} aria-label={g.name}>
            <h2>{g.name}</h2>
            {g.lines.length ? <ul>{g.lines.map(l => (
              <li key={l.key} className="reg-row">
                <a className="reg-name" href={href(l.to)}><b>{l.color && swatch(l.color)}{l.name}</b><small className="muted">{l.state}</small></a>
                <span className="axis">
                  {ticks.map(d => <i key={d} className={weekday(d) % 6 === 0 ? 'weekend' : ''} aria-hidden="true" />)}
                  {[...new Set(l.marks.map(m => m.day))].flatMap(day => {
                    const all = l.marks.filter(m => m.day === day), at = (n: number) => ({ ['--at' as string]: diffDays(d0, day), ['--n-th' as string]: n, ...(l.color && { ['--k' as string]: `var(--${l.color})` }) })
                    // Two fit above each other at a size a finger can hit; the rest are counted and one press away.
                    return [...all.slice(0, all.length > 2 ? 1 : 2).map((m, n) => m.id ? <button key={day + n} type="button" className="mark" style={at(n)} title={m.title} aria-label={m.title} onClick={() => openTask(m.id!)} />
                      : <span key={day + n} role="img" className={`mark ${m.end ? 'end' : 'stone'}`} style={at(n)} title={m.title} aria-label={m.title} />),
                    ...(all.length > 2 ? [<a key={`${day}+`} className="mark more fig" style={at(1)} href={href(l.to)} title={all.slice(1).map(m => m.title).join('\n')}>+{all.length - 1}<span className="sr-only"> more on {dayIn(day, d0)} in {l.name}</span></a>] : [])]
                  })}
                </span>
                <span className="reg-next">{l.next ? <button type="button" className="linkish" onClick={() => openTask(l.next!.id)}>{l.next.title}</button> : <span className={l.idle === 'No next step' ? 'text-red' : 'muted'}>{l.idle}</span>}
                  {l.next && dueDay(l.next, tz) && <small className="muted">due {dayIn(dueDay(l.next, tz)!, d0)}</small>}</span>
              </li>))}</ul> : <p className="muted reg-empty">{g.empty} <a href={href(g.add)}>Open {g.name === 'Subjects' ? 'Study' : g.name === 'Everything else' ? 'All work' : g.name}</a></p>}
          </section>
        ))}
      </div>
      {habits.length > 0 && <section aria-label="Habits this week" className="card"><div className="card-head"><h2>Habits this week</h2></div><ul className="rows">{habits.map(h => { const w = weekStatus(h, data.habit_logs, d0, week_start); return <li key={h.id}><a href={href('/goals')}>{swatch(h.color)}{h.name}</a><span className="fig">{w.done} of {w.target}</span><span className="small muted">{cadence(h)}</span></li> })}</ul></section>}
    </div>
  )
}
