// Every subject, project and goal as one line on the same three weeks, so what is heavy, stuck or quiet shows at a glance.
import { useMemo, type CSSProperties } from 'react'
import { href } from '../app/router'
import { useWorld } from '../app/world'
import { addDays, dayIn, diffDays, formatDate, relativeDay, weekday } from '../domain/dates'
import { computeGrades } from '../domain/grades'
import { goalProgress } from '../domain/habits'
import { projectProgress } from '../domain/insights'
import { compareTasks, dueDay, isOpen } from '../domain/tasks'
import type { ISODate, Task } from '../domain/types'
import { many, pc } from '../domain/words'
import { PHONE, useMedia } from '../ui/useMedia'
import { openTask } from './editors'
import { swatch } from './TaskRow'

const SPAN = 21, STUCK = 'No next step'
interface Line { key: string; name: string; to: string; color?: string; state: string; marks: { day: ISODate; title: string; id?: string; end?: boolean }[]; next?: Task; idle: string }

export function Register() {
  const { v: { db, now, tz, D0: d0 } } = useWorld(), phone = useMedia(PHONE)
  const groups = useMemo(() => {
    const end = addDays(d0, SPAN - 1), open = db.tasks.filter(t => isOpen(t) && !t.parent_id), first = compareTasks(now, tz)
    const marks = (list: Task[]) => list.flatMap(t => { const day = dueDay(t, tz); return day && day <= end ? [{ day: day < d0 ? d0 : day, title: `${t.title}, due ${dayIn(day, d0)}`, id: t.id }] : [] })
    const inside = (d: ISODate | null): d is ISODate => !!d && d >= d0 && d <= end, next = (list: Task[]) => [...list].sort(first)[0]
    const term = db.terms.find(t => t.is_current) ?? db.terms[0]
    const subjects = db.subjects.filter(s => !s.archived && (!term || s.term_id === term.id)).map((s): Line => {
      const mine = open.filter(t => t.subject_id === s.id), g = computeGrades(db.grading_categories.filter(c => c.subject_id === s.id), db.assessments.filter(a => a.subject_id === s.id), s.grading_method, s.target_percent)
      return { key: s.id, name: s.name, to: `/study/${s.id}`, color: s.color, state: g.current === null ? 'No grades yet' : `${pc(g.current)}% so far${s.target_percent ? `, aiming for ${s.target_percent}%` : ''}`, marks: marks(mine), next: next(mine), idle: 'No open work' }
    })
    const projects = db.projects.filter(p => p.status === 'active').map((p): Line => {
      const mine = open.filter(t => t.project_id === p.id), prog = projectProgress(p, db.milestones, db.tasks)
      const stones = db.milestones.filter(m => m.project_id === p.id && !m.completed_at && inside(m.due_date)).map(m => ({ day: m.due_date!, title: `Milestone: ${m.title}, ${dayIn(m.due_date!, d0)}` }))
      return { key: p.id, name: p.name, to: `/tasks?view=project&id=${p.id}`, state: prog ? prog.label : 'No milestones yet', next: next(mine), idle: STUCK,
        marks: [...marks(mine), ...stones, ...(inside(p.deadline) ? [{ day: p.deadline, title: `Project deadline, ${dayIn(p.deadline, d0)}`, end: true }] : [])] }
    })
    const goals = db.goals.filter(g => g.status === 'active').map((g): Line => {
      const own = db.projects.filter(p => p.goal_id === g.id).map(p => p.id), p = goalProgress(g, db.projects, db.milestones, db.tasks)
      return { key: g.id, name: g.title, to: '/review?part=goals', state: p?.label ?? 'No measure yet', next: next(open.filter(t => t.project_id && own.includes(t.project_id))), idle: g.metric_target ? 'Tracked by its number' : 'No linked work',
        marks: inside(g.target_date) ? [{ day: g.target_date, title: `Target date, ${dayIn(g.target_date, d0)}`, end: true }] : [] }
    })
    const rest = open.filter(t => !t.subject_id && !t.project_id)
    return [
      { name: 'Subjects', add: '/study', word: 'Open Study', empty: 'No subjects this term. Paste your registration form in Study to add them at once.', lines: subjects },
      { name: 'Projects', add: '/tasks?view=projects', word: 'Open projects', empty: 'No active projects.', lines: projects },
      { name: 'Goals', add: '/review?part=goals', word: 'Go to goals', empty: 'No goals yet.', lines: goals },
      { name: 'Everything else', add: '/tasks', word: 'Open tasks', empty: 'Nothing outside a subject or project.', lines: rest.length ? [{ key: 'rest', name: 'Tasks on their own', to: '/tasks', state: `${rest.length} open`, marks: marks(rest), next: next(rest), idle: '' } as Line] : [] },
    ]
  }, [db, now, tz, d0])

  const stuck = groups[1].lines.filter(l => !l.next), full = groups.flatMap(g => g.lines).sort((a, b) => b.marks.length - a.marks.length)[0]
  const days = Array.from({ length: SPAN }, (_, i) => addDays(d0, i)), rest = (d: ISODate) => (weekday(d) % 6 ? undefined : 'rest')
  return (
    <section id="areas" aria-labelledby="areas-say">
      <h2 id="areas-say">{stuck.length === 1 ? <><b>{stuck[0].name}</b> has no next step.</> : stuck.length ? <><b>{many(stuck.length, 'project')}</b> have no next step.</> : full?.marks.length ? <><b>{full.name}</b> has {many(full.marks.length, 'thing')} due in three weeks, the most.</> : 'Nothing is due in the next three weeks.'}</h2>
      <div className="register" style={{ '--n': SPAN } as CSSProperties}>
        <p className="reg-row reg-head" aria-hidden="true"><span /><span className="reg-axis">{days.map((d, i) => <i key={d} className={rest(d)}>{i === 0 ? 'Today' : weekday(d) === 1 && i > 2 ? formatDate(d) : ''}</i>)}</span><span /></p>
        {groups.map(g => (
          <div key={g.name} role="group" aria-label={g.name}>
            <h3>{g.name}</h3>
            {g.lines.length ? <ul>{g.lines.map(l => (
              <li key={l.key} className="reg-row">
                <a className="reg-name" href={href(l.to)}><b>{l.color && swatch(l.color)}{l.name}</b><span>{l.state}</span></a>
                <span className="reg-axis">
                  {days.map(d => <i key={d} className={rest(d)} aria-hidden="true" />)}
                  {[...new Set(l.marks.map(m => m.day))].flatMap(day => {
                    const all = l.marks.filter(m => m.day === day), at = (n: number) => ({ '--at': diffDays(d0, day), '--nth': n }) as CSSProperties
                    const more = { className: 'mark and num', style: at(1), title: all.slice(1).map(m => m.title).join('\n'), children: <>+{all.length - 1}<span className="vh"> more {relativeDay(day, d0) === 'Today' ? 'today' : `on ${dayIn(day, d0)}`} in {l.name}</span></> }
                    // Two fit above each other at a size a mouse can hit; the rest are counted and one press away. On a phone days are too narrow for buttons: the row's own links open the work.
                    return [...all.slice(0, all.length > 2 ? 1 : 2).map((m, n) => m.id && !phone ? <button key={day + n} type="button" className="mark" style={at(n)} title={m.title} aria-label={m.title} onClick={() => openTask(m.id!)} />
                      : <span key={day + n} role="img" className={`mark ${m.end ? 'end' : m.id ? '' : 'stone'}`} style={at(n)} title={m.title} aria-label={m.title} />),
                    ...(all.length > 2 ? [phone ? <span key={`${day}+`} {...more} /> : <a key={`${day}+`} href={href(l.to)} {...more} />] : [])]
                  })}
                </span>
                <span className="reg-next">{l.next ? <><button type="button" className="linkish" onClick={() => openTask(l.next!.id)}>{l.next.title}</button>{dueDay(l.next, tz) && <span>due {dayIn(dueDay(l.next, tz)!, d0)}</span>}</> : <span className={l.idle === STUCK ? 'late' : undefined}>{l.idle}</span>}</span>
              </li>))}</ul> : <p className="hint">{g.empty} <a href={href(g.add)}>{g.word}</a></p>}
          </div>
        ))}
      </div>
      <p className="hint">A bar is a task on its deadline, a diamond a milestone, a line the last day of a project or a goal.</p>
    </section>
  )
}
