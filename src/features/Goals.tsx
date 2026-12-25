// What the work is for, and the regular work that gets there. Two sections of the Review page, each with its forms.
import { useState, type FormEvent } from 'react'
import { href } from '../app/router'
import { useWorld } from '../app/world'
import { useSettings, useTables, useWrite } from '../data/store'
import { diffDays, formatDate, yearIf } from '../domain/dates'
import { cadence, goalProgress } from '../domain/habits'
import { compareTasks, isOpen } from '../domain/tasks'
import { COLORS, GOAL_AREAS, type Color, type Goal, type GoalArea, type GoalStatus, type Habit } from '../domain/types'
import { words } from '../domain/words'
import { Dialog, Field, Progress, Segmented, ask, confirmDiscard } from '../ui/ui'
import { toast } from '../ui/toast'
import { openTask } from './editors'
import { HabitRow } from './Habits'

const AREA: Record<GoalArea, string> = { academics: 'Academics', career: 'Career', health: 'Health', finance: 'Finance', personal: 'Personal', skills: 'Skills' }
const STATUS: [GoalStatus, string][] = [['active', 'Active'], ['paused', 'Paused'], ['achieved', 'Achieved'], ['dropped', 'Dropped']]

const countdown = (n: number) => (n < 0 ? `${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'today' : n < 60 ? `${n} day${n === 1 ? '' : 's'} left` : `${Math.round(n / 30.4)} months left`)

export function Habits() {
  const { v } = useWorld(), habits = v.habits(), left = habits.filter(h => h.due && !h.today), [edit, setEdit] = useState<Habit | 'new' | null>(null)
  return (
    <section id="habits" aria-labelledby="habits-say">
      <h2 id="habits-say">{!habits.length ? 'No habit yet.' : !habits.some(h => h.due) ? 'No habit is planned for today.' : !left.length ? 'Every habit is logged for today.' : left.length < 3 ? <><b>{left.map(h => h.name).join(' and ')}</b> {left.length > 1 ? 'are' : 'is'} still open today.</> : `${words(left.length)} habits are still open today.`}</h2>
      {habits.length ? <ul className="habits">{habits.map(h => <HabitRow key={h.id} habit={h.raw} logs={v.db.habit_logs} today={v.D0} pick trend side={<button type="button" className="text" aria-label={`Edit ${h.name}`} onClick={() => setEdit(h.raw)}>Edit</button>} />)}</ul>
        : <p className="hint">Training, reading, review. Set how many days a week is enough.</p>}
      <button type="button" className="text add" onClick={() => setEdit('new')}>Add a habit</button>
      {edit && <HabitForm habit={edit === 'new' ? undefined : edit} count={v.db.habits.length} today={v.D0} onClose={() => setEdit(null)} />}
    </section>
  )
}

export function Goals() {
  const { v } = useWorld(), { db, D0: d0 } = v, [status, setStatus] = useState<GoalStatus>('active'), [edit, setEdit] = useState<Goal | 'new' | null>(null)
  const first = compareTasks(v.now, v.tz), active = db.goals.filter(g => g.status === 'active').length
  const list = db.goals.filter(g => g.status === status).sort((a, b) => (a.target_date ?? '9').localeCompare(b.target_date ?? '9') || a.sort_order - b.sort_order).map(g => {
    const projects = db.projects.filter(p => p.goal_id === g.id && p.status !== 'archived')
    return { g, projects, progress: goalProgress(g, db.projects, db.milestones, db.tasks), next: db.tasks.filter(t => isOpen(t) && !t.parent_id && projects.some(p => p.id === t.project_id)).sort(first)[0] }
  })
  const stuck = status === 'active' ? list.filter(x => x.projects.length && !x.next) : []
  return (
    <section id="goals" aria-labelledby="goals-say">
      <h2 id="goals-say">{!db.goals.length ? 'No goal yet.' : stuck.length === 1 ? <><b>{stuck[0].g.title}</b> has no next step.</> : stuck.length ? `${words(stuck.length)} goals have no next step.` : active ? `${words(active)} active goal${active === 1 ? '' : 's'}.` : 'No active goal.'}</h2>
      {db.goals.length > active && <Segmented label="Goal status" value={status} onChange={setStatus} options={STATUS.map(([k, l]) => [k, `${l} (${db.goals.filter(g => g.status === k).length})`])} />}
      {list.length ? <ul className="lines goals">{list.map(({ g, projects, progress: p, next }) => (
        <li key={g.id}><b>{g.title}</b><span className="num">{p?.label}</span>
          {p ? <Progress value={p.pct} label={`${g.title} progress`} /> : <p>No measure yet. Link a project or set a number to track.</p>}
          {g.why && <p>{g.why}</p>}
          <p>{AREA[g.area]}{g.target_date && <>, by {formatDate(g.target_date, { month: 'long', day: 'numeric', ...yearIf(g.target_date, d0) })}{g.status === 'active' && `, ${countdown(diffDays(d0, g.target_date))}`}</>}{projects.map(x => <span key={x.id}>, <a href={href(`/tasks?view=project&id=${x.id}`)}>{x.name}</a></span>)}</p>
          {g.status === 'active' && projects.length > 0 && <p>{next ? <>Next: <button type="button" className="linkish" onClick={() => openTask(next.id)}>{next.title}</button></> : <span className="late">No open task in the linked projects</span>}</p>}
          {g.metric_target !== null && <Measure goal={g} />}
          <button type="button" className="text" aria-label={`Edit ${g.title}`} onClick={() => setEdit(g)}>Edit</button></li>))}</ul>
        : <p className="hint">{db.goals.length ? `No ${status} goals.` : 'Name an outcome, then link the projects that move it. Two or three at a time is plenty.'}</p>}
      <button type="button" className="text add" onClick={() => setEdit('new')}>Add a goal</button>
      {edit && <GoalForm goal={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </section>
  )
}

function Measure({ goal: g }: { goal: Goal }) {
  const write = useWrite()
  const [v, setV] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    const n = Number(v)
    if (v.trim() && Number.isFinite(n) && await write.update('goals', g.id, { metric_current: n })) setV('')
  }
  return <form className="add-line" onSubmit={save}>
    <input className="input num" inputMode="decimal" placeholder={`Now ${g.metric_current ?? 0}`} aria-label={`Current ${g.metric_unit ?? 'value'} for ${g.title}`} value={v} onChange={e => setV(e.target.value)} />
    <button className="btn" disabled={!v.trim()}>Update</button></form>
}

function GoalForm({ goal, onClose }: { goal?: Goal; onClose: () => void }) {
  const write = useWrite()
  const [init] = useState(() => ({ title: goal?.title ?? '', why: goal?.why ?? '', area: goal?.area ?? 'academics' as GoalArea, status: goal?.status ?? 'active' as GoalStatus, target: goal?.target_date ?? '',
    unit: goal?.metric_unit ?? '', goalValue: goal?.metric_target?.toString() ?? '', now: goal?.metric_current?.toString() ?? '' }))
  const [f, setF] = useState(init)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const up = (p: Partial<typeof f>) => setF(s => ({ ...s, ...p }))
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!f.title.trim()) return setErr('Name the goal.')
    const target = f.goalValue.trim() ? Number(f.goalValue) : null, current = f.now.trim() ? Number(f.now) : null
    if (target !== null && !(target > 0)) return setErr('The target must be a number above 0.')
    if (current !== null && !Number.isFinite(current)) return setErr('The current value must be a number.')
    const row: Partial<Goal> = { title: f.title.trim().slice(0, 200), why: f.why.trim() || null, area: f.area, status: f.status, target_date: f.target || null, metric_unit: f.unit.trim() || null, metric_target: target, metric_current: current,
      achieved_at: f.status === 'achieved' ? goal?.achieved_at ?? new Date().toISOString() : null }
    setBusy(true)
    const ok = goal ? await write.update('goals', goal.id, row) : await write.insert('goals', [row])
    setBusy(false)
    if (ok) onClose(); else setErr('Not saved. Your input is still here.')
  }
  async function remove() {
    if (!await ask({ title: `Delete “${goal!.title}”?`, body: 'Linked projects and habits stay. To keep a record instead, set the status to Dropped.', confirm: 'Delete goal', danger: true })) return
    if (await write.remove('goals', [goal!.id])) { toast({ message: 'Goal deleted' }); onClose() }
  }
  return (
    <Dialog open onClose={onClose} title={goal ? 'Edit goal' : 'New goal'} dirty={JSON.stringify(f) !== JSON.stringify(init)} footer={<>
      {goal && <div className="left"><button type="button" className="btn btn-danger" onClick={remove}>Delete</button></div>}
      <button type="button" className="btn" onClick={async () => { if (JSON.stringify(f) === JSON.stringify(init) || await confirmDiscard()) onClose() }}>Cancel</button><button className="btn btn-primary" form="goal-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="goal-form" className="form-grid" onSubmit={save} noValidate>
        {err && <p className="form-error full" role="alert">{err}</p>}
        <Field label="Goal" className="full"><input className="input" data-focus value={f.title} onChange={e => up({ title: e.target.value })} placeholder="like Finish the term with a 1.75 average" /></Field>
        <Field label="Why it matters" className="full"><input className="input" value={f.why} onChange={e => up({ why: e.target.value })} /></Field>
        <Field label="Area"><select className="select" value={f.area} onChange={e => up({ area: e.target.value as GoalArea })}>{GOAL_AREAS.map(a => <option key={a} value={a}>{AREA[a]}</option>)}</select></Field>
        <Field label="Target date"><input className="input" type="date" value={f.target} onChange={e => up({ target: e.target.value })} /></Field>
        {goal && <Field label="Status"><select className="select" value={f.status} onChange={e => up({ status: e.target.value as GoalStatus })}>{STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>}
        <details className="how fold full" open={!!goal?.metric_target}><summary>Track a number</summary>
          <div className="form-grid"><Field label="Target"><input className="input" inputMode="decimal" value={f.goalValue} onChange={e => up({ goalValue: e.target.value })} placeholder="like 12" /></Field>
            <Field label="Unit"><input className="input" value={f.unit} maxLength={30} onChange={e => up({ unit: e.target.value })} placeholder="like books" /></Field>
            <Field label="Now"><input className="input" inputMode="decimal" value={f.now} onChange={e => up({ now: e.target.value })} /></Field></div></details>
      </form>
    </Dialog>
  )
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
function HabitForm({ habit, count, today: d0, onClose }: { habit?: Habit; count: number; today: string; onClose: () => void }) {
  const write = useWrite()
  const { data } = useTables('goals')
  const { week_start } = useSettings()
  const [init] = useState(() => ({ name: habit?.name ?? '', mode: habit?.weekdays.length ? 'days' as const : 'count' as 'days' | 'count', days: habit?.weekdays ?? [], times: habit?.times_per_week ?? 3, unit: habit?.unit ?? '', color: habit?.color ?? 'green' as Color, goal: habit?.goal_id ?? '' }))
  const [f, setF] = useState(init)
  const [err, setErr] = useState('')
  const up = (p: Partial<typeof f>) => setF(s => ({ ...s, ...p }))
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setErr('Name the habit.')
    if (f.mode === 'days' && !f.days.length) return setErr('Pick at least one weekday.')
    const row: Partial<Habit> = { name: f.name.trim().slice(0, 120), weekdays: f.mode === 'days' ? [...f.days].sort() : [], times_per_week: f.times, unit: f.unit.trim() || null, color: f.color, goal_id: f.goal || null }
    const ok = habit ? await write.update('habits', habit.id, row) : await write.insert('habits', [{ ...row, start_date: d0, sort_order: count + 1 }])
    if (ok) onClose(); else setErr('Not saved. Your input is still here.')
  }
  async function archive() {
    if (await write.update('habits', habit!.id, { archived: true })) { toast({ message: 'Habit archived; its history is kept', action: { label: 'Undo', run: () => void write.update('habits', habit!.id, { archived: false }, { force: true }) } }); onClose() }
  }
  const order = Array.from({ length: 7 }, (_, i) => (i + week_start) % 7)
  return (
    <Dialog open onClose={onClose} title={habit ? 'Edit habit' : 'New habit'} dirty={JSON.stringify(f) !== JSON.stringify(init)} footer={<>
      {habit && <div className="left"><button type="button" className="btn" onClick={archive}>Archive</button></div>}
      <button type="button" className="btn" onClick={async () => { if (JSON.stringify(f) === JSON.stringify(init) || await confirmDiscard()) onClose() }}>Cancel</button><button className="btn btn-primary" form="habit-form">Save</button></>}>
      <form id="habit-form" className="form-grid" onSubmit={save} noValidate>
        {err && <p className="form-error full" role="alert">{err}</p>}
        <Field label="Habit" className="full"><input className="input" data-focus value={f.name} onChange={e => up({ name: e.target.value })} placeholder="like Strength training" /></Field>
        <div className="full field"><span>How often</span>
          <Segmented label="How often" value={f.mode} onChange={mode => up({ mode })} options={[['count', 'Any days'], ['days', 'Set weekdays']]} />
          {f.mode === 'days'
            ? <div className="segmented" role="group" aria-label="Weekdays">{order.map(d => <button key={d} type="button" aria-pressed={f.days.includes(d)} onClick={() => up({ days: f.days.includes(d) ? f.days.filter(x => x !== d) : [...f.days, d] })}>{DAYS[d]}</button>)}</div>
            : <label className="check"><select className="select short" aria-label="Days a week" value={f.times} onChange={e => up({ times: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6, 7].map(n => <option key={n}>{n}</option>)}</select>days a week</label>}
          <span className="hint">{cadence({ weekdays: f.mode === 'days' ? f.days : [], times_per_week: f.times })}</span></div>
        <Field label="Amount unit (optional)" hint="Record a number each time, like km or pages."><input className="input" value={f.unit} maxLength={30} onChange={e => up({ unit: e.target.value })} /></Field>
        <Field label="Color"><select className="select" value={f.color} onChange={e => up({ color: e.target.value as Color })}>{COLORS.map(c => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select></Field>
        {data.goals.length > 0 && <Field label="Goal"><select className="select" value={f.goal} onChange={e => up({ goal: e.target.value })}><option value="">None</option>{data.goals.filter(g => g.status === 'active' || g.id === f.goal).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select></Field>}
      </form>
    </Dialog>
  )
}
