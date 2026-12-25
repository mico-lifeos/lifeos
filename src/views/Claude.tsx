// Ask Claude about your own plans (Claude artifact only). Answers use facts computed by LifeOS; changes are suggestions until you approve them.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { href, setQuery, useRoute } from '../app/router'
import { useSettings, useTables } from '../data/store'
import { ACTION_LABEL, checkActions, mayApply, type Checked } from '../domain/assistant'
import { addDays, today } from '../domain/dates'
import { useApply } from '../features/apply'
import { Changes } from '../features/Changes'
import { BLOCK_RULE, RULES, brief, problem, splitBlock, tools, type Facts } from '../features/claude'
import { useExternal } from '../features/External'
import { usePlatform } from '../platform'
import { ErrorState, Loading } from '../ui/ui'

interface Suggestion extends Checked { id: number; state: 'open' | 'saving' | 'done' | 'left'; error?: string }
interface Turn { role: 'user' | 'assistant'; text: string; note?: string; suggestions: Suggestion[]; rejected: string[] }
const STARTERS = ['What should I do next, and why?', 'Is my week realistic? Suggest fixes.', 'Break my biggest deadline into steps.', 'What am I likely to miss?']
let turns: Turn[] = [] // this visit only; nothing said here is stored
let seq = 0

export default function Claude() {
  const { ask } = usePlatform()
  const { data, ready, error, refetch } = useTables('tasks', 'events', 'projects', 'subjects', 'milestones', 'goals', 'study_topics', 'academic_requirements')
  const settings = useSettings()
  const d0 = today(settings.timezone)
  const calendarTo = addDays(d0, 21)
  const external = useExternal(d0, calendarTo)
  const latest = useRef(external)
  latest.current = external
  const { apply, context, settings: settingsNow } = useApply()
  const [, draw] = useState(0)
  const [text, setText] = useState('')
  const [live, setLive] = useState<string | null>(null)
  const ctl = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => () => ctl.current?.abort(), [])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [live])
  const q = useRoute().query.get('q'), sent = useRef('')
  useEffect(() => { // a question from Add or find is asked at once, and only once
    if (!q) { sent.current = ''; return }
    if (!ready || !ask || sent.current === q) return
    sent.current = q; setQuery({ q: null }); void send(q)
  }, [q, ready]) // eslint-disable-line react-hooks/exhaustive-deps
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <div className="page"><Loading label="Loading" /></div>
  if (!ask) return <div className="page"><h1 className="mid">Ask Claude works inside Claude.</h1><p className="lead">Open LifeOS in Claude on the web or in Claude Desktop. Planning, search and the answers in Add or find work without it.</p></div>
  const redraw = () => draw(n => n + 1)

  async function send(question: string) {
    const q = question.trim()
    if (!q || live !== null) return
    setText('')
    const past = turns.slice(-6).map(t => ({ role: t.role, content: t.text }))
    turns = [...turns, { role: 'user', text: q, suggestions: [], rejected: [] }]
    setLive('')
    const answer: Turn = { role: 'assistant', text: '', suggestions: [], rejected: [] }
    const facts: Facts = { data, settings, now: new Date(), external: external.items, externalTo: !external.on ? null : external.at === null ? '' : calendarTo }
    const ctx = context(external.items)
    const stage = (c: { ok: Checked[]; rejected: string[] }) => { answer.suggestions.push(...c.ok.map(x => ({ ...x, id: ++seq, state: 'open' as const }))); answer.rejected.push(...c.rejected) }
    const { signal } = (ctl.current = new AbortController())
    let complete = false
    try {
      const r = await ask!.text([{ role: 'user', content: `${RULES}\n${ask!.tools ? '' : `${BLOCK_RULE}\n`}\n<lifeos_data>\n${brief(facts)}\n</lifeos_data>` }, ...past, { role: 'user', content: q }],
        { signal, onText: setLive, tools: ask!.tools ? tools(facts, ctx, stage) : undefined })
      if (ask!.tools) answer.text = r.text
      else { const s = splitBlock(r.text); answer.text = s.text; stage(checkActions(s.actions, ctx)) }
      if (r.truncated) answer.note = 'The answer was cut short. Ask for less at a time.'
      complete = !r.truncated
    } catch (e) {
      answer.text = (e as { text?: string }).text ?? ''
      answer.note = problem(e) || 'Stopped.'
    }
    turns = [...turns, answer]
    setLive(null)
    // Saved without asking only when you allowed it, nothing looks wrong, and the answer came through whole. Stop, leaving the page or an error leaves them as suggestions.
    for (const s of answer.suggestions) if (complete && !signal.aborted && mayApply(s.action.type, settingsNow().assistant_auto) && !s.warnings.length) await run(s)
  }
  async function run(s: Suggestion) {
    s.state = 'saving'; s.error = undefined; redraw()
    const r = await apply(s, latest.current.items)
    if (r.warnings) { s.warnings = r.warnings; s.error = 'Something changed since this was suggested. Check the note, then decide again.' } else s.error = r.error
    s.state = r.error || r.warnings ? 'open' : 'done'; redraw()
  }
  async function runAll(list: Suggestion[]) { for (const s of list) if (s.state === 'open') await run(s) }
  const submit = (e: FormEvent) => { e.preventDefault(); void send(text) }

  const field = <form className="ask-line" onSubmit={submit}>
    <textarea className="textarea" data-grow rows={1} value={text} onChange={e => setText(e.target.value)} aria-label="Ask Claude" placeholder="Ask about your week, or describe something to plan"
      onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text) } }} />
    {live !== null ? <button type="button" className="slab soft" onClick={() => ctl.current?.abort()}>Stop</button> : <button className="slab" disabled={!text.trim()}>Ask</button>}
  </form>
  return (
    <div className="page wide talk">
      <section aria-label="Conversation">
        {!turns.length && live === null ? <><h1 className="mid">Ask about <b>your own week</b>.</h1>
          <p className="lead">Claude reads your open work and schedule when you ask, on your own Claude plan. What it suggests is saved only when you say so.</p>{field}
          <ul className="asks">{STARTERS.map(s => <li key={s}><button type="button" className="text" onClick={() => void send(s)}>{s}</button></li>)}</ul></> : <h1 className="vh">Ask Claude</h1>}
        {turns.map((t, i) => t.role === 'user' ? <h2 key={i}>{t.text}</h2> : (
          <div key={i} className="turn">
            {t.text && <p className="turn-text">{t.text}</p>}
            {t.note && <p className="note warn" role="status">{t.note}</p>}
            {t.suggestions.length > 0 && <div role="group" aria-label="Suggested changes"><ul className="offers">
              {t.suggestions.map(s => (
                <li key={s.id} className={`is-${s.state}`}>
                  <div><span className="hint">{ACTION_LABEL[s.action.type]}</span><p>{s.summary}</p>
                    {s.warnings.map(w => <p key={w} className="late">{w}</p>)}{s.error && <p className="late" role="alert">{s.error}</p>}</div>
                  {s.state === 'done' ? <span className="hint" role="status">Saved</span> : s.state === 'left' ? <span className="hint">Left out</span> : <span className="do">
                    <button type="button" className="slab" disabled={s.state === 'saving'} onClick={() => void run(s)}>{s.state === 'saving' ? 'Saving…' : 'Do it'}</button>
                    <button type="button" className="text" disabled={s.state === 'saving'} onClick={() => { s.state = 'left'; redraw() }}>No<span className="vh">: {s.summary}</span></button></span>}
                </li>))}</ul>
              {clear(t).length > 1 && <button type="button" className="slab soft" onClick={() => void runAll(clear(t))}>{t.suggestions.some(s => s.state === 'open' && s.warnings.length) ? `Do the ${clear(t).length} without warnings` : `Do all ${clear(t).length}`}</button>}
            </div>}
            {t.rejected.length > 0 && <details className="how"><summary>{t.rejected.length} suggestion{t.rejected.length === 1 ? '' : 's'} not usable</summary><ul>{t.rejected.map((r, j) => <li key={j}>{r}</li>)}</ul></details>}
          </div>))}
        {live !== null && <div className="turn" aria-live="polite"><p className="turn-text">{live || <span className="hint">Reading your plans…</span>}</p></div>}
        <div ref={end} />
        {(turns.length > 0 || live !== null) && field}
      </section>
      <div className="stack">
        <Changes />
        <p className="hint">Claude can be wrong. It cannot delete anything, submit coursework, send messages or handle money. Choose what it may save without asking in <a href={href('/settings?part=connections')}>Settings</a>.</p>
      </div>
    </div>
  )
}

/** Open suggestions with nothing to double-check; the others are approved one by one. */
const clear = (t: Turn) => t.suggestions.filter(s => s.state === 'open' && !s.warnings.length)
