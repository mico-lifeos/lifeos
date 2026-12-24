// One place to add or find anything. On a computer it is the bar at the bottom ("/" or Ctrl/⌘ K); on a phone, + opens the same thing as a sheet.
// What was understood is shown before saving. Nothing typed is lost on failure or when it closes.
import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as RKeyboardEvent } from 'react'
import { X } from 'lucide-react'
import { navigate, useRoute } from '../app/router'
import { useSettings, useTables, useWrite } from '../data/store'
import { captureRows, describeCapture, parseCapture, type Capture, type CaptureKind } from '../domain/capture'
import { today } from '../domain/dates'
import { categories, formatMoney, parseMoney, type MoneyLine } from '../domain/money'
import { search, type Hit } from '../domain/search'
import { duplicates, safeUrl } from '../domain/tasks'
import { session } from '../platform'
import { Dialog, Segmented } from '../ui/ui'
import { toast } from '../ui/toast'
import { openEvent, openTask } from './editors'

export interface PaletteEntry { kind: 'command' | 'page'; id: string; title: string; words?: string; run: () => void }
type AddKind = CaptureKind | 'money'
const DRAFT = 'lifeos.draft' // unsent text only, for this tab; cleared on save and sign-out
const KINDS: [AddKind, string][] = [['task', 'Task'], ['requirement', 'Requirement'], ['event', 'Event'], ['inbox', 'Inbox'], ['note', 'Note'], ['money', 'Money']]
const ADDED: Record<CaptureKind, string> = { task: 'Task added', requirement: 'Requirement added', event: 'Event added', inbox: 'Kept in Inbox', note: 'Note added' }

function useReader() {
  const { data } = useTables('subjects', 'projects', 'categories')
  const { timezone: tz } = useSettings()
  return useMemo(() => (text: string, literal: string[] = []) => parseCapture(text, { tz, now: new Date(), subjects: data.subjects, projects: data.projects, categories: data.categories }, literal), [data.subjects, data.projects, data.categories, tz])
}

function useCapture(entries: PaletteEntry[], done: () => void) {
  const write = useWrite()
  const { data } = useTables('tasks', 'events', 'projects', 'subjects', 'goals', 'study_topics', 'inbox_items', 'notes', 'money_entries', 'money_budgets')
  const { timezone: tz, default_priority, currency } = useSettings()
  const route = useRoute()
  const read = useReader()
  const [text, setText] = useState(() => session.get(DRAFT) ?? '')
  const [kind, setKind] = useState<AddKind | null>(null) // null = follow what the text says
  const [literal, setLiteral] = useState<string[]>([]) // fragments of a single line, or whole lines, to keep as typed
  const [category, setCategory] = useState<string | null>(null)
  const [away, setAway] = useState<string | null>(null) // the open project or subject the user does not want this linked to
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const d0 = today(tz)

  // On a project's or subject's own page, new work belongs to it unless the line names another.
  const here = route.name === 'project' ? data.projects.find(p => p.id === route.params.id) : route.name === 'subject' ? data.subjects.find(s => s.id === route.params.id) : undefined
  const place = here && here.id !== away ? { id: here.id, label: 'code' in here && here.code ? here.code : here.name, column: route.name === 'project' ? 'project_id' as const : 'subject_id' as const } : null

  const type = (v: string) => { setText(v); setError(''); if (!v.trim()) { setKind(null); setLiteral([]); setCategory(null); setAway(null) } session.set(DRAFT, v || null) }
  const reset = () => type('')
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean), many = lines.length > 1
  function understand(line: string) {
    const cap = read(line, literal)
    const money = kind === null || kind === 'money' ? parseMoney(line, data.money_entries, data.money_budgets, currency) ?? (kind === 'money' ? parseMoney(`spent ${line}`, data.money_entries, data.money_budgets, currency) : null) : null
    const as: AddKind = kind ?? (money ? 'money' : cap.kind === 'inbox' && place && !/^\s*idea:/i.test(line) ? 'task' : cap.kind)
    return { cap, money, as }
  }
  const { cap, money, as } = useMemo(() => understand(lines[0] ?? ''), [text, literal, kind, place?.id, read, data.money_entries, data.money_budgets]) // eslint-disable-line react-hooks/exhaustive-deps
  const linked = !!(cap.project_id || cap.subject_id)
  const twin = !many && (as === 'task' || as === 'requirement') && lines.length ? duplicates(cap.title, cap.date, data.tasks, tz)[0] : undefined
  const hits = useMemo<Hit[]>(() => (many ? [] : text.trim() ? search(text, data, entries, tz, d0, 7) : entries.map(e => ({ kind: e.kind, id: e.id, title: e.title, score: 0 }))), [text, many, data, entries, tz, d0])

  function rowsFor(line: string, c: Capture, k: CaptureKind) {
    const r = captureRows(c, k, line, tz, default_priority, safeUrl)
    if (typeof r !== 'string' && place && !c.project_id && !c.subject_id && (r.table === 'tasks' || r.table === 'notes' || (r.table === 'events' && place.column === 'subject_id'))) (r.row as Record<string, unknown>)[place.column] = place.id
    return r
  }
  async function saveMoney(m: MoneyLine) {
    const row = { id: crypto.randomUUID(), entry_date: d0, ...m, category: m.kind === 'expense' ? category ?? m.category : m.category }
    if (!await write.insert('money_entries', [row])) return null
    return { message: `${formatMoney(m.amount, currency)} ${m.kind === 'income' ? 'received' : `spent on ${row.category}`}`, action: { label: 'Undo', run: () => void write.remove('money_entries', [row.id]) } }
  }
  async function save(line: string): Promise<{ message: string; action?: { label: string; run: () => void } } | string | null> {
    const u = many ? understand(line) : { cap, money, as }
    if (u.as === 'money') return u.money ? saveMoney(u.money) : 'Start with the amount, for example “150 lunch”.'
    const r = rowsFor(line, u.cap, u.as)
    if (typeof r === 'string') return r
    const id = crypto.randomUUID(), k = u.as
    if (!(await write.insert(r.table, [{ ...r.row, id }] as never))) return null
    if (r.table === 'tasks' && r.requirement) await write.insert('academic_requirements', [{ task_id: id, ...r.requirement }])
    return { message: ADDED[k], action: { label: 'Open', run: () => (k === 'inbox' ? navigate('/inbox') : k === 'note' ? navigate(`/notes/${id}`) : k === 'event' ? openEvent(id) : openTask(id)) } }
  }
  async function submit() {
    if (busy) return
    if (!lines.length) return setError('Type something to add.')
    setBusy(true); setError('')
    const left: string[] = []
    let last: Parameters<typeof toast>[0] | null = null, problem = ''
    for (const line of lines) {
      const r = await save(line)
      if (r && typeof r === 'object') last = r
      else { left.push(line); problem = r ?? 'Not saved. Your text is kept; try again.' }
    }
    setBusy(false)
    if (left.length) { type(left.join('\n')); return setError(left.length < lines.length ? `${lines.length - left.length} saved. ${problem}` : problem) }
    toast(many ? { message: `${lines.length} items added` } : last!)
    reset(); done()
  }
  /** Hands what was understood to the full form, unsaved. */
  function details() {
    const k = as === 'event' ? 'event' : as === 'requirement' ? 'requirement' : 'task', r = rowsFor(lines[0] ?? '', cap, k)
    reset(); done()
    if (typeof r === 'string') return k === 'event' ? openEvent(undefined, { title: cap.title }) : openTask(undefined, { title: cap.title })
    if (r.table === 'events') openEvent(undefined, r.row)
    else if (r.table === 'tasks') openTask(undefined, { ...r.row, ...r.requirement })
  }
  function go(h: Hit) {
    reset(); done()
    switch (h.kind) {
      case 'command': case 'page': return entries.find(e => e.id === h.id)?.run()
      case 'task': return openTask(h.id)
      case 'event': return openEvent(h.id)
      case 'project': return navigate(`/projects/${h.id}`)
      case 'subject': case 'topic': return navigate(`/academics/subjects/${h.id}`)
      case 'goal': return navigate('/goals')
      case 'inbox': return navigate('/inbox')
      case 'note': return navigate(`/notes/${h.id}`)
    }
  }
  const names = useMemo(() => categories(data.money_entries, data.money_budgets), [data.money_entries, data.money_budgets])
  return { text, type, lines, many, cap, money, as, kind, setKind, literal, setLiteral, category, setCategory, place: linked ? null : place, leavePlace: () => setAway(here!.id), twin, hits, busy, error, submit, details, go, understand, d0, currency, names,
    openTwin: () => { reset(); done(); openTask(twin!.id) } }
}
type State = ReturnType<typeof useCapture>

/** The line as LifeOS reads it: kind, recognised parts, and how it will be saved. */
function Reading({ s }: { s: State }) {
  const { cap, as, many, lines } = s
  if (!lines.length) return null
  return (
    <div className="reading">
      <Segmented label="Save as" value={many ? s.kind ?? ('' as AddKind) : as} onChange={s.setKind} options={KINDS} />
      {many ? (
        <ul className="reading-many" aria-label="Items to add">
          {lines.map((l, i) => {
            const u = s.understand(l), kept = s.literal.includes(l)
            const said = u.as === 'money' && u.money ? [formatMoney(u.money.amount, s.currency), u.money.category, u.money.note] : [describeCapture(u.cap, u.as as CaptureKind, s.d0), ...u.cap.spans.filter(x => !['date', 'time'].includes(x.field)).map(x => x.label), ...u.cap.notes]
            return <li key={i}><span className="badge">{KINDS.find(k => k[0] === u.as)![1]}</span><span className="grow">{u.cap.title || l}<span className="small muted block">{said.filter(Boolean).join(', ')}</span></span>
              {(u.cap.spans.length > 0 || kept) && <button type="button" className="btn btn-sm btn-ghost" aria-pressed={kept} aria-label={`Keep “${l}” as typed`} onClick={() => s.setLiteral(x => (kept ? x.filter(y => y !== l) : [...x, l]))}>As typed</button>}</li>
          })}
        </ul>
      ) : as === 'money' ? (
        s.money ? <div className="reading-line" aria-live="polite"><strong>{formatMoney(s.money.amount, s.currency)}</strong> {s.money.kind === 'income' ? 'received' : 'spent'} today{s.money.note ? `, ${s.money.note}` : ''}
          {s.money.kind === 'expense' && <Segmented label="Category" value={s.category ?? s.money.category} onChange={s.setCategory} options={s.names.slice(0, 8).map(c => [c, c])} />}</div>
          : <p className="small muted">Start with the amount, for example “150 lunch”.</p>
      ) : (
        <div className="reading-line" aria-live="polite">
          <span>{[as !== 'inbox' && as !== 'note' && cap.title ? `“${cap.title}”` : '', describeCapture(cap, as, s.d0)].filter(Boolean).join(' ')}</span>
          {as !== 'inbox' && cap.spans.map(x => {
            const raw = s.lines[0].slice(x.from, x.to)
            return <span key={`${x.from}${x.field}`} className="chip-field">{x.label}<button type="button" aria-label={`Keep “${raw}” as plain text`} title="Keep as plain text" onClick={() => s.setLiteral(l => [...l, raw])}><X size={13} /></button></span>
          })}
          {s.place && as !== 'inbox' && as !== 'event' && <span className="chip-field">{s.place.label}<button type="button" aria-label={`Do not link to ${s.place.label}`} title="Do not link" onClick={s.leavePlace}><X size={13} /></button></span>}
          {cap.notes.map(n => <span key={n} className="small muted">{n}</span>)}
          {!cap.spans.length && !s.place && as !== 'note' && <span className="small muted">Add a day, a time, <code>45min</code>, <code>p1</code>, <code>#subject</code> or <code>every mon</code> and it is read as you type.</span>}
        </div>
      )}
      {s.twin && <p className="note warn" role="status"><span>You already have “{s.twin.title}” open.</span> <button type="button" className="btn btn-sm" onClick={s.openTwin}>Open it</button></p>}
    </div>
  )
}
const hitText = (h: Hit) => <><span className="hit-title">{h.title}</span>{h.sub && <span className="small muted">{h.sub}</span>}</>

/** The bar on wide screens. Combobox: focus stays in the field, arrows move through "Add" and what was found. */
export function Bar({ entries, onMany }: { entries: PaletteEntry[]; onMany: () => void }) {
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null)
  const [open, setOpen] = useState(false)
  const s = useCapture(entries, () => { setOpen(false); setPicked(null) })
  const [picked, setPicked] = useState<number | null>(null)
  const id = useId()
  const typed = s.lines.length > 0
  // Enter adds, unless the text is the start of something that exists and says nothing new.
  const known = typed && !s.cap.spans.length && !s.money && s.kind === null && !!s.hits[0] && s.hits[0].title.toLowerCase().startsWith(s.text.trim().toLowerCase()) && s.text.trim().length > 2
  const count = s.hits.length + (typed ? 1 : 0), active = picked ?? (typed ? (known ? 1 : 0) : -1)
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [active])
  useEffect(() => {
    const on = () => { input.current?.focus(); input.current?.select() }
    addEventListener('lifeos:bar', on)
    return () => removeEventListener('lifeos:bar', on)
  }, [])
  const choose = (i: number) => (typed && i === 0 ? void s.submit() : s.hits[i - (typed ? 1 : 0)] && s.go(s.hits[i - (typed ? 1 : 0)]))
  function onKey(e: RKeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); if (count) setPicked((active + (e.key === 'ArrowDown' ? 1 : -1) + count) % count) }
    else if (e.key === 'Escape') { setPicked(null); input.current?.blur() } // the text stays, ready to go on with
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); if (e.ctrlKey || e.metaKey) void s.submit(); else if (active >= 0) choose(active) }
  }
  return (
    <form className="bar" aria-label="Add or find" onSubmit={(e: FormEvent) => { e.preventDefault(); void s.submit() }} onFocus={() => setOpen(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { setOpen(false); setPicked(null) } }}>
      {open && <div className="bar-sheet" onMouseDown={e => e.preventDefault() /* the field keeps focus; Safari gives none to a pressed button, which would close this first */}>
        {s.error && <p className="form-error" role="alert">{s.error}</p>}
        <Reading s={s} />
        <ul ref={list} role="listbox" id={`${id}-list`} aria-label={typed ? 'Add or open' : 'Go to'} className={`hits ${typed ? '' : 'hits-go'}`}>
          {typed && <li id={`${id}-0`} role="option" aria-selected={active === 0} onClick={() => choose(0)}><span className="hit-title">{s.busy ? 'Saving…' : `Add as ${s.as === 'inbox' ? 'an Inbox item' : `${/^[ae]/.test(s.as) ? 'an' : 'a'} ${s.as === 'money' ? 'money entry' : s.as}`}`}</span><kbd aria-hidden="true">Enter</kbd></li>}
          {s.hits.map((h, i) => { const n = i + (typed ? 1 : 0); return <li key={`${h.kind}${h.id}`} id={`${id}-${n}`} role="option" aria-selected={n === active} className={h.faded ? 'faded' : ''} onClick={() => choose(n)}>{hitText(h)}<kbd aria-hidden="true">Enter</kbd></li> })}
        </ul>
      </div>}
      <input ref={input} value={s.text} onChange={e => { s.type(e.target.value); setPicked(null); setOpen(true) }} onKeyDown={onKey} autoComplete="off" placeholder="Add or find anything"
        onPaste={e => { const t = e.clipboardData.getData('text'); if (/\S\s*\n\s*\S/.test(t)) { e.preventDefault(); session.set(DRAFT, [s.text, t].filter(Boolean).join('\n')); s.type(session.get(DRAFT)!); onMany() } }}
        role="combobox" aria-label="Add or find" aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined} aria-keyshortcuts="/ Control+K Meta+K" />
      {typed ? <button type="button" className="btn btn-on-bar" onClick={s.details}>More details</button> : <kbd aria-hidden="true">/</kbd>}
      <button type="submit" className="btn btn-now" disabled={s.busy}>Add</button>
    </form>
  )
}

/** The same as a sheet: phones, and several lines at once. */
export function CaptureSheet({ entries, onClose }: { entries: PaletteEntry[]; onClose: () => void }) {
  const s = useCapture(entries, onClose)
  return (
    <Dialog open onClose={onClose} title="Add or find" footer={<>
      {!s.many && <button type="button" className="btn left" onClick={s.details} disabled={!s.lines.length}>More details</button>}
      <button type="submit" form="capture" className="btn btn-primary" disabled={s.busy || !s.lines.length}>{s.busy ? 'Saving…' : s.many ? `Add ${s.lines.length} items` : 'Add'}</button></>}>
      <form id="capture" className="capture" onSubmit={e => { e.preventDefault(); void s.submit() }}>
        {s.error && <p className="form-error" role="alert">{s.error}</p>}
        <textarea className="textarea capture-text" data-focus rows={Math.min(8, Math.max(2, s.text.split('\n').length))} value={s.text} aria-label="What is on your mind?" placeholder="Quiz 3 fri 9am, or 150 lunch" enterKeyHint="done"
          onChange={e => s.type(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void s.submit() } }} />
        <Reading s={s} />
        {!s.many && s.hits.length > 0 && <section aria-label={s.lines.length ? 'Already in LifeOS' : 'Go to'}><h3 className="group-title">{s.lines.length ? 'Already in LifeOS' : 'Go to'}</h3>
          <ul className="hits">{s.hits.map(h => <li key={`${h.kind}${h.id}`} className={h.faded ? 'faded' : ''}><button type="button" onClick={() => s.go(h)}>{hitText(h)}</button></li>)}</ul></section>}
      </form>
    </Dialog>
  )
}
