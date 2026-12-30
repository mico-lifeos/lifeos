// The one field that adds and finds. You write where the sentence stands; what it means shows below before anything is saved.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent } from 'react'
import { X } from 'lucide-react'
import { UNKNOWN, answer, asks, type Answer as Said } from '../domain/ask'
import { formatDate, minutesLabel } from '../domain/dates'
import type { Hit } from '../domain/search'
import { parseSchedule } from '../domain/schedule'
import { many } from '../domain/words'
import { Reading, useCapture, type PaletteEntry } from '../features/Capture'
import { session, usePlatform } from '../platform'
import { Lines } from '../ui/Lines'
import { registerToastHost } from '../ui/toast'
import { navigate } from './router'
import { useWorld } from './world'

const WHAT: Record<string, string> = { task: 'as a task', requirement: 'as school work', event: 'as an event', inbox: 'as an Inbox item', note: 'as a note', money: '' }

export function Find({ entries, start, onClose }: { entries: PaletteEntry[]; start?: string; onClose: () => void }) {
  const { v, external, ready, error, fault } = useWorld(), { ask: claude } = usePlatform()
  const box = useRef<HTMLDialogElement>(null), field = useRef<HTMLInputElement & HTMLTextAreaElement>(null), toasts = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null)
  const s = useCapture(entries, onClose)
  const [picked, setPicked] = useState<number | null>(null), [said, setSaid] = useState<'answer' | 'unknown' | null>(null)
  useLayoutEffect(() => {
    const d = box.current!, from = document.activeElement as HTMLElement | null
    d.showModal(); document.documentElement.dataset.finding = ''
    if (start) s.type(start)
    const f = field.current; f?.focus(); f?.setSelectionRange(0, start ? 0 : f.value.length)
    const off = registerToastHost(toasts.current!)
    return () => { off(); if (d.open) d.close(); delete document.documentElement.dataset.finding; if (from?.isConnected) from.focus({ preventScroll: true }) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }) }, [picked])

  const typed = s.lines.length > 0, words = s.text.trim().toLowerCase(), first = s.hits[0]
  // A course code, or one time on several days, tells a class schedule from a list of things to do.
  const pasted = s.many ? parseSchedule(s.text) : null, plan = pasted?.subjects.some(x => x.code || x.meetings.some(m => m.days.length > 1)) ? pasted : null, classes = plan?.subjects.reduce((n, x) => n + x.meetings.length, 0) ?? 0
  const question = typed && !s.many && s.kind === null ? asks(s.text) : null
  // Enter adds, unless the text is the start of something that exists and says nothing new.
  const known = typed && words.length > 2 && !s.money && s.kind === null && !!first && !first.faded && (!s.cap.spans.length || first.title.toLowerCase().startsWith(words))
    && (first.title.toLowerCase().startsWith(words) || (['page', 'subject', 'command'].includes(first.kind) && ` ${first.title.toLowerCase()}`.includes(` ${words}`)))
  // A question that no rule here fits is still a question: with its mark it is never added as a task by Enter.
  const lost = !!question && !question.id && !claude && s.text.trim().endsWith('?')
  type Row = 'add' | 'schedule' | 'answer' | 'claude' | 'unknown' | Hit
  const rows: Row[] = s.many ? [...(classes ? ['schedule' as const] : []), 'add'] : !typed ? s.hits : question && (question.id || claude || lost) ? [...(question.id ? ['answer' as const] : []), ...(claude ? ['claude' as const] : []), ...(lost ? ['unknown' as const] : []), ...s.hits, 'add'] : known ? [first, 'add', ...s.hits.slice(1)] : ['add', ...s.hits]
  const at = Math.min(picked ?? 0, rows.length - 1)
  const says = (r: Row) => r === 'add' ? { title: s.many ? `Add ${s.lines.length} items` : s.as === 'money' ? 'Add a money entry' : `Add ${s.cap.title || s.text.trim()}`, sub: s.busy ? 'Saving…' : s.many ? 'One for each line' : WHAT[s.as] }
    : r === 'schedule' ? { title: `Add ${many(plan!.subjects.length, 'subject')} and ${many(classes, 'class time')}`, sub: 'Look at them first in Study' }
    : r === 'answer' ? { title: question!.label, sub: 'From what is in LifeOS' } : r === 'claude' ? { title: 'Ask Claude', sub: 'Sends the question and your open work' } : r === 'unknown' ? { title: 'LifeOS cannot answer that by itself', sub: 'See what you can ask' } : { title: r.title, sub: r.sub ?? (r.kind === 'command' ? 'Action' : r.kind === 'page' ? 'Page' : '') }
  const choose = (i: number) => {
    const r = rows[i]
    if (r === 'add') void s.submit()
    else if (r === 'schedule') { session.set('lifeos.schedule', s.text); s.type(''); onClose(); navigate('/study?add=schedule') }
    else if (r === 'answer') setSaid('answer')
    else if (r === 'unknown') setSaid('unknown')
    else if (r === 'claude') { const q = s.text; s.type(''); onClose(); navigate(`/claude?q=${encodeURIComponent(q)}`) }
    else if (r) s.go(r)
  }
  function onKey(e: RKeyboardEvent) {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !s.many) { e.preventDefault(); if (rows.length) setPicked((at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length) }
    else if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat && !(s.many && !(e.ctrlKey || e.metaKey))) { e.preventDefault(); if (e.ctrlKey || e.metaKey) void s.submit(); else choose(at) }
  }
  // What this leaves of the day it lands on.
  const day = !s.many && typed && !question && s.as !== 'inbox' && s.as !== 'note' && s.as !== 'money' ? v.day(s.cap.date ?? v.D0) : null
  const left = day && !day.past ? day.load.free - day.load.demand - (s.cap.estimate ?? v.S.default_estimate) : null
  // Worked out while it is shown, so that a question asked before the records are here is answered from them and not from nothing.
  const reply: Said | null = said === 'unknown' ? UNKNOWN : !said || !question?.id ? null : ready ? answer(question.id, v, { items: external.rows, states: external.states }, s.text)
    : { ...UNKNOWN, head: error || fault ? 'LifeOS could not read your records, so it has no answer.' : 'Reading your records', lines: [], source: '' }
  const props = { ref: field, id: 'q', value: s.text, autoComplete: 'off', spellCheck: false, placeholder: 'Add or find anything', onKeyDown: onKey, onChange: (e: { target: { value: string } }) => { s.type(e.target.value); setPicked(null); setSaid(null) },
    onPaste: (e: React.ClipboardEvent) => { const t = e.clipboardData.getData('text'); if (/\S\s*\n\s*\S/.test(t) && !s.many) { e.preventDefault(); s.type([s.text, t].filter(Boolean).join('\n')) } } }
  useEffect(() => { if (s.many) field.current?.focus() }, [s.many])
  return (
    <dialog id="find" ref={box} aria-label="Add or find" onCancel={e => { if (e.target !== box.current) return; e.preventDefault(); onClose() }} onMouseDown={e => { if (e.target === box.current) onClose() }}>
      <button type="button" className="icon-btn find-close" aria-label="Close" onClick={onClose}><X size={22} aria-hidden="true" /></button>
      <div className="find">
        <label className="vh" htmlFor="q">Add or find anything</label>
        {s.many ? <textarea {...props} className="q-many" rows={Math.min(9, s.text.split('\n').length + 1)} />
          : <input {...props} type="text" enterKeyHint="done" autoCapitalize="sentences" role="combobox" aria-expanded="true" aria-controls="q-list" aria-autocomplete="list" aria-activedescendant={rows.length ? `q-${at}` : undefined} />}
        {s.error && <p className="form-error" role="alert">{s.error}</p>}
        {reply ? <Answer said={reply} onGo={path => { s.type(''); onClose(); navigate(path) }} /> : <>
          {left !== null && <p className="peek">{formatDate(day!.iso, { weekday: 'long', month: 'long', day: 'numeric' })}: {left >= 0 ? `${minutesLabel(left)} stays free after this` : `${minutesLabel(-left)} more than the day can hold`}.</p>}
          <div className="find-list" id="q-list" ref={list} role={s.many ? 'group' : 'listbox'} aria-label={typed ? 'What you can do with this' : 'Go to'}>
            {rows.map((r, i) => { const x = says(r), key = typeof r === 'string' ? r : `${r.kind}${r.id}`
              return s.many ? <button key={key} type="button" className="find-row" disabled={s.busy} onClick={() => choose(i)}><span className="find-title">{x.title}</span><span className="find-sub">{x.sub}</span></button>
                : <div key={key} id={`q-${i}`} role="option" aria-selected={i === at} className={`find-row ${typeof r !== 'string' && r.faded ? 'faded' : ''}`} onMouseDown={e => e.preventDefault()} onClick={() => choose(i)}>
                  <span className="find-title">{r === 'add' ? <><b>Add</b>{x.title.slice(3)}</> : x.title}</span><span className="find-sub">{x.sub}</span></div> })}
          </div>
          {!question && <Reading s={s} />}
          {typed && !s.many && !question && <button type="button" className="text" onClick={s.details}>More details</button>}
          <p className="find-help">{!typed ? <>Type it as you would say it: “Lab quiz fri 2h” or “spent 150 lunch”. Paste several lines or a class schedule to add them at once. You can also ask: “What should I do now?”</>
            : s.many ? 'Each line becomes one item. Press the button when it looks right.' : matchMedia('(hover: none)').matches ? 'Press the line you want.' : 'Enter does the highlighted line. Up and Down choose another.'}</p>
        </>}
      </div>
      <div ref={toasts} />
    </dialog>
  )
}
function Answer({ said, onGo }: { said: Said; onGo: (path: string) => void }) {
  return (
    <section className="answer" aria-live="polite" aria-label="Answer">
      <h2>{said.head}</h2>
      {said.lines.length > 0 && <Lines lines={said.lines} onGo={onGo} />}
      {said.source && <p className="hint small">{said.source}</p>}
    </section>
  )
}
