// A syllabus becomes records only after its owner has looked at every fact: each one stands beside the line it was read from.
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { navigate, setQuery } from '../app/router'
import { useWorld } from '../app/world'
import { dropFile, keepFile, keptFile } from '../data/files'
import { useTables, useWrite } from '../data/store'
import { addDays, clockRange, dayIn, formatDate, isISODate, localDate, localTime, minutesOf, weekday, zoned } from '../domain/dates'
import { SUBJECT_COLORS } from '../domain/schedule'
import { dayOf } from '../domain/days'
import { already, examsOn, missing, pack, readSyllabus, termOf, unpack, type FactKind, type Found, type Have } from '../domain/syllabus'
import type { CalendarEvent, Subject, Syllabus as Kept, SyllabusFact, TableName, Term } from '../domain/types'
import type { SubjectView } from '../domain/view'
import { many, pc, plain } from '../domain/words'
import { usePlatform } from '../platform'
import { Segmented, TimeField, ask as confirm } from '../ui/ui'
import { toast } from '../ui/toast'
import { syllabusFromClaude } from './claude'
import { openDocument, openText, type Opened } from './readDocument'

const GROUPS: [string, FactKind[]][] = [['The subject', ['name', 'code', 'units', 'professor', 'term']], ['Weekly classes', ['class']], ['Exams and deadlines', ['date']], ['Grading', ['weight']], ['Topics', ['topic']], ['Learning objectives', ['objective']]]
const LABEL: Record<FactKind, string> = { name: 'Name', code: 'Course code', units: 'Units', professor: 'Instructor', term: 'Semester', class: 'Class', weight: 'Category', topic: 'Topic', objective: 'Objective', date: 'What' }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const termName = (t: Term) => `${t.name}${t.school_year ? `, ${t.school_year}` : ''}`, quote = (s: string) => s.replace(/[\t\v]+/g, '   ').trim().slice(0, 260)
const dayList = (days: number[]) => { const n = [...days].sort((a, b) => (a + 6) % 7 - (b + 6) % 7).map(d => DAYS[d]); return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] ?? '' }
/** “2nd Semester, AY 2026-2027” as a semester of its own. */
const newTerm = (text: string) => { const y = text.match(/(20\d{2})\s*(?:[-–—/]|to)\s*(?:20)?(\d{2})\b/); return { name: (y ? text.replace(y[0], '').replace(/[\s,(]*\b(?:a\.?y\.?|s\.?y\.?|(?:academic|school) year)\s*[:.]?/i, '').replace(/[\s,()–-]+$/, '') : text).trim().slice(0, 80) || text.slice(0, 80), school_year: y ? `${y[1]}–${y[1].slice(0, 2)}${y[2]}` : null } }
/** A fact in one line, as it is kept with the document. */
const said = (f: Found) => (f.kind === 'weight' ? `${f.text} ${pc(f.percent!)}%` : f.kind === 'units' ? many(f.units!, 'unit') : f.kind === 'class' ? `${dayList(f.days!)}, ${clockRange(minutesOf(f.start!), minutesOf(f.end!))}${f.room ? `, ${f.room}` : ''}` : f.kind === 'date' && f.date ? `${f.text}, ${formatDate(f.date, { month: 'long', day: 'numeric', year: 'numeric' })}` : f.text).slice(0, 500)
/** Why a ticked fact cannot be saved yet. */
const flaw = (f: Found) => (!f.on ? '' : f.kind === 'class' ? !f.days!.length ? 'Choose at least one day.' : !/^\d\d:\d\d$/.test(f.start!) || !/^\d\d:\d\d$/.test(f.end!) ? 'Write both times, like 9:00 AM.' : f.end! <= f.start! ? 'The class must end after it starts.' : ''
  : f.kind === 'term' ? f.room === 'new' && f.start && f.end && f.end < f.start ? 'The semester must end after it starts.' : ''
  : f.kind === 'units' ? f.units! >= 0 && f.units! <= 30 ? '' : 'Write a number of units, like 3.' : !f.text.trim() ? 'Write something here, or untick it.' : f.kind === 'weight' ? f.percent! >= 0 && f.percent! <= 100 ? '' : 'Write a number from 0 to 100.'
    : f.kind === 'date' ? !isISODate(f.date ?? '') ? 'Choose the day, or untick it.' : f.what === 'exam' && f.start && (!/^\d\d:\d\d$/.test(f.start) || !/^\d\d:\d\d$/.test(f.end ?? '') || f.end! <= f.start) ? 'Write a start and a later end, or leave both empty.' : '' : '')

export function Syllabus({ s, term, onRead }: { s: SubjectView | null; term?: Term; onRead: (reading: boolean) => void }) {
  const [doc, setDoc] = useState<Opened | null>(null), show = (d: Opened | null) => { setDoc(d); onRead(!!d) }
  return doc ? <Check key={doc.hash} doc={doc} s={s} term={term} onDone={() => show(null)} /> : <><Choose s={s} onOpen={show} />{s && <Earlier s={s} onOpen={show} />}</>
}

function Choose({ s, onOpen }: { s: SubjectView | null; onOpen: (d: Opened) => void }) {
  const [state, setState] = useState(''), [error, setError] = useState(''), [over, setOver] = useState(false), [paste, setPaste] = useState(false), [text, setText] = useState('')
  async function open(job: () => Promise<Opened>) {
    setError(''); setState('Reading the document')
    try { onOpen(await job()) } catch (e) { setError(e instanceof Error ? e.message : 'This file could not be read.') }
    setState('')
  }
  const file = (f?: File) => f && void open(() => openDocument(f, (at, of) => setState(`Reading page ${at} of ${of}`)))
  return <section>{s ? <h3>Read a syllabus</h3> : <h3>Start from the syllabus</h3>}
    <label className="drop" data-over={over || undefined} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); file(e.dataTransfer.files[0]) }}>
      <input type="file" className="vh" accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" disabled={!!state} onChange={e => { file(e.target.files?.[0]); e.target.value = '' }} />
      <b>{state || 'Choose a file, or drop it here'}</b><span>PDF, Word (DOCX) or text. It is read on this device, and nothing is saved until you have checked it.</span></label>
    <p className="vh" role="status">{state}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {paste ? <form onSubmit={e => { e.preventDefault(); void open(() => openText(text)) }}><label className="field"><span>Text of the syllabus</span><textarea className="textarea" rows={7} value={text} onChange={e => setText(e.target.value)} spellCheck={false} /></label><button className="btn" disabled={!text.trim() || !!state}>Read this text</button></form>
      : <button type="button" className="text" onClick={() => setPaste(true)}>Paste its text instead</button>}
  </section>
}

function Earlier({ s, onOpen }: { s: SubjectView; onOpen: (d: Opened) => void }) {
  const { data } = useTables('syllabi'), { v } = useWorld(), write = useWrite(), list = data.syllabi.filter(x => x.subject_id === s.id).sort((a, b) => b.created_at.localeCompare(a.created_at))
  async function save(k: Kept) {
    const file = await keptFile(k.file_hash)
    if (!file) return toast({ message: `The file itself is not on this device. LifeOS keeps its text and what you saved from it.` })
    const url = URL.createObjectURL(file); Object.assign(document.createElement('a'), { href: url, download: k.file_name }).click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  if (!list.length) return null
  return <section><h3>Documents you have read</h3><ul className="lines">{list.map(k => <li key={k.id}><b>{k.file_name}</b><span>{dayIn(localDate(k.created_at, v.tz), v.D0)}</span>
    <p>{[k.pages && many(k.pages, 'page'), `${many(k.facts.length, 'fact')} saved from it`].filter(Boolean).join(', ')}</p>
    {k.facts.length > 0 && <details><summary>What was saved, and where it stands</summary><ul>{k.facts.map((f, i) => <li key={i}>{f.text}{f.page && <span className="hint"> Page {f.page}</span>}</li>)}</ul></details>}
    <div className="acts">{k.content && <button type="button" className="text" onClick={() => onOpen({ lines: unpack(k.content!, !!k.pages), type: k.file_type, pages: k.pages, hash: k.file_hash, name: k.file_name, size: k.file_size })}>Read it again<span className="vh">: {k.file_name}</span></button>}
      {k.file_type !== 'text' && <button type="button" className="text" onClick={() => void save(k)}>Save the file<span className="vh">: {k.file_name}</span></button>}
      <button type="button" className="text" onClick={async () => { if (await confirm({ title: `Remove ${k.file_name}?`, body: 'Its text goes. Everything you saved from it stays.', confirm: 'Remove', danger: true }) && await write.remove('syllabi', [k.id])) void dropFile(k.file_hash) }}>Remove<span className="vh"> {k.file_name}</span></button></div></li>)}</ul></section>
}

function Check({ doc, s, term, onDone }: { doc: Opened; s: SubjectView | null; term?: Term; onDone: () => void }) {
  const { v } = useWorld(), { data } = useTables('syllabi'), write = useWrite(), { ask, surface } = usePlatform(), tz = v.tz
  const made = useRef<string | null>(null), termId = useRef(crypto.randomUUID()), id = s?.id ?? made.current, raw = v.db.subjects.find(x => x.id === id) ?? null, semester = v.db.terms.find(t => t.id === raw?.term_id) ?? term
  const have: Have = { subject: raw, categories: v.db.grading_categories.filter(c => c.subject_id === id), topics: v.db.study_topics.filter(t => t.subject_id === id), events: v.db.events.filter(e => e.subject_id === id), tasks: v.db.tasks.filter(t => t.subject_id === id), day: iso => localDate(iso, tz), time: iso => localTime(iso, tz) }
  /** What stands there now, where the document says something else. */
  const now = (f: Found): string => { if (!raw && f.kind !== 'weight') return ''; const c = f.kind === 'weight' ? have.categories.find(c => plain(c.name) === plain(f.text)) : null
    return c ? `${pc(Number(c.weight))}%` : f.kind === 'name' ? raw!.name : f.kind === 'code' ? raw!.code ?? '' : f.kind === 'units' ? (raw!.units == null ? '' : many(raw!.units, 'unit')) : f.kind === 'professor' ? raw!.professor ?? '' : f.kind === 'term' ? (semester && raw!.term_id ? termName(semester) : '') : '' }
  const [facts, setFacts] = useState<Found[]>(() => {
    // A document that names a semester belongs to that one, not to the current one: its classes and its days without a year wait until the semester is known.
    const first = readSyllabus(doc.lines), named = first.find(f => f.kind === 'term'), match = named ? termOf(named.text, v.db.terms) ?? (raw?.term_id ? semester : null) : semester
    const read = (match ? readSyllabus(doc.lines, match) : first).map(f => { const t = f.kind === 'term' ? termOf(f.text, v.db.terms) : null, g = f.kind === 'term' ? { ...f, room: t?.id ?? '', on: !!t, note: t ? undefined : 'No semester of yours has this name. Add it here, or choose the one it belongs to' } : f.kind === 'class' && named && !match ? { ...f, on: false } : f; return now(g) ? { ...g, on: false } : g })
    return s || read.some(f => f.kind === 'name') ? read : [{ key: 'name-own', kind: 'name' as const, text: '', on: true, source: { text: '', page: null, line: 0 }, note: 'The document does not name the subject. Write it yourself.' }, ...read]
  })
  const [busy, setBusy] = useState<'' | 'saving' | 'asking'>(''), [error, setError] = useState(''), [told, setTold] = useState(false), before = data.syllabi.find(x => x.file_hash === doc.hash && x.subject_id === id)
  const known = useMemo(() => new Map(facts.map(f => [f.key, f.kind === 'term' ? (raw?.term_id && raw.term_id === f.room ? { table: 'subjects', id: raw.id } : null) : already(f, have)])), [facts, v.db]) // eslint-disable-line react-hooks/exhaustive-deps
  const up = (key: string, p: Partial<Found>) => { setFacts(all => all.map(f => (f.key === key ? { ...f, ...p } : f))); setError('') }
  const picked = facts.find(f => f.kind === 'term' && f.on && f.room), named = facts.some(f => f.kind === 'term')
  /** The semester whose days the classes take. */
  const zone = picked?.room === 'new' ? { start_date: picked.start || null, end_date: picked.end || null } : v.db.terms.find(t => t.id === (picked?.room || raw?.term_id)) ?? (named ? null : semester)
  function settleTerm(f: Found, room: string, days: Pick<Found, 'start' | 'end'> = {}) {
    const next = { ...f, ...days, room, on: !!room }, t = room === 'new' ? { start_date: next.start || null, end_date: next.end || null } : v.db.terms.find(t => t.id === room)
    setFacts(all => all.map(x => { if (x.key === f.key) return next; if (x.kind === 'class' && room !== f.room) return { ...x, on: !!room }
      const d = x.kind === 'date' && t && (!x.date || /comes from the semester/.test(x.note ?? '')) ? dayOf(x.source.text.replace(/\v/g, ' '), t) : null; return d?.date ? { ...x, date: d.date, note: d.note, on: true } : x })); setError('')
  }
  const chosen = facts.filter(f => f.on && !known.get(f.key)), sum = facts.filter(f => f.kind === 'weight' && (f.on || known.get(f.key))).reduce((n, f) => n + (f.percent || 0), 0), gaps = missing(facts.filter(f => f.key !== 'name-own'))

  async function save() {
    const bad = chosen.find(flaw)
    if (bad) { setTold(true); setError('One line needs another look.'); return document.getElementById(`f-${bad.key}`)?.querySelector<HTMLElement>('input:not([type=checkbox]), select')?.focus() }
    setBusy('saving'); setError('')
    const one = (k: FactKind) => chosen.find(f => f.kind === k), of = (k: FactKind) => chosen.filter(f => f.kind === k), added: [TableName, string[]][] = [], back: (() => Promise<unknown>)[] = [], refs = new Map<string, { table: string; id: string }>()
    /** One step after the other: what is saved shows as “Already here”, so a second try adds only the rest. */
    const insert = async (table: TableName, rows: { id: string }[]) => { if (!rows.length) return true; if (!await write.insert(table, rows as never)) return false; added.unshift([table, rows.map(r => r.id)]); return true }
    const goals = of('objective').map(f => f.text.trim()), patch: Partial<Subject> = { ...(one('name') && { name: one('name')!.text.trim().slice(0, 120) }), ...(one('code') && { code: one('code')!.text.trim().slice(0, 30) }), ...(one('units') && { units: one('units')!.units }), ...(one('professor') && { professor: one('professor')!.text.trim().slice(0, 120) }), ...(picked && { term_id: picked.room === 'new' ? termId.current : picked.room }),
      ...(goals.length && { objectives: [raw?.objectives, ...goals].filter(Boolean).join('\n').slice(0, 5000) }) }
    const sid = id ?? crypto.randomUUID(), fresh = !raw
    const steps: (() => Promise<unknown>)[] = [
      () => insert('terms', picked?.room === 'new' && !v.db.terms.some(t => t.id === termId.current) ? [{ id: termId.current, ...newTerm(picked.text), ...zone, is_current: !v.db.terms.some(t => t.is_current) } as Term] : []),
      async () => {
        if (fresh) { if (!await insert('subjects', [{ id: sid, term_id: named ? null : term?.id ?? null, color: SUBJECT_COLORS[v.db.subjects.length % SUBJECT_COLORS.length], ...patch } as { id: string }])) return false; made.current = sid; return true }
        if (!Object.keys(patch).length) return true
        const old = Object.fromEntries(Object.keys(patch).map(k => [k, raw![k as keyof Subject]])); back.push(() => write.update('subjects', sid, old as Partial<Subject>, { force: true })); return write.update('subjects', sid, patch)
      },
      async () => { for (const f of of('weight')) { const c = have.categories.find(c => plain(c.name) === plain(f.text)); if (!c) continue; if (!await write.update('grading_categories', c.id, { weight: f.percent })) return false; back.push(() => write.update('grading_categories', c.id, { weight: c.weight }, { force: true })); refs.set(f.key, { table: 'grading_categories', id: c.id }) }
        return insert('grading_categories', of('weight').filter(f => !refs.has(f.key)).map((f, i) => mark(f, 'grading_categories', { subject_id: sid, name: f.text.trim().slice(0, 60), weight: f.percent, sort_order: have.categories.length + i + 1 }))) },
      () => { const last = Math.max(0, ...have.topics.map(t => t.sort_order)); return insert('study_topics', of('topic').map((f, i) => mark(f, 'study_topics', { subject_id: sid, title: f.text.trim().slice(0, 200), sort_order: last + i + 1 }))) },
      () => insert('events', [...of('class').map(f => { const from = zone?.start_date ?? v.D0, day = Array.from({ length: 7 }, (_, n) => addDays(from, n)).find(d => f.days!.includes(weekday(d)))!
        return mark(f, 'events', { kind: 'class', title: `${patch.code ?? raw?.code ?? patch.name ?? raw?.name} class`, subject_id: sid, location: f.room?.trim() || null, start_at: zoned(day, f.start!, tz), end_at: zoned(day, f.end!, tz), recurrence: { freq: 'weekly', interval: 1, byWeekday: [...f.days!].sort(), until: zone?.end_date ?? undefined, anchor: day } as CalendarEvent['recurrence'] }) }),
        ...of('date').filter(f => f.what === 'exam').map(f => { const code = patch.code ?? raw?.code ?? '', title = code && !plain(f.text).includes(plain(code)) ? `${code} ${f.text.trim()}` : f.text.trim()
          return mark(f, 'events', { kind: 'exam', title: title.slice(0, 200), subject_id: sid, ...(f.start && f.end ? { start_at: zoned(f.date!, f.start, tz), end_at: zoned(f.date!, f.end, tz) } : { all_day: true, start_date: f.date, end_date: f.date }) }) })]),
      async () => { const due = of('date').filter(f => f.what === 'deadline').map(f => [f, mark(f, 'tasks', { kind: 'requirement', title: f.text.trim().slice(0, 300), subject_id: sid, due_date: f.date })] as const)
        return await insert('tasks', due.map(d => d[1])) && (!due.length || await write.insert('academic_requirements', due.map(([f, t]) => ({ task_id: t.id, requirement_type: f.type ?? 'other' })))) },
      () => { const own: SyllabusFact[] = facts.filter(f => (f.on || known.get(f.key)) && f.source.text).map(f => ({ kind: f.kind, text: said(f), page: f.source.page, line: f.source.line, ref: refs.get(f.key) ?? known.get(f.key) ?? { table: 'subjects', id: sid } }))
        return before ? write.update('syllabi', before.id, { facts: own }) : insert('syllabi', [{ id: crypto.randomUUID(), subject_id: sid, file_name: doc.name, file_type: doc.type, file_size: doc.size, file_hash: doc.hash, pages: doc.pages, content: pack(doc.lines), facts: own } as { id: string }]) },
    ]
    function mark<T extends object>(f: Found, table: string, row: T) { const id = crypto.randomUUID(); refs.set(f.key, { table, id }); return { id, ...row } }
    for (const step of steps) if (!await step()) { setBusy(''); return setError('Not everything was saved. What is saved shows as “Already here”; save again for the rest.') }
    if (surface === 'web' && doc.file) void keepFile(doc.hash, doc.file)
    toast({ message: `${many(chosen.length, 'fact')} saved from the syllabus`, undo: () => void (async () => { for (const [table, ids] of added) await write.remove(table, ids); for (const f of back) await f(); if (fresh) navigate('/study') })() })
    onDone(); if (fresh) navigate(`/study/${sid}`); else setQuery({ edit: 'syllabus' })
  }
  async function more() {
    setBusy('asking'); setError('')
    try { const found = await syllabusFromClaude(ask!, doc.lines, facts, semester); setFacts(all => [...all, ...found]); toast({ message: found.length ? `Claude found ${many(found.length, 'more fact')}. Tick the ones that are right.` : 'Claude found nothing more that stands in the document' }) } catch (e) { setError(e instanceof Error ? e.message : 'Claude could not read this.') }
    setBusy('')
  }

  const line = (f: Found) => { const here = known.get(f.key), was = here ? '' : now(f), why = told || f.kind !== 'date' ? flaw(f) : f.on ? flaw(f) : '', name = `${LABEL[f.kind]}: ${said(f) || 'empty'}`, field = (v: string, set: (t: string) => void, label: string, props = {}) => <input className="input" aria-label={label} value={v} onChange={e => set(e.target.value)} {...props} />
    let value: ReactNode
    if (here) value = <b>{f.kind === 'term' && semester ? termName(semester) : said(f)}</b>
    else if (f.kind === 'term') value = <><select className="select" aria-label="Semester" value={f.room ?? ''} onChange={e => settleTerm(f, e.target.value)}><option value="">Not one of these</option>{v.db.terms.map(t => <option key={t.id} value={t.id}>{termName(t)}</option>)}{!termOf(f.text, v.db.terms) && <option value="new">Add “{termName(newTerm(f.text) as Term)}”</option>}</select>
      {f.room === 'new' && <span className="times"><input className="input" type="date" aria-label="First day of the semester" value={f.start ?? ''} onChange={e => settleTerm(f, 'new', { start: e.target.value })} /> to <input className="input" type="date" aria-label="Last day of the semester" min={f.start} value={f.end ?? ''} onChange={e => settleTerm(f, 'new', { end: e.target.value })} /></span>}</>
    else if (f.kind === 'units') value = field(Number.isNaN(f.units!) ? '' : String(f.units), t => up(f.key, { units: t.trim() ? Number(t) : NaN }), 'Units', { inputMode: 'decimal' })
    else if (f.kind === 'weight') value = <span className="two-fields">{field(f.text, text => up(f.key, { text }), 'Category', { maxLength: 60 })}<span className="of">{field(Number.isNaN(f.percent!) ? '' : String(f.percent), t => up(f.key, { percent: t.trim() ? Number(t.replace(',', '.')) : NaN }), `Weight of ${f.text} in percent`, { inputMode: 'decimal' })}%</span></span>
    else if (f.kind === 'class') value = <><span className="pills" role="group" aria-label="Days">{[1, 2, 3, 4, 5, 6, 0].map(d => <button type="button" key={d} className="tick" aria-pressed={f.days!.includes(d)} onClick={() => up(f.key, { days: f.days!.includes(d) ? f.days!.filter(x => x !== d) : [...f.days!, d] })}>{DAYS[d]}</button>)}</span>
      <span className="times"><TimeField className="input" label="Starts" value={f.start!} onChange={start => up(f.key, { start })} /> to <TimeField className="input" label="Ends" value={f.end!} onChange={end => up(f.key, { end })} />{field(f.room ?? '', room => up(f.key, { room }), 'Room', { placeholder: 'Room', maxLength: 60 })}</span></>
    else if (f.kind === 'date') value = <>{field(f.text, text => up(f.key, { text }), 'What it is', { maxLength: 120 })}<span className="times"><input className="input" type="date" aria-label={`Day of ${f.text}`} value={f.date ?? ''} onChange={e => up(f.key, { date: e.target.value || null, on: !!e.target.value })} />
      <Segmented label={`Kind of ${f.text}`} value={f.what!} options={[['exam', 'Exam'], ['deadline', 'Deadline']]} onChange={what => up(f.key, { what, ...(what === 'exam' ? { type: undefined } : { type: 'other', start: undefined, end: undefined }) })} />
      {f.what === 'exam' && <><TimeField className="input" label="Starts" value={f.start ?? ''} onChange={start => up(f.key, { start })} /> to <TimeField className="input" label="Ends" value={f.end ?? ''} onChange={end => up(f.key, { end })} /></>}</span></>
    else value = f.kind === 'objective' ? <textarea className="textarea" rows={Math.min(4, Math.ceil(f.text.length / 70))} aria-label="Objective" value={f.text} maxLength={400} onChange={e => up(f.key, { text: e.target.value })} /> : field(f.text, text => up(f.key, { text }), LABEL[f.kind], { maxLength: f.kind === 'code' ? 30 : f.kind === 'topic' ? 160 : 120 })
    return <li key={f.key} id={`f-${f.key}`} data-off={!here && !f.on || undefined}>
      <label className="check"><input type="checkbox" checked={!!here || f.on} disabled={!!here || (!f.date && f.kind === 'date') || f.key === 'name-own'} onChange={e => up(f.key, { on: e.target.checked })} /><span className={f.kind === 'topic' || f.kind === 'objective' || f.kind === 'weight' || f.kind === 'class' || f.kind === 'date' ? 'vh' : ''}>{f.kind === 'topic' || f.kind === 'objective' || f.kind === 'weight' || f.kind === 'class' || f.kind === 'date' ? `Save ${name}` : LABEL[f.kind]}</span></label>
      <div className="value">{value}{here && <span className="hint">Already here</span>}
        {why && <p className="form-error">{why}</p>}{was && <p className="note">It is {was} now. {f.on ? 'Saving replaces that.' : 'Tick this to replace it.'}</p>}{!here && f.note && <p className="hint">{f.note}.</p>}{!here && examsOn(f, have).length > 0 && <p className="note">“{examsOn(f, have)[0].title}” is on that day already. Leave this out if it is the same exam.</p>}
        {f.source.text && <p className="source">{f.source.page ? `Page ${f.source.page}: ` : ''}<q>{quote(f.source.text)}</q></p>}</div></li> }

  return <div className="review-doc">
    <p className="lead">{facts.length ? `${doc.name}: ${many(facts.length, 'fact')} found. Check each one against its line, change what is wrong, and untick what you do not want.` : `Nothing in ${doc.name} could be read with certainty. Nothing was filled in.`}</p>
    {doc.note && <p className="note warn">{doc.note}</p>}{before && <p className="note">You read this document before. What is here already is marked.</p>}
    {GROUPS.map(([title, kinds]) => { const own = facts.filter(f => kinds.includes(f.kind)), open = own.filter(f => !known.get(f.key) && (f.kind !== 'date' || f.date)), all = open.length > 0 && open.every(f => f.on); return own.length > 0 && <section key={title}>
      <div className="also-top"><h3>{title}</h3>{open.length > 2 && title !== 'The subject' && <button type="button" className="text" onClick={() => setFacts(fs => fs.map(f => (open.some(o => o.key === f.key) ? { ...f, on: !all } : f)))}>{all ? 'Untick all' : 'Tick all'}<span className="vh"> under {title}</span></button>}</div>
      {title === 'Weekly classes' && <p className="hint">{zone?.start_date && zone.end_date ? `They repeat from ${formatDate(zone.start_date, { month: 'long', day: 'numeric', ...(zone.start_date.slice(0, 4) !== zone.end_date.slice(0, 4) && { year: 'numeric' as const }) })} to ${formatDate(zone.end_date, { month: 'long', day: 'numeric', year: 'numeric' })}, the dates of the semester.` : named && !zone ? 'The document is for a semester that LifeOS does not have yet. Choose or add it above, and they get its dates.' : zone ? 'The semester has no first and last day yet. Without them these repeat from today without an end.' : 'Without a semester with dates they repeat from today without an end.'}</p>}
      <ul className="facts-found" data-named={title === 'The subject' || undefined}>{own.map(line)}</ul>
      {title === 'Grading' && <p className={Math.abs(sum - 100) < .01 ? 'hint' : 'note warn'}>The ticked ones add up to {pc(sum)}%.</p>}</section> })}
    {gaps.length > 0 && <p className="hint">Not found: {gaps.join(', ')}. Nothing was filled in for these.</p>}
    {ask && <div className="more-help"><button type="button" className="btn" disabled={!!busy} onClick={more}>{busy === 'asking' ? 'Claude is reading' : 'Let Claude look for more'}</button><span className="hint">The text of the document goes to Claude on your own account. Only lines that stand in the document come back, unticked.</span></div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="do foot"><button type="button" className="btn btn-primary" disabled={!!busy || !chosen.length || (!raw && !chosen.some(f => f.kind === 'name'))} onClick={save}>{busy === 'saving' ? 'Saving' : chosen.length ? `Save ${many(chosen.length, 'fact')}` : 'Nothing new to save'}</button><button type="button" className="btn" disabled={busy === 'saving'} onClick={onDone}>Cancel</button></div>
  </div>
}
