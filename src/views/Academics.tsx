import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, BookOpen, CalendarPlus, ClipboardPaste, Plus, Trash2 } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, formatDate, formatTime, localDate, relativeDay, today, weekday, zoned } from '../domain/dates'
import { computeGrades, weightedAverage } from '../domain/grades'
import { STAGES, STAGE_LABEL, stageOf, toStage } from '../domain/academics'
import { isDue, review } from '../domain/study'
import { compareTasks, dueDay, isOpen } from '../domain/tasks'
import { describe as describeRule } from '../domain/recurrence'
import { COLORS, type AcademicRequirement, type Color, type Subject, type Task, type Term } from '../domain/types'
import { href, navigate } from '../app/router'
import { openEvent, openTask } from '../features/editors'
import { ScheduleImport } from '../features/ScheduleImport'
import { Card, Dialog, Empty, ErrorState, Field, Loading, PageHead, ask } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'

// ---------------------------------------------------------------- shared pieces
function Pipeline({ task, req }: { task: Task; req?: AcademicRequirement }) {
  const write = useWrite()
  const stage = stageOf(task, req)
  const idx = STAGES.indexOf(stage)
  async function go(s: (typeof STAGES)[number]) {
    const ch = toStage(s, task, req, new Date().toISOString())
    if (!(await write.update('tasks', task.id, ch.task))) return
    if (req) await write.update('academic_requirements', task.id, ch.req)
    else await write.insert('academic_requirements', [{ task_id: task.id, ...ch.req }])
  }
  return (
    <div className="pipeline" role="group" aria-label={`Stage of ${task.title}: ${STAGE_LABEL[stage]}`}>
      {STAGES.map((s, i) => (
        <button key={s} type="button" aria-pressed={s === stage} className={i < idx ? 'past' : ''} onClick={() => s !== stage && go(s)}>{STAGE_LABEL[s]}</button>
      ))}
    </div>
  )
}

function RequirementList({ tasks, reqs, subjects, tz, d0 }: { tasks: Task[]; reqs: AcademicRequirement[]; subjects: Subject[]; tz: string; d0: string }) {
  if (!tasks.length) return <Empty title="No requirements" />
  return (
    <ul className="list">
      {tasks.map(t => {
        const r = reqs.find(x => x.task_id === t.id)
        const due = dueDay(t, tz)
        const s = subjects.find(x => x.id === t.subject_id)
        const overdue = isOpen(t) && due && due < d0
        return (
          <li key={t.id} className="task" style={{ gridTemplateColumns: 'minmax(0,1fr)' }}>
            <button className="task-main" onClick={() => openTask(t.id)}>
              <span className="task-title">{t.title}</span>
              <span className="task-meta">
                {r && <span className="badge">{r.requirement_type}</span>}
                {s && <span>{s.code ?? s.name}</span>}
                {due && <span className={overdue ? 'text-red' : ''}>{overdue ? 'Overdue · ' : 'Due '}{relativeDay(due, d0)}{t.due_at ? `, ${formatTime(t.due_at, tz)}` : ''}</span>}
              </span>
            </button>
            <Pipeline task={t} req={r} />
          </li>
        )
      })}
    </ul>
  )
}

/** Inline numeric/text cell that saves on blur or Enter, not on every keystroke. */
function Cell({ value, onSave, label, type = 'text', width = 90, step }: { value: string; onSave: (v: string) => unknown; label: string; type?: string; width?: number; step?: string }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const commit = () => { if (v !== value) onSave(v) }
  return <input className="input" aria-label={label} type={type} step={step} value={v} style={{ width }} onChange={e => setV(e.target.value)} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setV(value) }} />
}

// ---------------------------------------------------------------- overview
export default function Academics() {
  const { data, ready, error, refetch } = useTables('terms', 'subjects', 'tasks', 'academic_requirements', 'grading_categories', 'assessments', 'study_topics')
  const { timezone: tz, review_ladder } = useSettings()
  const write = useWrite()
  const now = useNow()
  const [termId, setTermId] = useState<string | null>(null)
  const [termsOpen, setTermsOpen] = useState(false)
  const [subjectOpen, setSubjectOpen] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const [pasting, setPasting] = useState(false)
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading academics" />
  const d0 = today(tz, now)
  const term = data.terms.find(t => t.id === termId) ?? data.terms.find(t => t.is_current) ?? data.terms[0]
  const subjects = data.subjects.filter(s => (term ? s.term_id === term.id : true) && !s.archived)
  const ids = new Set(subjects.map(s => s.id))
  const reqTasks = data.tasks.filter(t => t.kind === 'requirement' && !t.parent_id && (!term || (t.subject_id && ids.has(t.subject_id)) || !t.subject_id))
  const remaining = reqTasks.filter(t => stageOf(t, data.academic_requirements.find(r => r.task_id === t.id)) !== 'graded' && t.status !== 'archived')
    .filter(t => showDone || !['submitted', 'confirmed'].includes(stageOf(t, data.academic_requirements.find(r => r.task_id === t.id))))
    .sort(compareTasks(now, tz))
  const reviews = data.study_topics.filter(t => ids.has(t.subject_id) && isDue(t, d0))
  const gwa = weightedAverage(subjects.map(s => ({ units: s.units, grade: s.official_grade })))

  return (
    <>
      <PageHead title="Academics" sub={term ? `${term.name}${term.school_year ? ` · ${term.school_year}` : ''}` : 'Set up your current term to begin.'}>
        {data.terms.length > 1 && (
          <select className="select" aria-label="Term" style={{ width: 'auto' }} value={term?.id} onChange={e => setTermId(e.target.value)}>
            {data.terms.map(t => <option key={t.id} value={t.id}>{t.name}{t.is_current ? ' (current)' : ''}</option>)}
          </select>
        )}
        <button className="btn" onClick={() => setTermsOpen(true)}>Terms</button>
        {term && <button className="btn" onClick={() => setPasting(true)}><ClipboardPaste size={16} aria-hidden="true" />Paste schedule</button>}
        <button className="btn" onClick={() => setSubjectOpen(true)} disabled={!term}><Plus size={16} aria-hidden="true" />Subject</button>
        <button className="btn btn-primary" onClick={() => openTask(undefined, { kind: 'requirement' })}><Plus size={16} aria-hidden="true" />Requirement</button>
      </PageHead>

      {!term ? (
        <div className="card"><Empty title="No academic term yet" action={<button className="btn btn-primary" onClick={() => setTermsOpen(true)}>Add a term</button>}>
          Add your current semester, then its subjects, class schedule and grading rules.</Empty></div>
      ) : <>
        <div className="tiles" style={{ marginBottom: 16 }}>
          {subjects.map(s => {
            const g = computeGrades(data.grading_categories.filter(c => c.subject_id === s.id), data.assessments.filter(a => a.subject_id === s.id), s.grading_method, s.target_percent)
            const next = data.tasks.filter(t => t.subject_id === s.id && t.kind === 'requirement' && isOpen(t)).sort(compareTasks(now, tz))[0]
            return (
              <a key={s.id} className="card tile" href={href(`/academics/subjects/${s.id}`)} style={{ textDecoration: 'none' }}>
                <div className="row"><span className={`dot`} style={{ color: `var(--${s.color})` }} aria-hidden="true" /><span className="small muted">{s.code}</span>
                  {s.units ? <span className="small muted" style={{ marginLeft: 'auto' }}>{s.units} units</span> : null}</div>
                <h3>{s.name}</h3>
                <div className="row" style={{ alignItems: 'baseline' }}>
                  <span className="big-num" style={{ fontSize: '1.5rem' }}>{g.current === null ? '—' : `${g.current.toFixed(1)}%`}</span>
                  <span className="small muted">estimated standing</span>
                </div>
                {!g.weightsValid && g.categories.length > 0 && <span className="small text-orange">Weights total {g.weightTotal}%, not 100%</span>}
                <span className="small">{next ? <>Next: {next.title}{dueDay(next, tz) && <span className="muted"> · {relativeDay(dueDay(next, tz)!, d0)}</span>}</> : <span className="muted">No open requirements</span>}</span>
              </a>
            )
          })}
          {!subjects.length && <div className="card"><Empty title="No subjects in this term" action={<button className="btn btn-primary" onClick={() => setPasting(true)}>Paste my schedule</button>}>Paste your registration form to add every subject and class time at once.</Empty></div>}
        </div>

        <div className="today-grid">
          <Card title="Remaining requirements" count={remaining.length} actions={<label className="check small"><input type="checkbox" checked={showDone} onChange={e => setShowDone(e.target.checked)} />Include submitted</label>}>
            <RequirementList tasks={remaining} reqs={data.academic_requirements} subjects={data.subjects} tz={tz} d0={d0} />
          </Card>
          <div className="stack">
            <Card title="Reviews due" count={reviews.length}>
              {reviews.length ? <ul className="list">{reviews.map(t => (
                <li key={t.id} className="task" style={{ gridTemplateColumns: 'auto 1fr auto' }}>
                  <BookOpen size={18} className="muted" aria-hidden="true" />
                  <span><span className="task-title">{t.title}</span><span className="task-meta">{data.subjects.find(s => s.id === t.subject_id)?.code}</span></span>
                  <span className="row"><button className="btn btn-sm" onClick={() => write.update('study_topics', t.id, review(t, 'again', d0, review_ladder))}>Again</button>
                    <button className="btn btn-sm btn-primary" onClick={() => write.update('study_topics', t.id, review(t, 'good', d0, review_ladder))}>Reviewed</button></span>
                </li>))}</ul> : <p className="small muted">No reviews due today.</p>}
            </Card>
            <Card title="Term average (official grades)">
              <p className="big-num">{gwa === null ? '—' : gwa.toFixed(2)}</p>
              <p className="small muted">Units-weighted average of the official grades you entered per subject. Subjects without a numeric official grade are skipped. Not an official university record.</p>
            </Card>
          </div>
        </div>
      </>}
      {termsOpen && <TermsDialog onClose={() => setTermsOpen(false)} />}
      {pasting && term && <ScheduleImport term={term} onClose={() => setPasting(false)} />}
      {subjectOpen && term && <SubjectForm termId={term.id} onClose={() => setSubjectOpen(false)} />}
    </>
  )
}

// ---------------------------------------------------------------- terms
function TermsDialog({ onClose }: { onClose: () => void }) {
  const { data } = useTables('terms')
  const write = useWrite()
  const [f, setF] = useState({ name: '', school_year: '', start_date: '', end_date: '' })
  const [err, setErr] = useState('')
  async function add(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setErr('Name the term (e.g. 2nd Semester).')
    if (f.start_date && f.end_date && f.end_date < f.start_date) return setErr('The end date is before the start date.')
    const first = data.terms.length === 0
    if (await write.insert('terms', [{ name: f.name.trim(), school_year: f.school_year.trim() || null, start_date: f.start_date || null, end_date: f.end_date || null, is_current: first }])) {
      setF({ name: '', school_year: '', start_date: '', end_date: '' }); setErr('')
    }
  }
  async function makeCurrent(t: Term) {
    for (const o of data.terms) if (o.is_current && o.id !== t.id) await write.update('terms', o.id, { is_current: false })
    await write.update('terms', t.id, { is_current: true })
  }
  return (
    <Dialog open onClose={onClose} title="Academic terms" wide>
      <ul className="list">
        {data.terms.map(t => (
          <li key={t.id} className="task" style={{ gridTemplateColumns: '1fr auto' }}>
            <span><span className="task-title">{t.name}</span> <span className="task-meta">{t.school_year} {t.start_date && `· ${t.start_date} – ${t.end_date ?? '…'}`}</span></span>
            <span className="row">
              {t.is_current ? <span className="badge tone-blue">Current</span> : <button className="btn btn-sm" onClick={() => makeCurrent(t)}>Make current</button>}
              <button className="icon-btn sm" aria-label={`Delete ${t.name}`} onClick={async () => { if (await ask({ title: `Delete ${t.name}?`, body: 'Its subjects are kept without a term.', confirm: 'Delete', danger: true })) await write.remove('terms', [t.id]) }}><Trash2 size={15} /></button>
            </span>
          </li>
        ))}
      </ul>
      <form className="form-grid" onSubmit={add}>
        {err && <p className="form-error full" role="alert">{err}</p>}
        <Field label="Term name"><input className="input" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="2nd Semester" /></Field>
        <Field label="School year"><input className="input" value={f.school_year} onChange={e => setF({ ...f, school_year: e.target.value })} placeholder="2026–2027" /></Field>
        <Field label="Starts"><input className="input" type="date" value={f.start_date} onChange={e => setF({ ...f, start_date: e.target.value })} /></Field>
        <Field label="Ends"><input className="input" type="date" value={f.end_date} onChange={e => setF({ ...f, end_date: e.target.value })} /></Field>
        <button className="btn btn-primary full" style={{ justifySelf: 'start' }}>Add term</button>
      </form>
    </Dialog>
  )
}

function SubjectForm({ termId, subject, onClose }: { termId: string; subject?: Subject; onClose: () => void }) {
  const write = useWrite()
  const [f, setF] = useState({ code: subject?.code ?? '', name: subject?.name ?? '', professor: subject?.professor ?? '', units: subject?.units?.toString() ?? '',
    color: subject?.color ?? 'blue' as Color, notes: subject?.notes ?? '' })
  const [err, setErr] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setErr('A subject name is required.')
    const units = f.units === '' ? null : Number(f.units)
    if (units !== null && !(units >= 0 && units <= 30)) return setErr('Units must be between 0 and 30.')
    const row = { code: f.code.trim() || null, name: f.name.trim(), professor: f.professor.trim() || null, units, color: f.color, notes: f.notes.trim() || null }
    const id = subject?.id ?? crypto.randomUUID()
    const ok = subject ? await write.update('subjects', subject.id, row) : await write.insert('subjects', [{ ...row, id, term_id: termId }])
    if (!ok) return setErr('Not saved. Your input is still here.')
    onClose()
    if (!subject) navigate(`/academics/subjects/${id}`)
  }
  return (
    <Dialog open onClose={onClose} title={subject ? 'Edit subject' : 'New subject'}
      footer={<><button className="btn" type="button" onClick={onClose}>Cancel</button><button className="btn btn-primary" form="subject-form">Save</button></>}>
      <form id="subject-form" className="form-grid" onSubmit={save} noValidate>
        {err && <p className="form-error full" role="alert">{err}</p>}
        <Field label="Subject code"><input className="input" value={f.code} onChange={e => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Units"><input className="input" type="number" min={0} step={0.5} value={f.units} onChange={e => setF({ ...f, units: e.target.value })} /></Field>
        <Field label="Subject name" className="full"><input className="input" data-focus value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Professor"><input className="input" value={f.professor} onChange={e => setF({ ...f, professor: e.target.value })} /></Field>
        <Field label="Color"><select className="select" value={f.color} onChange={e => setF({ ...f, color: e.target.value as Color })}>{COLORS.map(c => <option key={c} value={c}>{c}</option>)}</select></Field>
        <Field label="Notes" className="full"><textarea className="textarea" value={f.notes} onChange={e => setF({ ...f, notes: e.target.value })} /></Field>
      </form>
    </Dialog>
  )
}

// ---------------------------------------------------------------- subject detail
type Tab = 'requirements' | 'grades' | 'schedule' | 'study'
export function SubjectDetail({ id }: { id: string }) {
  const { data, ready, error, refetch } = useTables('subjects', 'terms', 'tasks', 'academic_requirements', 'grading_categories', 'assessments', 'study_topics', 'events')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  const now = useNow()
  const [tab, setTab] = useState<Tab>('requirements')
  const [editing, setEditing] = useState(false)
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading subject" />
  const s = data.subjects.find(x => x.id === id)
  if (!s) return <Empty title="Subject not found" action={<a href={href('/academics')}>Back to Academics</a>} />
  const d0 = today(tz, now)
  const reqTasks = data.tasks.filter(t => t.subject_id === id && t.kind === 'requirement' && !t.parent_id).sort(compareTasks(now, tz))

  async function del() {
    if (!await ask({ title: `Delete ${s!.name}?`, body: 'Its grading setup, grades and study topics are deleted. Tasks and events are kept without a subject. This cannot be undone.', confirm: 'Delete subject', danger: true })) return
    if (await write.remove('subjects', [id])) { toast({ message: 'Subject deleted' }); navigate('/academics') }
  }

  return (
    <>
      <a className="btn btn-sm btn-ghost" href={href('/academics')} style={{ marginBottom: 8 }}><ArrowLeft size={15} aria-hidden="true" />Academics</a>
      <PageHead title={s.name} sub={[s.code, s.professor, s.units ? `${s.units} units` : null].filter(Boolean).join(' · ')}>
        <button className="btn" onClick={() => setEditing(true)}>Edit</button>
        <button className="btn" onClick={() => openTask(undefined, { kind: 'study', subject_id: id, title: `Study: ${s.name}` })}>Plan study session</button>
        <button className="btn btn-primary" onClick={() => openTask(undefined, { kind: 'requirement', subject_id: id })}><Plus size={16} aria-hidden="true" />Requirement</button>
      </PageHead>
      <div className="tabs" role="tablist" aria-label="Subject sections">
        {([['requirements', 'Requirements'], ['grades', 'Grades'], ['schedule', 'Class schedule'], ['study', 'Study']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'requirements' && <Card><RequirementList tasks={reqTasks} reqs={data.academic_requirements} subjects={data.subjects} tz={tz} d0={d0} /></Card>}
        {tab === 'grades' && <Grades subject={s} />}
        {tab === 'schedule' && <Schedule subject={s} />}
        {tab === 'study' && <Study subject={s} />}
      </div>
      <button className="btn btn-danger" style={{ marginTop: 24 }} onClick={del}><Trash2 size={16} aria-hidden="true" />Delete subject</button>
      {editing && <SubjectForm termId={s.term_id ?? ''} subject={s} onClose={() => setEditing(false)} />}
    </>
  )
}

function Grades({ subject: s }: { subject: Subject }) {
  const { data } = useTables('grading_categories', 'assessments')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  const cats =data.grading_categories.filter(c => c.subject_id === s.id).sort((a, b) => a.sort_order - b.sort_order)
  const items = data.assessments.filter(a => a.subject_id === s.id).sort((a, b) => (a.graded_on ?? '9').localeCompare(b.graded_on ?? '9') || a.created_at.localeCompare(b.created_at))
  const g = computeGrades(cats, items, s.grading_method, s.target_percent)
  const [cat, setCat] = useState({ name: '', weight: '' })
  const [item, setItem] = useState({ title: '', category: '', score: '', max: '' })
  const [err, setErr] = useState('')
  const num = (v: string) => (v.trim() === '' ? null : Number(v))

  async function addCat(e: FormEvent) {
    e.preventDefault()
    const w = Number(cat.weight)
    if (!cat.name.trim() || !(w >= 0 && w <= 100)) return setErr('Category needs a name and a weight from 0 to 100.')
    if (await write.insert('grading_categories', [{ subject_id: s.id, name: cat.name.trim(), weight: w, sort_order: cats.length + 1 }])) { setCat({ name: '', weight: '' }); setErr('') }
  }
  async function addItem(e: FormEvent) {
    e.preventDefault()
    const max = Number(item.max), score = num(item.score)
    if (!item.title.trim() || !(max > 0)) return setErr('Assessment needs a title and a maximum score above 0.')
    if (score !== null && !(score >= 0 && score <= max * 2)) return setErr('Score must be 0 or more (and not wildly above the maximum).')
    if (await write.insert('assessments', [{ subject_id: s.id, title: item.title.trim(), category_id: item.category || null, score, max_score: max, graded_on: score !== null ? today(tz) : null }])) {
      setItem({ title: '', category: item.category, score: '', max: item.max }); setErr('')
    }
  }
  const updScore = (id: string, v: string) => {
    const score = num(v)
    if (score !== null && !(score >= 0)) return toast({ tone: 'error', message: 'Score must be a number, 0 or more.' })
    return write.update('assessments', id, { score })
  }

  const req = g.required
  return (
    <div className="today-grid">
      <div className="stack">
        <Card title="Grading categories" count={`${g.weightTotal}% of 100%`}>
          {!g.weightsValid && cats.length > 0 && <p className="note warn" role="status">Weights add up to {g.weightTotal}%. Estimates are normalised until they total 100%.</p>}
          <div className="table-wrap"><table className="data">
            <thead><tr><th>Category</th><th className="num">Weight %</th><th className="num">Average</th><th className="num">Graded</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {cats.map(c => { const r = g.categories.find(x => x.id === c.id)!; return (
                <tr key={c.id}>
                  <td><Cell value={c.name} label={`Name of ${c.name}`} width={160} onSave={v => v.trim() && write.update('grading_categories', c.id, { name: v.trim() })} /></td>
                  <td className="num"><Cell value={String(c.weight)} type="number" step="0.5" label={`Weight of ${c.name}`} width={80}
                    onSave={v => { const w = Number(v); return w >= 0 && w <= 100 ? write.update('grading_categories', c.id, { weight: w }) : toast({ tone: 'error', message: 'Weight must be 0–100.' }) }} /></td>
                  <td className="num">{r.average === null ? '—' : `${r.average.toFixed(2)}%`}</td>
                  <td className="num">{r.graded}/{r.total}</td>
                  <td><button className="icon-btn sm" aria-label={`Delete category ${c.name}`} onClick={async () => { if (await ask({ title: `Delete ${c.name}?`, body: 'Its assessments stay, without a category.', confirm: 'Delete', danger: true })) await write.remove('grading_categories', [c.id]) }}><Trash2 size={15} /></button></td>
                </tr>) })}
            </tbody>
          </table></div>
          <form className="quick-add" style={{ marginTop: 10 }} onSubmit={addCat}>
            <input className="input" placeholder="Category (e.g. Quizzes)" aria-label="New category name" value={cat.name} onChange={e => setCat({ ...cat, name: e.target.value })} />
            <input className="input" style={{ width: 100, flex: 'none' }} type="number" min={0} max={100} placeholder="Weight %" aria-label="New category weight" value={cat.weight} onChange={e => setCat({ ...cat, weight: e.target.value })} />
            <button className="btn">Add</button>
          </form>
        </Card>

        <Card title="Assessments" count={items.length}>
          {err && <p className="form-error" role="alert">{err}</p>}
          <div className="table-wrap"><table className="data">
            <thead><tr><th>Title</th><th>Category</th><th className="num">Score</th><th className="num">Max</th><th className="num">%</th><th><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {items.map(a => (
                <tr key={a.id}>
                  <td><Cell value={a.title} label={`Title of ${a.title}`} width={150} onSave={v => v.trim() && write.update('assessments', a.id, { title: v.trim() })} /></td>
                  <td><select className="select" aria-label={`Category of ${a.title}`} style={{ minHeight: 30, padding: '4px 26px 4px 8px' }} value={a.category_id ?? ''}
                    onChange={e => write.update('assessments', a.id, { category_id: e.target.value || null })}>
                    <option value="">—</option>{cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></td>
                  <td className="num"><Cell value={a.score === null ? '' : String(a.score)} type="number" step="0.25" label={`Score for ${a.title}`} width={80} onSave={v => updScore(a.id, v)} /></td>
                  <td className="num"><Cell value={String(a.max_score)} type="number" step="0.25" label={`Maximum for ${a.title}`} width={80}
                    onSave={v => Number(v) > 0 ? write.update('assessments', a.id, { max_score: Number(v) }) : toast({ tone: 'error', message: 'Maximum must be above 0.' })} /></td>
                  <td className="num">{a.score === null ? <span className="muted">ungraded</span> : `${((a.score / a.max_score) * 100).toFixed(1)}`}</td>
                  <td><button className="icon-btn sm" aria-label={`Delete ${a.title}`} onClick={() => write.remove('assessments', [a.id])}><Trash2 size={15} /></button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <form className="form-grid" style={{ marginTop: 10, gridTemplateColumns: '2fr 1.4fr 1fr 1fr auto', alignItems: 'end' }} onSubmit={addItem}>
            <Field label="Title"><input className="input" value={item.title} onChange={e => setItem({ ...item, title: e.target.value })} placeholder="Quiz 3" /></Field>
            <Field label="Category"><select className="select" value={item.category} onChange={e => setItem({ ...item, category: e.target.value })}><option value="">—</option>{cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Score"><input className="input" type="number" min={0} step="0.25" value={item.score} onChange={e => setItem({ ...item, score: e.target.value })} placeholder="blank = upcoming" /></Field>
            <Field label="Max"><input className="input" type="number" min={0} step="0.25" value={item.max} onChange={e => setItem({ ...item, max: e.target.value })} /></Field>
            <button className="btn">Add</button>
          </form>
          <p className="small muted" style={{ marginTop: 8 }}>Leave the score empty for assessments that are still to come; they count toward the required-score calculation.</p>
        </Card>
      </div>

      <div className="stack">
        <Card title="Estimate">
          <p className="big-num">{g.current === null ? '—' : `${g.current.toFixed(2)}%`}</p>
          <p className="small muted">Current standing on graded work ({g.gradedWeight.toFixed(0)}% of the course weight graded).</p>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <Field label="Method" className="full">
              <select className="select" value={s.grading_method} onChange={e => write.update('subjects', s.id, { grading_method: e.target.value as Subject['grading_method'] })}>
                <option value="points">Total points per category</option><option value="average">Average of percentages</option>
              </select>
            </Field>
            <Field label="Target final %"><Cell value={s.target_percent?.toString() ?? ''} type="number" label="Target final percent" width={120}
              onSave={v => { const t = num(v); return t === null || (t >= 0 && t <= 100) ? write.update('subjects', s.id, { target_percent: t }) : toast({ tone: 'error', message: 'Target must be 0–100.' }) }} /></Field>
          </div>
          {req && <div className="note" style={{ marginTop: 12 }} role="status">
            {req.kind === 'needed' && <>To reach <strong>{s.target_percent}%</strong> you need an average of <strong>{req.percent.toFixed(1)}%</strong> on all remaining work.</>}
            {req.kind === 'secured' && <>Target of {s.target_percent}% is reached even with zero on the remaining work.</>}
            {req.kind === 'unreachable' && <>{s.target_percent}% is not reachable: the best possible result is <strong>{req.best.toFixed(1)}%</strong>.</>}
            {req.kind === 'final' && <>All work is graded. Final estimate: <strong>{req.final.toFixed(2)}%</strong> — target {req.met ? 'met' : 'not met'}.</>}
          </div>}
          {g.uncategorised > 0 && <p className="small text-orange" style={{ marginTop: 8 }}>{g.uncategorised} assessment(s) have no category and are not counted.</p>}
          <Field label="Official final grade (from the university)" hint="Entered by you; used for the term average.">
            <Cell value={s.official_grade ?? ''} label="Official final grade" width={120} onSave={v => write.update('subjects', s.id, { official_grade: v.trim() || null })} />
          </Field>
          <p className="small muted" style={{ marginTop: 12 }}>These numbers are estimates from your own grading setup, not official university grades. Grading formulas differ per subject; confirm the weights with your syllabus.</p>
        </Card>
      </div>
    </div>
  )
}

function Schedule({ subject: s }: { subject: Subject }) {
  const { data } = useTables('events', 'terms')
  const { timezone: tz } = useSettings()
  const write = useWrite()
  const term = data.terms.find(t => t.id === s.term_id)
  const classes = data.events.filter(e => e.subject_id === s.id && (e.kind === 'class' || e.kind === 'exam'))
  const [f, setF] = useState({ days: [] as number[], start: '08:00', end: '09:30', location: '', from: term?.start_date ?? today(tz), until: term?.end_date ?? '' })
  const [err, setErr] = useState('')
  async function add(e: FormEvent) {
    e.preventDefault()
    if (!f.days.length) return setErr('Pick at least one weekday.')
    if (f.end <= f.start) return setErr('The class must end after it starts.')
    let first = f.from
    while (!f.days.includes(weekday(first))) first = addDays(first, 1)
    const ok = await write.insert('events', [{ kind: 'class', title: `${s.code ?? s.name} class`, subject_id: s.id, location: f.location.trim() || null,
      start_at: zoned(first, f.start, tz), end_at: zoned(first, f.end, tz), recurrence: { freq: 'weekly', interval: 1, byWeekday: [...f.days].sort(), until: f.until || undefined, anchor: first } }])
    if (ok) { setF({ ...f, days: [] }); setErr(''); toast({ message: 'Class meeting added to the calendar' }) }
  }
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  return (
    <div className="today-grid">
      <Card title="Class meetings and exams">
        {classes.length ? <ul className="list">{classes.map(c => (
          <li key={c.id} className="task" style={{ gridTemplateColumns: '1fr auto' }}>
            <button className="task-main" onClick={() => openEvent(c.id)}>
              <span className="task-title">{c.title}</span>
              <span className="task-meta">{c.recurrence ? describeRule(c.recurrence) : c.start_at ? formatDate(localDate(c.start_at, tz)) : c.start_date}
                {c.start_at && ` · ${formatTime(c.start_at, tz)}–${formatTime(c.end_at!, tz)}`}{c.location && ` · ${c.location}`}</span>
            </button>
            <span className={`badge ${c.kind === 'exam' ? 'tone-red' : 'tone-teal'}`}>{c.kind}</span>
          </li>))}</ul> : <Empty title="No class meetings yet" />}
        <button className="btn" style={{ marginTop: 10 }} onClick={() => openEvent(undefined, { kind: 'exam', subject_id: s.id, title: `${s.code ?? s.name} exam`, start_at: zoned(today(tz), '08:00', tz), end_at: zoned(today(tz), '10:00', tz) })}>
          <CalendarPlus size={16} aria-hidden="true" />Add exam to calendar</button>
      </Card>
      <Card title="Add a weekly class meeting">
        <form className="form-grid" onSubmit={add} noValidate>
          {err && <p className="form-error full" role="alert">{err}</p>}
          <fieldset className="field full" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend>Days</legend>
            <div className="segmented" role="group" aria-label="Class days">
              {DAYS.map((d, i) => <button key={d} type="button" aria-pressed={f.days.includes(i)} onClick={() => setF({ ...f, days: f.days.includes(i) ? f.days.filter(x => x !== i) : [...f.days, i] })}>{d}</button>)}
            </div>
          </fieldset>
          <Field label="Starts"><input className="input" type="time" value={f.start} onChange={e => setF({ ...f, start: e.target.value })} /></Field>
          <Field label="Ends"><input className="input" type="time" value={f.end} onChange={e => setF({ ...f, end: e.target.value })} /></Field>
          <Field label="First week from"><input className="input" type="date" value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field>
          <Field label="Until" hint={term?.end_date ? 'Defaults to the term end.' : undefined}><input className="input" type="date" value={f.until} onChange={e => setF({ ...f, until: e.target.value })} /></Field>
          <Field label="Room" className="full"><input className="input" value={f.location} onChange={e => setF({ ...f, location: e.target.value })} /></Field>
          <button className="btn btn-primary" style={{ justifySelf: 'start' }}>Add to calendar</button>
        </form>
      </Card>
    </div>
  )
}

function Study({ subject: s }: { subject: Subject }) {
  const { data } = useTables('study_topics', 'tasks')
  const { timezone: tz, review_ladder } = useSettings()
  const write = useWrite()
  const d0 = today(tz)
  const [title, setTitle] = useState('')
  const topics = data.study_topics.filter(t => t.subject_id === s.id).sort((a, b) => (a.next_review_on ?? '9').localeCompare(b.next_review_on ?? '9'))
  const sessions = data.tasks.filter(t => t.kind === 'study' && t.subject_id === s.id).sort((a, b) => (b.scheduled_start ?? '').localeCompare(a.scheduled_start ?? ''))
  async function add(e: FormEvent) {
    e.preventDefault()
    if (title.trim() && await write.insert('study_topics', [{ subject_id: s.id, title: title.trim() }])) setTitle('')
  }
  const STATUS: Record<string, string> = { not_started: 'Not started', learning: 'Learning', reviewing: 'Reviewing', mastered: 'Mastered' }
  return (
    <div className="today-grid">
      <Card title="Topics" count={topics.length}>
        <form className="quick-add" onSubmit={add}><input className="input" placeholder="Add a topic to learn" aria-label="New topic" value={title} onChange={e => setTitle(e.target.value)} /><button className="btn">Add</button></form>
        {topics.length ? <ul className="list">{topics.map(t => (
          <li key={t.id} className="task" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
            <span style={{ display: 'grid', gap: 2 }}>
              <span className="task-title">{t.title}</span>
              <span className="task-meta"><span className={`badge ${t.status === 'mastered' ? 'tone-green' : t.status === 'reviewing' ? 'tone-blue' : ''}`}>{STATUS[t.status]}</span>
                {t.next_review_on && <span className={isDue(t, d0) ? 'text-orange' : ''}>Review {relativeDay(t.next_review_on, d0)}</span>}
                {t.last_reviewed_on && <span>Last {relativeDay(t.last_reviewed_on, d0)}</span>}</span>
            </span>
            <span className="row">
              {t.status === 'not_started'
                ? <button className="btn btn-sm" onClick={() => write.update('study_topics', t.id, { status: 'learning', next_review_on: addDays(d0, review_ladder[0] ?? 1) })}>Start</button>
                : t.status !== 'mastered' && <>
                  <button className="btn btn-sm" onClick={() => write.update('study_topics', t.id, review(t, 'again', d0, review_ladder))}>Again</button>
                  <button className="btn btn-sm btn-primary" onClick={() => write.update('study_topics', t.id, review(t, 'good', d0, review_ladder))}>Reviewed</button></>}
              <button className="btn btn-sm btn-ghost" onClick={() => openTask(undefined, { kind: 'study', subject_id: s.id, topic_id: t.id, title: `Study: ${t.title}` })}>Plan</button>
              <button className="icon-btn sm" aria-label={`Delete topic ${t.title}`} onClick={() => write.remove('study_topics', [t.id])}><Trash2 size={15} /></button>
            </span>
          </li>))}</ul> : <Empty title="No topics yet">Add topics to get review reminders on a fixed schedule ({review_ladder.join(', ')} days).</Empty>}
      </Card>
      <Card title="Study sessions" count={sessions.length}>
        {sessions.length ? <ul className="list">{sessions.map(t => (
          <li key={t.id} className={`task ${t.status === 'completed' ? 'done' : ''}`} style={{ gridTemplateColumns: '1fr auto' }}>
            <button className="task-main" onClick={() => openTask(t.id)}><span className="task-title">{t.title}</span>
              <span className="task-meta">{t.scheduled_start ? `${formatDate(localDate(t.scheduled_start, tz))} · ${formatTime(t.scheduled_start, tz)}` : 'Not scheduled'}</span></button>
            {t.status === 'completed' ? <span className="badge tone-green">Done</span> : <span className="badge">Planned</span>}
          </li>))}</ul> : <Empty title="No sessions planned" action={<button className="btn" onClick={() => openTask(undefined, { kind: 'study', subject_id: s.id, title: `Study: ${s.name}` })}>Plan a session</button>} />}
      </Card>
    </div>
  )
}
