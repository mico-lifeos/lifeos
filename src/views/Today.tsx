// The day in one sentence, the one next thing under it, and the day itself as light beside it. What else today holds stands further down.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { anim } from '../app/motion'
import { href, setQuery, useRoute, withQuery } from '../app/router'
import { useWorld } from '../app/world'
import { useSettings } from '../data/store'
import { addDays, clock, dayIn, dayLabel, diffDays, glue, long, minutesLabel, weekday } from '../domain/dates'
import { resolveLayout, type CardId } from '../domain/layout'
import { nameOf, type CalItem } from '../domain/calendar'
import { type DayView, type TaskView, type View } from '../domain/view'
import { because, many, words } from '../domain/words'
import { useTaskActions } from '../features/actions'
import { BriefLine, BriefPanel } from '../features/Briefing'
import { CustomizeToday } from '../features/CustomizeToday'
import { DayList, Open, Rail, Strip, plain } from '../features/Day'
import { openItem, openTask } from '../features/editors'
import { useFocus } from '../features/Focus'
import { Missing, Trouble } from '../features/Outside'
import { HabitRow } from '../features/Habits'
import { Reschedule } from '../features/Reschedule'
import { Row } from '../features/TaskRow'
import { Welcome } from '../features/Welcome'
import { PHONE, useMedia } from '../ui/useMedia'
import { usePop } from '../ui/usePop'

type Moment = ReturnType<View['moment']>

export default function Today() {
  const { v } = useWorld(), route = useRoute(), phone = useMedia(PHONE), { today_layout } = useSettings()
  const planning = route.query.has('plan'), plan = useMemo(() => (planning ? v.proposals() : null), [planning, v])
  const d = useMemo(() => v.day(v.D0, plan?.blocks), [v, plan]), m = useMemo(() => v.moment(), [v]), layout = resolveLayout(today_layout)
  return <>
    {phone && <Strip d={d} />}
    <div className="page">
      <Sentence m={m} />
      <Whole d={d} />
      <BriefLine />
      <Trouble />
      {plan ? <Plan plan={plan} loose={d.loose} /> : m.kind === 'empty' ? <Welcome /> : <Next m={m} loose={d.loose} />}
      {!plan && m.kind !== 'empty' && !layout.hidden.has('work') && <Also list={d.loose.filter(t => t.id !== m.task?.id || m.kind === 'over')} late={v.open().filter(t => t.late && !t.moment)} />}
      {!plan && m.kind !== 'empty' && !layout.hidden.has('work') && <Missing />}
      {phone && <DayList d={d} />}
    </div>
    {!phone && <Rail d={d} />}
    {m.kind !== 'empty' && <Below order={layout.order.filter(id => id !== 'work' && !layout.hidden.has(id))} />}
    {route.query.has('arrange') && <CustomizeToday onClose={() => setQuery({ arrange: null })} />}
    {route.query.get('brief') && <BriefPanel day={route.query.get('brief')!} />}
  </>
}

/** What is true this minute. The underlined words can be opened. */
function Sentence({ m }: { m: Moment }) {
  const { v } = useWorld(), { open, setOpen, box, close } = usePop<HTMLDivElement>(), h = useRef<HTMLHeadingElement>(null), item = m.current ?? m.next
  const text = `${m.kind}:${item?.key ?? ''}`, was = useRef(text)
  useLayoutEffect(() => { if (was.current !== text) anim(h.current, [{ opacity: .4 }, { opacity: 1 }], { ms: 420 }); was.current = text }, [text])
  const thing = (end = '') => item && <Open i={item} className="live"><span>{item.title}</span>{end}</Open>
  const time = <button type="button" className="live num" aria-expanded={open} aria-label={`${long(m.minutes)}: what fits?`} onClick={() => setOpen(!open)}><span>{glue(long(m.minutes))}</span></button>
  const says: ReactNode = m.kind === 'in' ? <>{thing()} {m.current!.openEnd ? 'since' : 'until'} <span className="num">{glue(clock(m.current!.openEnd ? m.current!.start : m.current!.end))}</span>.</> : m.kind === 'gap' ? (m.same ? <>{thing()} in {time}.</> : <>{time} before {thing('.')}</>)
    : m.kind === 'open' ? <>{time} left today.</> : m.kind === 'over' ? 'Today is done.' : 'Nothing planned yet.'
  const fits = open ? v.fitting(m.minutes) : []
  return (
    <div className="line" ref={box}>
      <h1 ref={h} tabIndex={-1}>{says}</h1>
      {open && <div className="pop"><p>What fits in {long(m.minutes)}</p>{fits.length ? <ul>{fits.map(t => <li key={t.id}><button type="button" onClick={() => { close(); openTask(t.id) }}><span>{t.title}</span><i className="num">{t.takes}</i></button></li>)}</ul> : <p>Nothing open is short enough for this gap.</p>}</div>}
    </div>
  )
}

/** What stands over the whole day: all-day events, and exams whose time is not known. */
function Whole({ d }: { d: DayView }) {
  const all = [...d.exams.map(t => ({ key: t.id, name: t.name, open: () => openTask(t.id) })), ...d.allDay.map(i => ({ key: i.key, name: nameOf(i), open: () => openItem(i) }))]
  return all.length > 0 && <p className="all-day">All day: {all.slice(0, 4).map((x, n) => <span key={x.key}>{n > 0 && ', '}<button type="button" className="live" onClick={x.open}><span>{x.name}</span></button></span>)}{all.length > 4 && ` and ${all.length - 4} more`}.</p>
}

const later = (d0: string) => { const sat = addDays(d0, ((6 - weekday(d0) + 7) % 7) || 7), mon = addDays(d0, ((8 - weekday(d0)) % 7) || 7), tom = addDays(d0, 1); return ([['Tomorrow', tom], ['Saturday', sat], ['Next Monday', mon]] as const).filter(([, d], i) => !i || d !== tom) }
const Exam = ({ x }: { x: ReturnType<View['exams']>[number] }) => <button type="button" className="live" onClick={() => (x.task ? openTask(x.task.id) : openItem(x.item!))}><span>{x.title}</span></button>
function Next({ m, loose }: { m: Moment; loose: TaskView[] }) {
  const { v, putAside } = useWorld(), actions = useTaskActions(), focus = useFocus(), [swap, setSwap] = useState(false), row = useRef<HTMLDivElement>(null), t = m.task
  useLayoutEffect(() => setSwap(false), [t?.id])
  const turn = (on: boolean) => { setSwap(on); requestAnimationFrame(() => row.current?.querySelector<HTMLElement>(on ? 'button' : '[data-later]')?.focus()) }
  if (m.kind === 'over') {
    const left = loose.filter(x => !x.moment), tests = v.exams(addDays(v.D0, 1), addDays(v.D0, 1)).filter(x => x.at === null || x.at !== m.tomorrow?.start)
    return <section className="next" aria-label="Next">{m.tomorrow ? <p className="lead">Tomorrow starts at <span className="num">{glue(clock(m.tomorrow.start))}</span> with <Open i={m.tomorrow} className="live"><span>{m.tomorrow.title}</span>.</Open></p> : <p className="lead">Tomorrow has no fixed times.</p>}
      {tests.map(x => <p key={x.key} className="lead"><Exam x={x} /> is tomorrow{x.at === null ? '' : <> at <span className="num">{glue(clock(x.at))}</span></>}.</p>)}
      {left.length > 0 && <div className="do" style={{ marginTop: 22 }}><button type="button" className="slab soft" onClick={() => void actions.moveMany(left.map(x => x.raw), addDays(v.D0, 1))}>Do {left.length === 1 ? 'the last task' : `the other ${left.length} tasks`} tomorrow</button></div>}</section>
  }
  if (!t) {
    const next = v.open().find(x => !x.moment), test = next ? null : v.exams()[0]
    return <section className="next" aria-label="Next"><p className="lead">{next ? <>Nothing is due, late or chosen for today. Next is <a className="live" data-row={next.id} href={withQuery({ task: next.id })} onClick={plain(() => openTask(next.id))}><span>{next.title}</span></a>, {next.dueText}.</> : test ? <>Nothing is left to do. <Exam x={test} /> is {dayIn(test.day, v.D0).replace(/^(?=[A-Z])/, 'on ')}{test.at === null ? '' : <> at <span className="num">{glue(clock(test.at))}</span></>}.</> : 'Nothing is open.'}</p>
      {next && <div className="do" style={{ marginTop: 22 }}><button type="button" className="slab soft" onClick={() => void actions.moveTo(next.raw, v.D0)}>Do it today</button></div>}</section>
  }
  const running = focus.running?.task_id === t.id
  return (
    <section className="next" aria-label="Next">
      {!m.same && <h2><a data-main data-row={t.id} data-drag={t.id} draggable={false} href={withQuery({ task: t.id })} onClick={plain(() => openTask(t.id))}>{t.title}</a></h2>}
      <p title={because(m.why)}>{m.kind === 'in' && !m.same && 'After this. '}<span className="num">{t.takes}</span>, <span className={t.late ? 'late' : undefined}>{t.dueText}</span>.{m.fits && m.next && !m.same && ` It fits before ${m.next.title}.`}</p>
      <div className="do" ref={row} {...(swap && { 'data-swap': '', role: 'group', 'aria-label': 'Move it to' })} onKeyDown={e => { if (swap && e.key === 'Escape') { e.stopPropagation(); turn(false) } }}>
        {swap ? <>{later(v.D0).map(([name, day]) => <button key={name} type="button" className="slab soft" onClick={() => void actions.moveTo(t.raw, day)}>{name}</button>)}
          <label className="date"><span className="vh">Another day</span><input type="date" min={v.D0} onChange={e => { if (e.target.value >= v.D0) void actions.moveTo(t.raw, e.target.value) }} /></label>
          <button type="button" className="slab soft" onClick={() => putAside(t.id)}>Not now</button><button type="button" className="text" onClick={() => turn(false)}>Back</button></>
          : <>{running ? <a className="slab" href={href('/focus')}>In focus now</a> : <button type="button" className="slab" onClick={() => void focus.begin(t.raw)}>Start</button>}
            <button type="button" className="slab soft" onClick={() => void (running ? focus.finish(t.raw) : actions.complete(t.raw))}>Done</button><button type="button" className="slab soft" data-later aria-expanded={false} onClick={() => turn(true)}>Later</button></>}
      </div>
    </section>
  )
}

function Also({ list, late }: { list: TaskView[]; late: TaskView[] }) {
  const { v } = useWorld(), actions = useTaskActions(), habits = v.habits().filter(h => h.due || h.today), recall = v.recall(), shown = list.length <= 4 ? list : list.slice(0, 3)
  if (!list.length && !habits.length && !recall.length) return null
  return (
    <section className="also" aria-label="Also today">
      <div className="also-top"><h2>Also today</h2>{late.length > 1 && <Reschedule tasks={late.map(t => t.raw)} label={`Move ${late.length} late tasks`} />}{list.length > 0 && <button type="button" className="slab soft" onClick={() => setQuery({ plan: '1' })}>Plan my day</button>}</div>
      {shown.length > 0 && <ul className="tlist">{shown.map(t => <Row key={t.id} t={t} />)}</ul>}
      {list.length > shown.length && <a className="text" href={href('/tasks?view=today')}>{list.length - shown.length} more for today</a>}
      {(habits.length > 0 || recall.length > 0) && <p className="small-things">{habits.map(h => <button key={h.id} type="button" className="tick" aria-pressed={h.today} onClick={() => void actions.habit(h.raw, v.db.habit_logs)}>{h.name}</button>)}
        {recall.length > 0 && <button type="button" className="pill" onClick={() => document.getElementById('recall')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>{recall.length === 1 ? `Recall ${recall[0].title}` : `${recall.length} topics to recall`}</button>}</p>}
    </section>
  )
}

/** Work laid into the free time. Nothing is saved until it is kept, and each line can also be taken alone. */
function Plan({ plan, loose }: { plan: ReturnType<View['proposals']>; loose: TaskView[] }) {
  const { v, factor, ownPace, setOwnPace } = useWorld(), actions = useTaskActions(), n = plan.blocks.length, { n: tracked, ratio } = v.accuracy(), off = Math.round(((ratio ?? 1) - 1) * 100), leave = () => setQuery({ plan: null }), h = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => { if (!document.activeElement?.closest('#q')) h.current?.focus({ preventScroll: true }) }, [])
  const left = plan.unplaced.filter(u => u.why)
  return (
    <section className="plan" aria-label="Suggested plan">
      <h2 ref={h} tabIndex={-1}>{n ? `${words(n)} task${n === 1 ? ' fits' : 's fit'} into your free time.` : left.length ? 'No free time left today for what is open.' : loose.length ? 'Everything for today already has a time.' : 'Nothing is left for today.'}</h2>
      {n > 0 && <ol>{plan.blocks.map(b => <li key={b.task.id}><b className="num">{clock(v.day(v.D0, [b]).items.find(i => i.idea)!.start)}</b><span>{b.task.title}<i className="num">{b.partial ? `${minutesLabel(b.minutes)} of ${v.taskView(b.task).takes.replace('about ', '')}` : minutesLabel(b.minutes)}{b.why && `, ${because([b.why], false)}`}</i></span>
        {n > 1 && <button type="button" className="text" onClick={() => void actions.keepPlan([b])}>Only this<span className="vh">: {b.task.title}</span></button>}</li>)}</ol>}
      {left.length > 0 && <p className="left-out">{left.slice(0, 3).map(u => <span key={u.task.id}>{u.task.title}: {u.why}. </span>)}</p>}
      <div className="do">{n > 0 && <button type="button" className="slab" onClick={async () => { if (await actions.keepPlan(plan.blocks)) leave() }}>Keep this plan</button>}<button type="button" className={`slab${n ? ' soft' : ''}`} onClick={leave}>{n ? 'Not now' : 'Back'}</button></div>
      {factor !== 1 ? <label className="check small" style={{ marginTop: 14 }}><input type="checkbox" checked={ownPace} onChange={e => setOwnPace(e.target.checked)} />Use my usual pace: work takes me about {Math.abs(off)}% {off > 0 ? 'longer' : 'less time'} than I plan</label>
        : tracked > 0 && tracked < 5 && <p className="hint small" style={{ marginTop: 14 }}>Track {many(5 - tracked, 'more finished task')} and suggested times will use your real pace.</p>}
    </section>
  )
}

/** The rest of today, in the order the owner chose. What has nothing to say stays away. */
function Below({ order }: { order: CardId[] }) {
  const { v } = useWorld(), actions = useTaskActions(), { db, D0 } = v
  type Due = { key: string; id: string | null; item: CalItem | null; day: string; title: string; from: (string | false | null | undefined)[] }
  // Exams first get their own places, so that a full week of deadlines cannot push the one in two weeks off the list.
  const tests = v.exams(D0, addDays(D0, 21)).slice(0, 4).map((x): Due => ({ key: x.key, id: x.task?.id ?? null, item: x.item, day: x.day, title: x.title, from: [db.subjects.find(s => s.id === x.subject)?.name, x.at !== null && clock(x.at)] }))
  const dues = [...tests, ...[...v.open().filter(t => t.due && !t.moment && t.due >= D0 && diffDays(D0, t.due) <= 7).map((t): Due => ({ key: t.id, id: t.id, item: null, day: t.due!, title: t.title, from: [t.area.name] })),
    ...v.items(D0, addDays(D0, 7)).filter(i => i.source === 'external' && i.kind === 'deadline' && !i.done).map((i): Due => ({ key: i.key, id: null, item: i, day: i.date, title: i.title, from: [i.from] }))].sort((a, b) => a.day.localeCompare(b.day)).slice(0, 8 - tests.length)].sort((a, b) => a.day.localeCompare(b.day))
  const recall = v.recall(), done = v.doneToday(), habits = v.habits().filter(h => h.due || h.today), inbox = v.inbox(), stuck = v.projects.filter(p => p.status === 'active' && !v.project(p.id)!.next)
  const parts: Partial<Record<CardId, ReactNode>> = {
    upcoming: dues.length > 0 && <section><h2>Coming due</h2><ul className="lines">{dues.map(({ key, id, item, day, title, from }) => { const n = diffDays(D0, day); return <li key={key}>{id ? <a data-main data-row={id} href={withQuery({ task: id })} onClick={plain(() => openTask(id))}><b>{title}</b></a> : <button type="button" className="line-main" onClick={() => openItem(item!)}><b>{title}</b></button>}<span className="num">{dayLabel(day)}</span><p>{[...from, n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`].filter(Boolean).join(', ')}</p></li> })}</ul></section>,
    reviews: recall.length > 0 && <section id="recall"><h2>To recall</h2><ul className="lines">{recall.map(t => <li key={t.id}><a href={href(`/study/${t.subject_id}`)}><b>{t.title}</b></a><span>{db.subjects.find(s => s.id === t.subject_id)?.name}</span><div className="pills"><button type="button" className="pill" title="Recalled it: wait longer next time" onClick={() => void actions.recall(t, 'good')}>Recalled<span className="vh"> {t.title}</span></button><button type="button" className="pill" title="Could not recall it: start the intervals over" onClick={() => void actions.recall(t, 'again')}>Again<span className="vh">: {t.title}</span></button></div></li>)}</ul></section>,
    habits: habits.length > 0 && <section><h2>Habits</h2><ul className="habits">{habits.map(h => <HabitRow key={h.id} habit={h.raw} logs={db.habit_logs} today={D0} />)}</ul></section>,
    inbox: inbox.length > 0 && <section><h2>{many(inbox.length, 'thought')} to sort</h2><ul className="lines">{inbox.slice(0, 4).map(i => <li key={i.id}><a href={href('/tasks?view=inbox')}><b>{i.content.split('\n')[0].slice(0, 90)}</b></a></li>)}</ul>{inbox.length > 4 && <a className="text" href={href('/tasks?view=inbox')}>All in Inbox</a>}</section>,
    projects: stuck.length > 0 && <section><h2>Projects without a next step</h2><ul className="lines">{stuck.map(p => <li key={p.id}><a href={href(`/tasks?view=project&id=${p.id}`)}><b>{p.name}</b></a><button type="button" className="text" onClick={() => openTask(undefined, { project_id: p.id })}>Add one<span className="vh"> to {p.name}</span></button></li>)}</ul></section>,
    done: done.length > 0 && <section><h2>{many(done.length, 'task')} done today</h2><ul className="tlist">{done.map(t => <Row key={t.id} t={t} when="" />)}</ul></section>,
  }
  const shown = order.filter(id => parts[id])
  if (!shown.length) return null
  return <div className="page below"><div className="cols">{shown.map(id => <div key={id}>{parts[id]}</div>)}</div></div>
}
