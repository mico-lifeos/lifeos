// Ask Claude about your own plans (Claude artifact only). Answers use facts computed by LifeOS; changes are suggestions until you approve them.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowUp, Check, CircleStop, TriangleAlert } from 'lucide-react'
import { useSettings, useTables } from '../data/store'
import { ACTION_LABEL, checkActions, mayApply, type Checked } from '../domain/assistant'
import { addDays, today } from '../domain/dates'
import { useApply } from '../features/apply'
import { Changes } from '../features/Changes'
import { BLOCK_RULE, RULES, brief, problem, splitBlock, tools, type Facts } from '../features/claude'
import { useExternal } from '../features/External'
import { usePlatform } from '../platform'
import { Empty, ErrorState, Loading, PageHead } from '../ui/ui'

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
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading" />
  if (!ask) return <><PageHead title="Ask Claude" /><div className="card"><Empty title="Claude is not available here">It works when LifeOS is open in Claude on the web or in Claude Desktop. Planning, search and insights work without it.</Empty></div></>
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

  return (
    <>
      <PageHead title="Ask Claude" sub="Reads your open work and schedule when you ask. Uses your own Claude plan." />
      <div className="today-grid">
        <section className="card chat" aria-label="Conversation">
          {!turns.length && live === null && <div className="starters">{STARTERS.map(s => <button key={s} type="button" className="btn" onClick={() => void send(s)}>{s}</button>)}</div>}
          {turns.map((t, i) => (
            <div key={i} className={`turn ${t.role}`}>
              {t.text && <p className="turn-text">{t.text}</p>}
              {t.note && <p className="small text-orange" role="status">{t.note}</p>}
              {t.suggestions.length > 0 && <div className="suggestions" role="group" aria-label="Suggested changes">
                {t.suggestions.map(s => (
                  <div key={s.id} className={`suggestion is-${s.state}`}>
                    <div><span className="small muted">{ACTION_LABEL[s.action.type]}</span><p>{s.summary}</p>
                      {s.warnings.map(w => <p key={w} className="small text-orange"><TriangleAlert size={13} aria-hidden="true" /> {w}</p>)}{s.error && <p className="small text-red" role="alert">{s.error}</p>}</div>
                    {s.state === 'done' ? <span className="badge tone-green"><Check size={13} aria-hidden="true" />Saved</span> : s.state === 'left' ? <span className="small muted">Left out</span> : <span className="row">
                      <button type="button" className="btn btn-sm btn-ghost" disabled={s.state === 'saving'} onClick={() => { s.state = 'left'; redraw() }}>No</button>
                      <button type="button" className="btn btn-sm btn-primary" disabled={s.state === 'saving'} onClick={() => void run(s)}>{s.state === 'saving' ? 'Saving…' : 'Do it'}</button></span>}
                  </div>))}
                {clear(t).length > 1 && <button type="button" className="btn btn-sm" onClick={() => void runAll(clear(t))}>{t.suggestions.some(s => s.state === 'open' && s.warnings.length) ? `Do the ${clear(t).length} without warnings` : `Do all ${clear(t).length}`}</button>}
              </div>}
              {t.rejected.length > 0 && <details className="how"><summary>{t.rejected.length} suggestion{t.rejected.length === 1 ? '' : 's'} not usable</summary><ul>{t.rejected.map((r, j) => <li key={j} className="small">{r}</li>)}</ul></details>}
            </div>
          ))}
          {live !== null && <div className="turn assistant" aria-live="polite"><p className="turn-text">{live || <span className="muted">Thinking…</span>}</p></div>}
          <div ref={end} />
          <form className="ask" onSubmit={submit}>
            <textarea className="textarea" rows={2} value={text} onChange={e => setText(e.target.value)} aria-label="Ask Claude" placeholder="Ask about your week, or describe something to plan"
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text) } }} />
            {live !== null ? <button type="button" className="btn" onClick={() => ctl.current?.abort()}><CircleStop size={16} aria-hidden="true" />Stop</button>
              : <button className="btn btn-primary" disabled={!text.trim()} aria-label="Send"><ArrowUp size={18} /></button>}
          </form>
        </section>
        <div className="stack">
          <Changes />
          <p className="small muted">Claude can be wrong. It cannot delete anything, submit coursework, send messages or handle money. Choose what it may save without asking in <a href="#/settings">Settings</a>.</p>
        </div>
      </div>
    </>
  )
}

/** Open suggestions with nothing to double-check; the others are approved one by one. */
const clear = (t: Turn) => t.suggestions.filter(s => s.state === 'open' && !s.warnings.length)
