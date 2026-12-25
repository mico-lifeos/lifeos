// Everything about a subject that is set once and looked at rarely: a panel beside the page, one part at a time. Every value saves on its own.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { navigate, setQuery, useRoute } from '../app/router'
import { useWorld } from '../app/world'
import { useSettings, useWrite } from '../data/store'
import { addDays, clockRange, dayIn, formatDate, isISODate, localDate, localMinutes, today, weekday, yearIf, zoned } from '../domain/dates'
import { describe } from '../domain/recurrence'
import { SUBJECT_COLORS } from '../domain/schedule'
import { DEFAULT_LADDER } from '../domain/study'
import { COLORS, type CalendarEvent, type Color, type ISODate, type StudyTopic, type Subject, type Term, type TopicStatus } from '../domain/types'
import type { SubjectView } from '../domain/view'
import { many, pc } from '../domain/words'
import { Cell, DateField, Dialog, Field, Segmented, TimeField, ask } from '../ui/ui'
import { quoted, useTaskActions } from './actions'
import { openEvent, openTask } from './editors'
import { ScheduleImport } from './ScheduleImport'
import { Syllabus } from './Syllabus'
import { swatch } from './TaskRow'

const PARTS = [['about', 'About'], ['classes', 'Classes'], ['syllabus', 'Syllabus'], ['topics', 'Topics'], ['grading', 'Grading']] as const
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], close = () => setQuery({ add: null, edit: null })
const termName = (t: Term) => `${t.name}${t.school_year ? `, ${t.school_year}` : ''}`

export function StudyPanel({ s, term }: { s: SubjectView | null; term?: Term }) {
  const { query } = useRoute(), [reading, setReading] = useState(false), add = query.get('add'), part = PARTS.find(p => p[0] === query.get('edit'))?.[0]
  if (add === 'subject') return <NewSubject term={term} />
  if (add === 'terms' || (add === 'schedule' && !term)) return <Terms first={add === 'schedule'} />
  if (add === 'schedule') return <ScheduleImport term={term!} onClose={close} />
  if (!s || !part) return null
  return <Dialog open wide onClose={close} title={s.name} dirty={reading}>
    {!reading && <nav className="subjects parts" aria-label="Parts of this subject">{PARTS.map(([key, name]) => <button type="button" key={key} aria-current={key === part ? 'true' : undefined} data-focus={key === part || undefined} onClick={() => setQuery({ edit: key })}>{name}{key === 'classes' && <span className="far"> and dates</span>}</button>)}</nav>}
    {part === 'about' ? <About s={s.raw} /> : part === 'classes' ? <ClassesPart s={s} term={term} /> : part === 'syllabus' ? <div className="facet"><Syllabus s={s} term={term} onRead={setReading} /></div> : part === 'topics' ? <TopicsPart s={s} /> : <Grading s={s} />}
  </Dialog>
}

/** A longer text that saves when it is left. */
function Words({ label, hint, value, onSave, rows = 4 }: { label: string; hint?: string; value: string; onSave: (v: string) => unknown; rows?: number }) {
  const [v, setV] = useState(value), latest = useRef({ v, value, onSave })
  latest.current = { v, value, onSave }
  useEffect(() => setV(value), [value])
  const save = () => { const { v, value, onSave } = latest.current; if (v.trim() !== value) onSave(v.trim()) }
  useEffect(() => () => save(), []) // the panel may close while the text still has the focus
  return <Field label={label} hint={hint} className="full"><textarea className="textarea" rows={rows} maxLength={5000} value={v} onChange={e => setV(e.target.value)} onBlur={save} /></Field>
}

const tone = (c: Color) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>

function About({ s }: { s: Subject }) {
  const { v } = useWorld(), write = useWrite(), actions = useTaskActions(), save = (p: Partial<Subject>) => void write.update('subjects', s.id, p)
  const terms = v.db.terms, row = v.subjects.filter(x => x.term_id === s.term_id), at = row.findIndex(x => x.id === s.id)
  /** Every subject of the row gets its number, so the order is the same on each device. */
  const step = (by: number) => { const list = row.filter(x => x.id !== s.id); list.splice(at + by, 0, s); list.forEach((x, i) => { if (x.sort_order !== i + 1) void write.update('subjects', x.id, { sort_order: i + 1 }) }) }
  const text = (key: 'code' | 'professor', label: string, max: number) => <label className="field"><span>{label}</span><Cell label={label} value={s[key] ?? ''} maxLength={max} onSave={t => save({ [key]: t || null })} /></label>
  return <div className="facet">
    <div className="form-grid">
      <label className="field full"><span>Subject</span><Cell label="Subject" value={s.name} maxLength={120} onSave={t => (t ? save({ name: t }) : 'A subject needs a name.')} /></label>
      {text('code', 'Course code', 30)}
      <label className="field"><span>Units</span><Cell label="Units" inputMode="decimal" value={s.units == null ? '' : String(s.units)} onSave={t => { const n = t ? Number(t) : null; return n !== null && !(n >= 0 && n <= 30) ? 'Write a number of units, like 3.' : save({ units: n }) }} /></label>
      {text('professor', 'Instructor', 120)}
      <Field label="Semester"><select className="select" value={s.term_id ?? ''} onChange={e => save({ term_id: e.target.value || null })}><option value="">None</option>{terms.map(t => <option key={t.id} value={t.id}>{termName(t)}</option>)}</select></Field>
      <Field label="Color in lists"><div className="with-swatch">{swatch(s.color)}<select className="select" value={s.color} onChange={e => save({ color: e.target.value as Color })}>{COLORS.map(tone)}</select></div></Field>
      {row.length > 1 && at >= 0 && <div className="field"><span>Place among the tabs</span><div className="stepper wide"><button type="button" aria-label="Move one place earlier" disabled={at === 0} onClick={() => step(-1)}><ArrowLeft size={18} aria-hidden="true" /></button><span className="num" aria-live="polite">{at + 1} of {row.length}</span><button type="button" aria-label="Move one place later" disabled={at === row.length - 1} onClick={() => step(1)}><ArrowRight size={18} aria-hidden="true" /></button></div></div>}
      <Words label="Notes about this subject" value={s.notes ?? ''} onSave={t => save({ notes: t || null })} />
    </div>
    <div className="ends"><p className="hint">{s.archived ? 'It is archived: it stands under All subjects and nowhere else.' : 'Archiving keeps its marks, topics and classes, and takes it out of the tabs and menus.'}</p>
      <div className="do"><button type="button" className="btn" onClick={() => { void actions.shelve(s, !s.archived); close() }}>{s.archived ? 'Bring it back' : 'Archive'}</button>
        <button type="button" className="btn btn-danger" onClick={async () => {
          if (await ask({ title: `Delete ${s.name}?`, body: 'Its syllabus, grading, marks and topics are deleted with it. Tasks and events stay, without a subject. This cannot be undone.', confirm: 'Delete subject', danger: true }) && await write.remove('subjects', [s.id])) navigate('/study')
        }}>Delete</button></div></div>
  </div>
}

/** “Mon and Wed” for a weekly class, the date for a single one, and its hours. */
export function classTime(e: CalendarEvent, tz: string, D0: ISODate) {
  const names = ['Sun', ...DAYS.slice(0, 6)], days = e.recurrence?.freq === 'weekly' && e.recurrence.interval === 1 ? e.recurrence.byWeekday?.map(d => names[d]) : undefined, on = e.start_at ? localDate(e.start_at, tz) : e.start_date
  return { days: days?.length ? days.join(days.length === 2 ? ' and ' : ', ') : e.recurrence ? describe(e.recurrence) : on ? formatDate(on, { weekday: 'short', month: 'short', day: 'numeric', ...yearIf(on, D0) }) : 'No date',
    time: !e.all_day && e.start_at && e.end_at ? clockRange(localMinutes(e.start_at, tz), localMinutes(e.end_at, tz)) : 'All day' }
}

function ClassesPart({ s, term }: { s: SubjectView; term?: Term }) {
  const { v } = useWorld(), actions = useTaskActions(), short = s.code ?? s.name
  const own = v.db.events.filter(e => e.subject_id === s.id), classes = own.filter(e => e.kind === 'class'), exams = own.filter(e => e.kind === 'exam').sort((a, b) => (a.start_at ?? a.start_date ?? '').localeCompare(b.start_at ?? b.start_date ?? ''))
  const due = s.work.filter(t => t.raw.kind === 'requirement' && t.raw.due_date)
  const list = (some: CalendarEvent[], what: string) => <ul className="lines">{some.map(e => { const c = classTime(e, v.tz, v.D0); return <li key={e.id}><b>{what === 'class' ? `${c.days}, ${c.time}` : e.title}</b><span className="acts"><button type="button" className="text" onClick={() => openEvent(e.id)}>Change<span className="vh"> {e.title}</span></button><button type="button" className="text" onClick={() => void actions.drop('events', [e], `Removed ${quoted(e.title)}`)}>Remove<span className="vh"> {e.title}</span></button></span>
    <p>{[what === 'class' ? null : `${c.days}, ${c.time}`, e.location, e.recurrence?.until && `until ${formatDate(e.recurrence.until, { month: 'long', day: 'numeric', year: 'numeric' })}`].filter(Boolean).join(', ') || 'No room given'}</p></li> })}</ul>
  return <div className="facet">
    <section><h3>Weekly classes</h3>{classes.length ? list(classes, 'class') : <p className="hint">None yet. A weekly class fills the calendar until the last day of classes.</p>}<WeeklyClass s={s} term={term} /></section>
    <section><h3>Exams</h3>{exams.length ? list(exams, 'exam') : <p className="hint">None yet. Exams stand in the calendar and in Coming up.</p>}
      <button type="button" className="btn" onClick={() => openEvent(undefined, { kind: 'exam', subject_id: s.id, title: `${short} exam`, start_at: zoned(v.D0, '08:00', v.tz), end_at: zoned(v.D0, '10:00', v.tz) })}>Add an exam</button></section>
    <section><h3>Deadlines</h3>{due.length > 0 ? <ul className="lines">{due.map(t => <li key={t.id}><button type="button" className="line-main" onClick={() => { close(); openTask(t.id) }}><b>{t.title}</b></button><span>{dayIn(t.raw.due_date!, v.D0)}</span></li>)}</ul> : <p className="hint">Nothing with a deadline is open.</p>}
      <button type="button" className="btn" onClick={() => openTask(undefined, { kind: 'requirement', subject_id: s.id })}>Add a deadline</button></section>
  </div>
}

function WeeklyClass({ s, term }: { s: SubjectView; term?: Term }) {
  const { timezone: tz } = useSettings(), write = useWrite(), first = { days: [] as number[], start: '', end: '', from: term?.start_date ?? today(tz), until: term?.end_date ?? '', room: '' }
  const [open, setOpen] = useState(false), [f, setF] = useState(first), [error, setError] = useState(''), up = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setError('') }
  async function add(e: FormEvent) {
    e.preventDefault()
    if (!f.days.length) return setError('Choose at least one weekday.')
    if (!/^\d\d:\d\d$/.test(f.start) || !/^\d\d:\d\d$/.test(f.end)) return setError('Give the class a start and an end, like 9:00 AM and 10:30 AM.')
    if (f.end <= f.start) return setError('The class must end after it starts.')
    if (!isISODate(f.from)) return setError('Set the first day of classes.')
    if (f.until && f.until < f.from) return setError('The last day is before the first day.')
    const day = Array.from({ length: 7 }, (_, n) => addDays(f.from, n)).find(d => f.days.includes(weekday(d)))!
    if (await write.insert('events', [{ kind: 'class', title: `${s.code ?? s.name} class`, subject_id: s.id, location: f.room.trim() || null, start_at: zoned(day, f.start, tz), end_at: zoned(day, f.end, tz),
      recurrence: { freq: 'weekly', interval: 1, byWeekday: [...f.days].sort(), until: f.until || undefined, anchor: day } as CalendarEvent['recurrence'] }])) { setF(first); setOpen(false) } else setError('Not saved. What you typed is still here.')
  }
  if (!open) return <button type="button" className="btn" onClick={() => setOpen(true)}>Add a weekly class</button>
  return <form className="form-grid boxed" onSubmit={add} noValidate>{error && <p className="form-error full" role="alert">{error}</p>}
    <div className="full pills" role="group" aria-label="Days">{DAYS.map((name, i) => { const d = (i + 1) % 7, on = f.days.includes(d); return <button type="button" key={name} className="tick" aria-pressed={on} onClick={() => up({ days: on ? f.days.filter(x => x !== d) : [...f.days, d] })}>{name}</button> })}</div>
    <Field label="Starts"><TimeField className="input" value={f.start} onChange={start => up({ start })} /></Field><Field label="Ends"><TimeField className="input" value={f.end} onChange={end => up({ end })} /></Field>
    <Field label="First day of classes"><input className="input" type="date" value={f.from} onChange={e => up({ from: e.target.value as ISODate })} /></Field><Field label="Last day of classes" hint={f.until ? undefined : 'Empty repeats it without an end'}><input className="input" type="date" min={f.from} value={f.until} onChange={e => up({ until: e.target.value as ISODate })} /></Field>
    <Field label="Room" className="full"><input className="input" maxLength={200} value={f.room} onChange={e => up({ room: e.target.value })} /></Field>
    <div className="do full"><button className="btn btn-primary">Add class</button><button type="button" className="btn" onClick={() => setOpen(false)}>Cancel</button></div>
  </form>
}

const STATE: [TopicStatus, string][] = [['not_started', 'Not started'], ['learning', 'Learning'], ['reviewing', 'Reviewing'], ['mastered', 'Mastered']]
function TopicsPart({ s }: { s: SubjectView }) {
  const write = useWrite(), actions = useTaskActions(), { review_ladder } = useSettings(), { v } = useWorld(), [text, setText] = useState(''), last = s.topics.at(-1)?.raw.sort_order ?? 0
  const ladder = review_ladder?.length ? review_ladder : DEFAULT_LADDER
  async function add(e: FormEvent) {
    e.preventDefault()
    const have = new Set(s.topics.map(t => t.title.toLowerCase())), names = [...new Set(text.split('\n').map(x => x.trim().slice(0, 200)).filter(x => x && !have.has(x.toLowerCase())))]
    if (!names.length || await write.insert('study_topics', names.map((title, i) => ({ subject_id: s.id, title, sort_order: last + i + 1 })))) setText('')
  }
  const state = (t: StudyTopic, status: TopicStatus) => void write.update('study_topics', t.id, { status, ...(status === 'learning' && !t.next_review_on ? { next_review_on: addDays(v.D0, ladder[0] ?? 1) } : {}), ...(status === 'not_started' ? { next_review_on: null, step: 0 } : {}) })
  return <div className="facet">
    <Words label="Learning objectives" hint="One on each line. What the course wants you to be able to do." value={s.raw.objectives ?? ''} rows={5} onSave={t => void write.update('subjects', s.id, { objectives: t || null })} />
    <section><h3>{s.topics.length ? many(s.topics.length, 'topic') : 'No topics yet'}</h3><p className="hint">Once started, a topic comes back after {ladder.join(', ')} days.</p>
      <ul className="edits">{s.topics.map(t => <li key={t.id}><Cell label={`Topic ${t.title}`} value={t.title} maxLength={200} onSave={x => (x ? void write.update('study_topics', t.id, { title: x }) : 'A topic needs a name.')} />
        <select className="select" aria-label={`State of ${t.title}`} value={t.raw.status} onChange={e => state(t.raw, e.target.value as TopicStatus)}>{STATE.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <button type="button" className="text" onClick={() => void actions.drop('study_topics', [t.raw], `Removed ${quoted(t.title)}`)}>Remove<span className="vh"> {t.title}</span></button></li>)}</ul>
      <form onSubmit={add} className="add-topics"><Field label="Add topics" hint="One on each line"><textarea className="textarea" rows={Math.min(8, Math.max(2, text.split('\n').length))} value={text} onChange={e => setText(e.target.value)} /></Field><button className="btn" disabled={!text.trim()}>Add</button></form></section>
  </div>
}

function Grading({ s }: { s: SubjectView }) {
  const write = useWrite(), save = (p: Partial<Subject>) => void write.update('subjects', s.id, p), sum = s.grade.weightTotal, [name, setName] = useState(''), [weight, setWeight] = useState('')
  const percent = (t: string) => { const n = Number(t.replace(',', '.').replace('%', '')); return t && n >= 0 && n <= 100 ? n : null }, box = useRef<HTMLInputElement>(null)
  async function add(e: FormEvent) {
    e.preventDefault()
    const n = percent(weight); if (!name.trim() || n === null) return
    if (await write.insert('grading_categories', [{ subject_id: s.id, name: name.trim().slice(0, 60), weight: n, sort_order: s.cats.length + 1 }])) { setName(''); setWeight(''); box.current?.focus() }
  }
  return <div className="facet">
    <section><h3>What counts, and how much</h3>
      <ul className="edits weights">{s.cats.map(c => <li key={c.id}><Cell label={`Name of ${c.name}`} value={c.name} maxLength={60} onSave={t => (t ? void write.update('grading_categories', c.id, { name: t }) : 'Give it a name.')} />
        <span className="of"><Cell label={`Weight of ${c.name} in percent`} inputMode="decimal" value={String(Number(c.weight))} onSave={t => { const n = percent(t); return n === null ? 'From 0 to 100.' : void write.update('grading_categories', c.id, { weight: n }) }} />%</span>
        <button type="button" className="text" onClick={async () => { const row = s.cats.find(x => x.id === c.id); if (row && (!row.marks.length || await ask({ title: `Remove ${c.name}?`, body: `Its ${many(row.marks.length, 'mark')} ${row.marks.length === 1 ? 'stays' : 'stay'}, without a category.`, confirm: 'Remove', danger: true }))) await write.remove('grading_categories', [c.id]) }}>Remove<span className="vh"> {c.name}</span></button></li>)}
        <li><form onSubmit={add}><input ref={box} className="input" aria-label="New category" placeholder={s.cats.length ? 'Another category' : 'like Quizzes'} maxLength={60} value={name} onChange={e => setName(e.target.value)} /><span className="of"><input className="input" aria-label="Weight of the new category in percent" inputMode="decimal" value={weight} onChange={e => setWeight(e.target.value)} />%</span><button className="btn" disabled={!name.trim() || percent(weight) === null}>Add</button></form></li></ul>
      {s.cats.length > 0 && <p className={s.grade.weightsValid ? 'hint' : 'note warn'}>{s.grade.weightsValid ? 'These add up to 100%.' : `These add up to ${pc(sum)}%. Until they reach 100%, every number is scaled to 100.`}</p>}</section>
    <section><h3>How marks of one kind are put together</h3><Segmented label="How marks are put together" value={s.raw.grading_method} options={[['points', 'All points together'], ['average', 'Average of percentages']]} onChange={v => save({ grading_method: v })} />
      <p className="hint">{s.raw.grading_method === 'points' ? 'A test with 100 points counts ten times as much as one with 10.' : 'Every test counts the same, whatever its points.'}</p></section>
    <div className="form-grid">
      <label className="field"><span>Target grade in percent</span><Cell label="Target grade in percent" inputMode="decimal" value={s.target === null ? '' : String(s.target)} placeholder="like 85" onSave={t => { const n = percent(t); return t && (n === null || n < 1) ? 'Write a number from 1 to 100.' : save({ target_percent: n }) }} /></label>
      <label className="field"><span>Official final grade</span><Cell label="Official final grade" value={s.raw.official_grade ?? ''} maxLength={10} placeholder="like 1.75" onSave={t => save({ official_grade: t || null })} /></label></div>
    <p className="hint">The grades in LifeOS are estimates from these weights and your marks. Check the weights against the syllabus. The official grade is what you enter, and only the average of the semester uses it.</p>
  </div>
}

function NewSubject({ term }: { term?: Term }) {
  const { v } = useWorld(), write = useWrite(), [f, setF] = useState({ name: '', code: '', units: '', professor: '', term: term?.id ?? '' }), [error, setError] = useState(''), [busy, setBusy] = useState(false), [reading, setReading] = useState(false)
  const up = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setError('') }
  async function add(e: FormEvent) {
    e.preventDefault()
    const units = f.units.trim() ? Number(f.units) : null
    if (!f.name.trim()) return setError('Give the subject a name.')
    if (units !== null && !(units >= 0 && units <= 30)) return setError('Write a number of units, like 3.')
    setBusy(true); const id = crypto.randomUUID()
    const ok = await write.insert('subjects', [{ id, name: f.name.trim(), code: f.code.trim() || null, units, professor: f.professor.trim() || null, term_id: f.term || null, color: SUBJECT_COLORS[v.db.subjects.length % SUBJECT_COLORS.length] }])
    setBusy(false); if (ok) navigate(`/study/${id}?edit=classes`); else setError('Not saved. What you typed is still here.')
  }
  return <Dialog open wide onClose={close} title="Add a subject" dirty={reading || !!f.name}>
    <div className="facet"><Syllabus s={null} term={term} onRead={setReading} />
      {!reading && <section><h3>Or fill it in yourself</h3><form className="form-grid" onSubmit={add} noValidate>{error && <p className="form-error full" role="alert">{error}</p>}
        <Field label="Subject" className="full"><input className="input" data-focus value={f.name} maxLength={120} onChange={e => up({ name: e.target.value })} /></Field>
        <Field label="Course code"><input className="input" value={f.code} maxLength={30} onChange={e => up({ code: e.target.value })} /></Field><Field label="Units"><input className="input" inputMode="decimal" value={f.units} onChange={e => up({ units: e.target.value })} /></Field>
        <Field label="Instructor"><input className="input" value={f.professor} maxLength={120} onChange={e => up({ professor: e.target.value })} /></Field>
        <Field label="Semester"><select className="select" value={f.term} onChange={e => up({ term: e.target.value })}><option value="">None</option>{v.db.terms.map(t => <option key={t.id} value={t.id}>{termName(t)}</option>)}</select></Field>
        <div className="do full"><button className="btn btn-primary" disabled={busy}>{busy ? 'Adding…' : 'Add subject'}</button><button type="button" className="btn btn-ghost" onClick={() => setQuery({ add: 'schedule' })}>Paste a class schedule instead</button></div></form></section>}</div>
  </Dialog>
}

function Terms({ first }: { first: boolean }) {
  const { v } = useWorld(), write = useWrite(), blank = { name: '', year: '', from: '', to: '' }, [f, setF] = useState(blank), [error, setError] = useState(''), up = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setError('') }
  const list = [...v.db.terms].sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''))
  /** One semester is current: the others are told first. */
  const current = async (id: string) => { for (const t of v.db.terms) if (t.is_current && t.id !== id) await write.update('terms', t.id, { is_current: false }); await write.update('terms', id, { is_current: true }) }
  const day = (t: Term, key: 'start_date' | 'end_date', d: string) => { const a = key === 'start_date' ? d : t.start_date, b = key === 'end_date' ? d : t.end_date; if (a && b && b < a) return setError(`${t.name} would end before it starts, so its dates were left as they are.`); setError(''); void write.update('terms', t.id, { [key]: d || null }) }
  async function add(e: FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return setError('Name the semester, like 2nd Semester.')
    if (f.from && f.to && f.to < f.from) return setError('The semester must end after it starts.')
    if (await write.insert('terms', [{ name: f.name.trim(), school_year: f.year.trim() || null, start_date: (f.from || null) as ISODate | null, end_date: (f.to || null) as ISODate | null, is_current: !list.some(t => t.is_current) }])) { setF(blank); if (first) setQuery({ add: 'schedule' }) } else setError('Not saved. What you typed is still here.')
  }
  return <Dialog open wide onClose={close} title="Semesters" dirty={!!f.name}><div className="facet">
    {first && !list.length && <p className="lead">Give the semester its dates first. Then paste your class schedule, and every subject and class is added at once.</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {list.length > 0 && <ul className="edits terms">{list.map(t => <li key={t.id}><Cell label="Name of the semester" value={t.name} maxLength={80} onSave={x => (x ? void write.update('terms', t.id, { name: x }) : 'Give it a name.')} /><Cell label={`School year of ${t.name}`} value={t.school_year ?? ''} maxLength={20} placeholder="School year" onSave={x => void write.update('terms', t.id, { school_year: x || null })} />
      <span className="span"><DateField label={`First day of ${t.name}`} value={t.start_date ?? ''} onSave={d => day(t, 'start_date', d)} /> to <DateField label={`Last day of ${t.name}`} value={t.end_date ?? ''} onSave={d => day(t, 'end_date', d)} /></span>
      <span className="acts">{t.is_current ? <span className="hint">Current semester</span> : <button type="button" className="text" onClick={() => void current(t.id)}>Make current<span className="vh">: {t.name}</span></button>}
        <button type="button" className="text" onClick={async () => { if (await ask({ title: `Delete ${t.name}?`, body: 'Its subjects stay, without a semester.', confirm: 'Delete', danger: true })) await write.remove('terms', [t.id]) }}>Delete<span className="vh"> {t.name}</span></button></span></li>)}</ul>}
    <section><h3>Add a semester</h3><form className="form-grid" onSubmit={add} noValidate>
      <Field label="Name"><input className="input" data-focus={!list.length || undefined} placeholder="like 2nd Semester" maxLength={80} value={f.name} onChange={e => up({ name: e.target.value })} /></Field><Field label="School year"><input className="input" placeholder="like 2026 to 2027" maxLength={20} value={f.year} onChange={e => up({ year: e.target.value })} /></Field>
      <Field label="First day"><input className="input" type="date" value={f.from} onChange={e => up({ from: e.target.value })} /></Field><Field label="Last day"><input className="input" type="date" value={f.to} min={f.from} onChange={e => up({ to: e.target.value })} /></Field>
      <div className="do full"><button className="btn btn-primary">Add semester</button></div></form></section>
  </div></Dialog>
}
