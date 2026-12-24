import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { href } from '../app/router'
import { useSettings, useTables, useWrite } from '../data/store'
import { diffDays, formatDate, today } from '../domain/dates'
import { cadence, goalProgress } from '../domain/habits'
import { compareTasks, isOpen } from '../domain/tasks'
import { COLORS, GOAL_AREAS, type Color, type Goal, type GoalArea, type GoalStatus, type Habit } from '../domain/types'
import { HabitRow } from '../features/Habits'
import { Card, Dialog, Empty, ErrorState, Field, Loading, PageHead, Progress, Segmented, ask } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'

const AREA: Record<GoalArea, string> = { academics: 'Academics', career: 'Career', health: 'Health', finance: 'Finance', personal: 'Personal', skills: 'Skills' }
const STATUS: [GoalStatus, string][] = [['active', 'Active'], ['paused', 'Paused'], ['achieved', 'Achieved'], ['dropped', 'Dropped']]

const countdown = (n: number) => (n < 0 ? `${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'today' : n < 60 ? `${n} day${n === 1 ? '' : 's'} left` : `${Math.round(n / 30.4)} months left`)

export default function Goals() {
  const { data, ready, error, refetch } = useTables('goals', 'habits', 'habit_logs', 'projects', 'milestones', 'tasks')
  const { timezone: tz } = useSettings()
  const now = useNow()
  const [status, setStatus] = useState<GoalStatus>('active')
  const [goal, setGoal] = useState<Goal | 'new' | null>(null)
  const [habit, setHabit] = useState<Habit | 'new' | null>(null)
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading goals" />
  const d0 = today(tz, now)
  const list = data.goals.filter(g => g.status === status).sort((a, b) => (a.target_date ?? '9').localeCompare(b.target_date ?? '9') || a.sort_order - b.sort_order)
  const habits = data.habits.filter(h => !h.archived).sort((a, b) => a.sort_order - b.sort_order)
  const cmp = compareTasks(now, tz)

  return (
    <>
      <PageHead title="Goals and habits" sub="What you are working toward, and the regular work that gets you there.">
        <button className="btn" onClick={() => setHabit('new')}><Plus size={16} aria-hidden="true" />Habit</button>
        <button className="btn btn-primary" onClick={() => setGoal('new')}><Plus size={16} aria-hidden="true" />Goal</button>
      </PageHead>
      <div className="today-grid">
        <div className="stack">
          {data.goals.length > 0 && <Segmented label="Goal status" value={status} onChange={setStatus} options={STATUS.map(([v, l]) => [v, `${l} (${data.goals.filter(g => g.status === v).length})`])} />}
          {list.length === 0 && <div className="card"><Empty title={data.goals.length ? `No ${status} goals` : 'No goals yet'} action={data.goals.length ? undefined : <button className="btn btn-primary" onClick={() => setGoal('new')}>Add a goal</button>}>
            {data.goals.length ? undefined : 'Name an outcome, then link the projects that move it. Two or three at a time is plenty.'}</Empty></div>}
          {list.map(g => {
            const p = goalProgress(g, data.projects, data.milestones, data.tasks)
            const projects = data.projects.filter(x => x.goal_id === g.id && x.status !== 'archived')
            const next = data.tasks.filter(t => isOpen(t) && !t.parent_id && projects.some(x => x.id === t.project_id)).sort(cmp)[0]
            return (
              <article key={g.id} className="card goal" aria-label={g.title}>
                <div className="row"><span className="badge">{AREA[g.area]}</span>{g.target_date && <span className="small muted">by {formatDate(g.target_date, { month: 'short', day: 'numeric', year: 'numeric' })}{g.status === 'active' && `, ${countdown(diffDays(d0, g.target_date))}`}</span>}
                  <button className="icon-btn sm" style={{ marginLeft: 'auto' }} aria-label={`Edit ${g.title}`} onClick={() => setGoal(g)}><Pencil size={15} /></button></div>
                <h2>{g.title}</h2>
                {g.why && <p className="small muted">{g.why}</p>}
                {p ? <div className="goal-progress"><Progress value={p.pct} label={`${g.title} progress`} /><span className="small num">{p.label}</span></div>
                  : <p className="small muted">No measure yet. Link a project or set a number to track.</p>}
                {g.metric_target !== null && <Measure goal={g} />}
                {projects.length > 0 && <ul className="goal-projects">{projects.map(x => <li key={x.id}><a href={href(`/projects/${x.id}`)}>{x.name}</a></li>)}</ul>}
                {g.status === 'active' && projects.length > 0 && <p className={`small ${next ? '' : 'text-orange'}`}><strong>Next:</strong> {next ? next.title : 'No open task in the linked projects'}</p>}
              </article>
            )
          })}
        </div>
        <Card title="Habits" count={habits.length || undefined}>
          {habits.length ? <ul className="habits">{habits.map(h => <HabitRow key={h.id} habit={h} logs={data.habit_logs} today={d0} pick
            trend side={<button className="icon-btn sm" aria-label={`Edit ${h.name}`} onClick={() => setHabit(h)}><Pencil size={15} /></button>} />)}</ul>
            : <Empty title="No habits yet" action={<button className="btn" onClick={() => setHabit('new')}>Add a habit</button>}>Training, reading, review. Set how many days a week is enough.</Empty>}
        </Card>
      </div>
      {goal && <GoalForm goal={goal === 'new' ? undefined : goal} onClose={() => setGoal(null)} />}
      {habit && <HabitForm habit={habit === 'new' ? undefined : habit} count={data.habits.length} today={d0} onClose={() => setHabit(null)} />}
    </>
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
  return <form className="quick-add" style={{ margin: 0 }} onSubmit={save}>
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
      {goal && <div className="left"><button type="button" className="btn btn-danger" onClick={remove}><Trash2 size={16} aria-hidden="true" />Delete</button></div>}
      <button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="goal-form" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
      <form id="goal-form" className="form-grid" onSubmit={save} noValidate>
        {err && <p className="form-error full" role="alert">{err}</p>}
        <Field label="Goal" className="full"><input className="input" data-focus value={f.title} onChange={e => up({ title: e.target.value })} placeholder="Finish the term with a 1.75 average" /></Field>
        <Field label="Why it matters" className="full"><input className="input" value={f.why} onChange={e => up({ why: e.target.value })} /></Field>
        <Field label="Area"><select className="select" value={f.area} onChange={e => up({ area: e.target.value as GoalArea })}>{GOAL_AREAS.map(a => <option key={a} value={a}>{AREA[a]}</option>)}</select></Field>
        <Field label="Target date"><input className="input" type="date" value={f.target} onChange={e => up({ target: e.target.value })} /></Field>
        {goal && <Field label="Status"><select className="select" value={f.status} onChange={e => up({ status: e.target.value as GoalStatus })}>{STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>}
        <details className="more full" open={!!goal?.metric_target}><summary>Track a number</summary>
          <div className="form-grid"><Field label="Target"><input className="input" inputMode="decimal" value={f.goalValue} onChange={e => up({ goalValue: e.target.value })} placeholder="12" /></Field>
            <Field label="Unit"><input className="input" value={f.unit} maxLength={30} onChange={e => up({ unit: e.target.value })} placeholder="books" /></Field>
            <Field label="Now"><input className="input" inputMode="decimal" value={f.now} onChange={e => up({ now: e.target.value })} placeholder="0" /></Field></div></details>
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
      <button type="button" className="btn" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="habit-form">Save</button></>}>
      <form id="habit-form" className="form-grid" onSubmit={save} noValidate>
        {err && <p className="form-error full" role="alert">{err}</p>}
        <Field label="Habit" className="full"><input className="input" data-focus value={f.name} onChange={e => up({ name: e.target.value })} placeholder="Strength training" /></Field>
        <div className="full field"><span>How often</span>
          <Segmented label="How often" value={f.mode} onChange={mode => up({ mode })} options={[['count', 'Any days'], ['days', 'Set weekdays']]} />
          {f.mode === 'days'
            ? <div className="segmented" role="group" aria-label="Weekdays">{order.map(d => <button key={d} type="button" aria-pressed={f.days.includes(d)} onClick={() => up({ days: f.days.includes(d) ? f.days.filter(x => x !== d) : [...f.days, d] })}>{DAYS[d]}</button>)}</div>
            : <label className="check"><select className="select" style={{ width: 'auto' }} aria-label="Days a week" value={f.times} onChange={e => up({ times: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6, 7].map(n => <option key={n}>{n}</option>)}</select>days a week</label>}
          <span className="hint">{cadence({ weekdays: f.mode === 'days' ? f.days : [], times_per_week: f.times })}</span></div>
        <Field label="Amount unit (optional)" hint="Record a number each time, like km or pages."><input className="input" value={f.unit} maxLength={30} onChange={e => up({ unit: e.target.value })} /></Field>
        <Field label="Color"><select className="select" value={f.color} onChange={e => up({ color: e.target.value as Color })}>{COLORS.map(c => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</select></Field>
        {data.goals.length > 0 && <Field label="Goal"><select className="select" value={f.goal} onChange={e => up({ goal: e.target.value })}><option value="">None</option>{data.goals.filter(g => g.status === 'active' || g.id === f.goal).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}</select></Field>}
      </form>
    </Dialog>
  )
}
