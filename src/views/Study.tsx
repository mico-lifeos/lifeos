// Study: one subject at a time. Where its grade stands and what the target asks for, then the marks, the work, the topics and the classes.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { href, navigate, setQuery, useRoute } from '../app/router'
import { useWorld } from '../app/world'
import { useSettings, useWrite } from '../data/store'
import { addDays, clock, localDate, relativeDay } from '../domain/dates'
import { aim, shares, weightedAverage } from '../domain/grades'
import { STATUS, dated, drift, isDone, type Shown } from '../domain/sources'
import { DEFAULT_LADDER } from '../domain/study'
import { dueDay, isOpen } from '../domain/tasks'
import type { Subject, Task, Term } from '../domain/types'
import { type SubjectView, type TaskView, type View } from '../domain/view'
import { many, pc, words } from '../domain/words'
import { useTaskActions } from '../features/actions'
import { openEvent, openExternal, openItem, openTask } from '../features/editors'
import { GradeGauge } from '../features/GradeGauge'
import { Marks } from '../features/Marks'
import { NotesFor } from '../features/NotesFor'
import { useOutside, whenOf } from '../features/Outside'
import { Pipeline } from '../features/Pipeline'
import { StudyPanel, classTime } from '../features/SubjectPanel'
import { Row } from '../features/TaskRow'
import { Loading } from '../ui/ui'

const hundred = (s: SubjectView) => shares(s.cats, s.marks, s.raw.grading_method)

const useLadder = () => { const { review_ladder } = useSettings(); return review_ladder?.length ? review_ladder : DEFAULT_LADDER }

/** What the numbers say, in one sentence. */
function verdict(s: SubjectView, target: number | null): ReactNode {
  if (!s.cats.length) return 'No grades to track here yet.'
  const c = hundred(s), best = c.got + c.open
  // Everything rests on the marks entered: a part whose marks all have points is taken as finished (Marks says so).
  if (c.open < .005) return <>With the marks entered, this course ends at <b className="num">{pc(c.got)}%</b>{target === null ? '.' : c.got + 1e-9 >= target ? <>, and the target of <b className="num">{target}%</b> is reached.</> : <>, short of the <b className="num">{target}%</b> you aimed for.</>}</>
  if (target === null) return <>You have <b className="num">{pc(c.got)}</b> of the hundred points, and <b className="num">{pc(c.open)}</b> are still open.</>
  const a = aim(c, target)
  return a.need < .005 ? <><b className="num">{target}%</b> is safe with the marks entered.</> : a.beyond > 1e-9 ? <><b className="num">{target}%</b> is out of reach with the marks entered. The best you can still get is <b className="num">{pc(best)}%</b>.</>
    : <>You need <b className="num">{pc(a.percent!)}%</b> on what is left to finish with <b className="num">{target}%</b>.</>
}

export default function Study({ id }: { id?: string }) {
  const { v, ready } = useWorld(), { query } = useRoute(), actions = useTaskActions()
  // The slider answers at once; the record is written when the hand has rested, or when the page is left.
  const [draft, setDraft] = useState<{ id: string; n: number } | null>(null), late = useRef<{ timer: number; save: () => void } | null>(null)
  useEffect(() => () => { if (late.current) { clearTimeout(late.current.timer); late.current.save() } }, [])
  if (!ready) return <div className="page"><Loading label="Loading study" /></div>

  const terms = [...v.db.terms].sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? '')), own = id && id !== 'all' ? v.subject(id) : null
  const term = terms.find(t => t.id === (query.get('term') ?? own?.raw.term_id)) ?? terms.find(t => t.is_current) ?? terms[0]
  const list = v.subjects.filter(s => !term || !s.term_id || s.term_id === term.id), all = id === 'all'
  const s = own ?? (id || !list.length ? null : v.subject(list[0].id)), target = s ? (draft?.id === s.id ? draft.n : s.target) : null
  const move = (n: number) => {
    if (!s) return
    if (late.current) clearTimeout(late.current.timer)
    const save = () => { late.current = null; void actions.target(s.raw, n).then(() => setDraft(d => (d?.id === s.id && d.n === n ? null : d))) }
    setDraft({ id: s.id, n }); late.current = { timer: window.setTimeout(save, 600), save }
  }

  return (
    <div className="page wide study">
      <div className="courses">
        {(list.length > 0 || terms.length > 1) && <nav className="subjects" aria-label="Subjects" ref={el => { const on = el?.querySelector<HTMLElement>('[aria-current]'); if (on) el!.scrollLeft = on.offsetLeft - 60 }}>
          {list.map(x => <a key={x.id} href={href(`/study/${x.id}`)} aria-current={x.id === s?.id ? 'page' : undefined}>{x.name}</a>)}
          {list.length > 1 && <a href={href('/study/all')} aria-current={all ? 'page' : undefined}>All subjects</a>}</nav>}
        {list.length > 0 && <button type="button" className="text add" aria-label="Add subject" onClick={() => setQuery({ add: 'subject' })}><Plus size={17} aria-hidden="true" /><span>Add<span> subject</span></span></button>}
        {terms.length > 1 && <select className="select narrow" aria-label="Semester" value={term?.id ?? ''} onChange={e => navigate(`/study?term=${e.target.value}`)}>{terms.map(t => <option key={t.id} value={t.id}>{t.name}{t.school_year ? `, ${t.school_year}` : ''}</option>)}</select>}
      </div>
      {s ? <>
        {s.raw.archived && <p className="note">This subject is archived. <button type="button" className="text" onClick={() => void actions.shelve(s.raw, false)}>Bring it back</button></p>}
        <h1 className="mid" tabIndex={-1}>{verdict(s, target)}</h1>
        {s.cats.length > 0 ? <GradeGauge course={hundred(s)} target={target} onTarget={move} /> : <><p className="lead">Add what counts towards the grade, or let LifeOS read it from the syllabus.</p><div className="do"><button type="button" className="slab" onClick={() => setQuery({ edit: 'syllabus' })}>Read the syllabus</button><button type="button" className="slab soft" onClick={() => setQuery({ edit: 'grading' })}>Set it up by hand</button></div></>}
        {s.cats.length > 0 && s.target === null && <button type="button" className="slab soft aim" onClick={() => setQuery({ edit: 'grading' })}>Set a target grade</button>}
        <div className="cols">
          {s.cats.length > 0 && <Marks s={s} />}
          <Coming s={s} v={v} />
          <Classroom s={s} v={v} />
          <Topics s={s} v={v} />
          <Classes s={s} v={v} term={terms.find(t => t.id === s.raw.term_id)} />
          <Sessions s={s} v={v} />
          <NotesFor subject_id={s.id} />
        </div>
      </> : all && list.length ? <Overview list={list} v={v} /> : id && !all ? <><h1 className="mid" tabIndex={-1}>This subject is not here any more.</h1><div className="do"><a className="slab" href={href('/study')}>See your subjects</a></div></> : <Nothing v={v} term={term} />}
      <StudyPanel s={s} term={term} />
    </div>
  )
}

function Nothing({ v, term }: { v: View; term?: Term }) {
  return <><h1 className="mid" tabIndex={-1}>{term && v.subjects.length ? `No subjects in ${term.name} yet.` : 'No subjects yet.'}</h1>
    <p className="lead">Start with a syllabus, or paste your class schedule and LifeOS makes the subjects and the weekly classes for you.{!term && ' Give the semester its dates first, so classes know when to stop.'}</p>
    <div className="do">{term ? <><button type="button" className="slab" onClick={() => setQuery({ add: 'subject' })}>Add a subject</button><button type="button" className="slab soft" onClick={() => setQuery({ add: 'schedule' })}>Paste a class schedule</button></>
      : <><button type="button" className="slab" onClick={() => setQuery({ add: 'terms' })}>Add the semester</button><button type="button" className="slab soft" onClick={() => setQuery({ add: 'subject' })}>Add a subject</button></>}</div></>
}

const Head = ({ id, children, name, run }: { id: string; children: string; name?: string; run?: () => void }) => <div className="also-top"><h2 id={id}>{children}</h2>{name && <button type="button" className="text" onClick={run}>{name}</button>}</div>

/** Exams at their moment, then the open work with its deadline. */
function Coming({ s, v }: { s: SubjectView; v: View }) {
  const exams = v.items(v.D0, addDays(v.D0, 150)).filter(i => i.kind === 'exam' && i.subjectId === s.id && i.source === 'event'), some = s.work.slice(0, 6)
  return <section aria-labelledby="st-w"><Head id="st-w" name="New requirement" run={() => openTask(undefined, { kind: 'requirement', subject_id: s.id })}>Coming up</Head>
    {exams.length > 0 && <ul className="lines">{exams.slice(0, 4).map(i => <li key={i.key}><button type="button" className="line-main" onClick={() => openItem(i)}><b>{i.title}</b></button><span>{relativeDay(i.date, v.D0)}{i.startMin !== undefined && !i.allDay && `, ${clock(i.startMin)}`}</span></li>)}</ul>}
    {some.length > 0 ? <ul className="tlist">{some.map(t => <Row key={t.id} t={t} soon={false} own />)}</ul> : !exams.length && <p className="hint">Nothing open. Good time to look at a topic again.</p>}
    <p className="do">{s.work.length > some.length && <a className="text" href={href(`/tasks?view=subject&id=${s.id}`)}>All {s.work.length} in Tasks</a>}<button type="button" className="text" onClick={() => openTask(undefined, { kind: 'study', subject_id: s.id, title: `Study: ${s.name}` })}>Plan a study session</button></p>
  </section>
}

/** What the class shows in Classroom. Work that is a task as well only says so here; it stands under “Coming up”. */
function Classroom({ s, v }: { s: SubjectView; v: View }) {
  const { works, stand } = useOutside(), mine = works.filter(w => w.subject === s.id), when = (w: Shown) => w.due_at ?? w.due_date ?? '9', open = mine.filter(w => !isDone(w.status)).sort((a, b) => when(a).localeCompare(when(b))), done = mine.filter(w => isDone(w.status))
  if (!mine.length) return null
  /** Its task here, when that names another day. */
  const odd = (w: Shown) => { const t = stand.get(w.id); return t && isOpen(t) && !isDone(w.status) && drift(w, t, v.tz) ? t : null }, said = (t: Task) => { const d = dueDay(t, v.tz); return d ? `Your task says ${dated(d, t.due_at, v.tz)}.` : 'Your task has no deadline.' }
  const lines = (list: Shown[]) => <ul className="lines">{list.map(w => { const t = odd(w); return <li key={w.id}><button type="button" className="line-main" onClick={() => openExternal({ key: `w:${w.id}`, sourceId: w.external_id, kind: 'deadline', title: w.title, source: 'external' })}><b>{w.title}</b></button><span>{STATUS[w.status]}</span><p>{[whenOf(w, v.tz), stand.has(w.id) && !t && 'in your tasks'].filter(Boolean).join(', ')}{t && <>. {said(t)} <button type="button" className="linkish" onClick={() => openTask(t.id)}>Compare</button></>}</p></li> })}</ul>
  return <section aria-labelledby="st-g"><Head id="st-g">In Google Classroom</Head>{open.length > 0 ? lines(open) : <p className="hint">Nothing is left to hand in.</p>}{done.length > 0 && <details><summary>{words(done.length)} handed in</summary>{lines(done)}</details>}</section>
}

/** Topics that are due come first, with the two answers that move them on. */
function Topics({ s, v }: { s: SubjectView; v: View }) {
  const ladder = useLadder()
  const list = [...s.topics].sort((a, b) => Number(b.due) - Number(a.due)), first = list.slice(0, Math.max(5, list.filter(t => t.due).length)), rest = list.slice(first.length)
  const lines = (some: typeof list) => <ul className="lines">{some.map(t => <TopicLine key={t.id} t={t} v={v} subject={s.id} />)}</ul>
  return <section aria-labelledby="st-r"><Head id="st-r" name={list.length ? 'Edit topics' : undefined} run={() => setQuery({ edit: 'topics' })}>Recall</Head>
    {list.length ? <>{lines(first)}{rest.length > 0 && <details><summary>{many(rest.length, 'more topic')}</summary>{lines(rest)}</details>}</>
      : <><p className="hint">Topics come back for review after {ladder.join(', ')} days, so they stay with you until the exam.</p><button type="button" className="text" onClick={() => setQuery({ edit: 'topics' })}>Add topics</button></>}
  </section>
}
export function TopicLine({ t, v, subject }: { t: SubjectView['topics'][number]; v: View; subject: string }) {
  const actions = useTaskActions(), write = useWrite(), ladder = useLadder()
  const plan = <button type="button" className="text" onClick={() => openTask(undefined, { kind: 'study', subject_id: subject, topic_id: t.id, title: `Study: ${t.title}` })}>Plan<span className="vh"> a session on {t.title}</span></button>
  return <li><b>{t.title}</b><span>{t.next}</span>
    {t.due ? <div className="pills"><button type="button" className="pill" onClick={() => void actions.recall(t.raw, 'good')}>I knew it<span className="vh">: {t.title}</span></button><button type="button" className="pill" onClick={() => void actions.recall(t.raw, 'again')}>Show it again soon<span className="vh">: {t.title}</span></button>{plan}</div>
      : t.raw.status === 'not_started' && <div className="pills"><button type="button" className="pill" onClick={() => void write.update('study_topics', t.id, { status: 'learning', next_review_on: addDays(v.D0, ladder[0] ?? 1) })}>Start<span className="vh"> {t.title}</span></button>{plan}</div>}</li>
}

function Classes({ s, v, term }: { s: SubjectView; v: View; term?: Term }) {
  const about = [s.code, s.raw.units && many(s.raw.units, 'unit'), s.raw.professor && `with ${s.raw.professor}`, term?.name].filter(Boolean).join(', ')
  return <section aria-labelledby="st-c"><Head id="st-c" name="Edit subject" run={() => setQuery({ edit: 'about' })}>Classes</Head>
    {about && <p className="hint">{about}</p>}
    {s.classes.length > 0 && <ul className="lines">{s.classes.map(e => { const c = classTime(e, v.tz, v.D0); return <li key={e.id}><button type="button" className="line-main" onClick={() => openEvent(e.id)}><b>{c.days}</b></button><span>{c.time}</span>{e.location && <p>{e.location}</p>}</li> })}</ul>}
    <button type="button" className="text" onClick={() => setQuery({ edit: 'classes' })}>{s.classes.length ? 'Change class times' : 'Add class times'}</button>
  </section>
}
/** Sessions that were held. The planned ones stand under “Coming up”. */
function Sessions({ s, v }: { s: SubjectView; v: View }) {
  const at = (t: TaskView) => t.raw.completed_at ?? t.raw.scheduled_start ?? t.raw.created_at
  const list = v.db.tasks.filter(t => t.kind === 'study' && t.subject_id === s.id && t.status === 'completed').map(v.taskView).sort((a, b) => at(b).localeCompare(at(a)))
  if (!list.length) return null
  return <section aria-labelledby="st-s"><Head id="st-s">Sessions so far</Head><ul className="lines">{list.slice(0, 5).map(t => <li key={t.id}><button type="button" className="line-main" onClick={() => openTask(t.id)}><b>{t.title}</b></button><span>{relativeDay(localDate(at(t), v.tz), v.D0)}</span></li>)}</ul></section>
}

// ------------------------------------------------------------------ all subjects

/** Every subject against its target on the same hundred points, then what is left to hand in and to look at again. */
function Overview({ list, v }: { list: Subject[]; v: View }) {
  const [handed, setHanded] = useState(false), views = list.map(s => v.subject(s.id)!), graded = views.filter(s => s.cats.length)
  const hard = graded.filter(s => s.target !== null).map(s => ({ s, a: aim(hundred(s), s.target!), open: hundred(s).open })).filter(x => x.open > .005 && x.a.need > .005).sort((a, b) => b.a.percent! - a.a.percent!)[0]
  const say = !graded.length ? `${words(list.length)} subjects, and nothing graded yet.` : !hard ? 'With the marks entered, every target is safe or settled.' : hard.a.beyond > 1e-9 ? `With the marks entered, ${hard.s.name} cannot reach its target.` : `${hard.s.name} asks the most: ${pc(hard.a.percent!)}% on what is left.`
  const reqs = v.db.tasks.filter(t => t.kind === 'requirement' && !t.parent_id && t.status !== 'archived' && list.some(s => s.id === t.subject_id)).map(v.taskView), open = v.open().filter(t => reqs.some(r => r.id === t.id) && t.stage !== 'submitted'), rest = reqs.filter(t => !open.includes(t) && t.stage !== 'graded')
  const recall = v.recall().filter(t => list.some(s => s.id === t.subject_id)), average = weightedAverage(list.map(s => ({ units: s.units, grade: s.official_grade }))), old = v.db.subjects.filter(s => s.archived)
  const line = (t: TaskView) => <Row key={t.id} t={t} side={<Pipeline task={t.raw} req={v.db.academic_requirements.find(r => r.task_id === t.id)} brief />} soon={false} />
  return <>
    <h1 className="mid" tabIndex={-1}>{say.charAt(0).toUpperCase() + say.slice(1)}</h1>
    <ul className="allbars" aria-label="Subjects">{views.map(s => {
      const c = hundred(s), a = aim(c, s.target ?? 0), parts = s.target === null ? [c.got, c.open, 0, c.lost] : [c.got, a.need, a.spare, c.lost]
      return <li key={s.id}><a href={href(`/study/${s.id}`)}><b>{s.name}</b><span className="hint">{s.cats.length ? s.grade.current === null ? 'Nothing graded yet' : `Average so far ${pc(s.grade.current)}%` : 'No grading set up'}</span>
        {s.cats.length > 0 && <span className="mini" aria-hidden="true">{parts.map((n, k) => n > .005 && <i key={k} className={['got', 'need', 'spare', 'lost'][k]} style={{ left: `${parts.slice(0, k).reduce((a, b) => a + b, 0)}%`, width: `${n}%` }} />)}{s.target !== null && <em style={{ left: `${s.target}%` }} />}</span>}
        <span className="num">{s.target !== null && s.cats.length > 0 ? c.open < .005 ? `Stands at ${pc(c.got)}%` : a.need < .005 ? `${s.target}% is safe so far` : a.beyond > 1e-9 ? `${s.target}% is out of reach so far` : `${pc(a.percent!)}% needed for ${s.target}%` : ''}</span></a></li> })}</ul>
    <div className="cols pairs">
      <section aria-labelledby="sa-r" className="whole"><h2 id="sa-r">{open.length ? `${many(open.length, 'requirement')} to hand in` : 'Nothing left to hand in'}</h2>
        {open.length > 0 && <ul className="tlist">{open.map(line)}</ul>}
        {rest.length > 0 && <><button type="button" className="text" aria-expanded={handed} onClick={() => setHanded(!handed)}>{handed ? 'Hide' : 'Show'} the {rest.length} already handed in or waiting</button>{handed && <ul className="tlist">{rest.map(line)}</ul>}</>}</section>
      <section aria-labelledby="sa-t"><h2 id="sa-t">{recall.length ? `${many(recall.length, 'topic')} to look at again` : 'No topic is due for review'}</h2>
        {recall.length > 0 && <ul className="lines">{recall.map(r => { const t = v.subject(r.subject_id)?.topics.find(x => x.id === r.id); return t && <TopicLine key={r.id} t={t} v={v} subject={r.subject_id} /> })}</ul>}</section>
      <section aria-labelledby="sa-a"><h2 id="sa-a">{average === null ? 'No official grades yet' : `${average.toFixed(2)} is your average this semester`}</h2>
        <p className="hint">{average === null ? 'Enter a subject’s official final grade under Edit subject, Grading. The average then weighs each one by its units.' : 'Each official grade you entered, weighed by its units. Subjects without a grade in numbers are left out. This is not a record of the university.'}</p></section>
      <section aria-labelledby="sa-s"><h2 id="sa-s">Semesters and older subjects</h2><p className="do"><button type="button" className="text" onClick={() => setQuery({ add: 'terms' })}>Semesters</button><button type="button" className="text" onClick={() => setQuery({ add: 'schedule' })}>Paste a class schedule</button></p>
        {old.length > 0 && <ul className="lines">{old.map(s => <li key={s.id}><a href={href(`/study/${s.id}`)}><b>{s.name}</b></a><Back s={s} /></li>)}</ul>}</section>
    </div>
  </>
}
const Back = ({ s }: { s: Subject }) => { const actions = useTaskActions(); return <button type="button" className="text" onClick={() => void actions.shelve(s, false)}>Bring back<span className="vh"> {s.name}</span></button> }
