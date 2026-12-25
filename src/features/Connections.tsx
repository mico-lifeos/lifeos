// The daily briefing and the outside sources: what is connected, how fresh it is, what LifeOS keeps of it, and everything that can be paused, corrected or taken away again.
import { useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { navigate, useRoute } from '../app/router'
import { useServer } from '../app/sources'
import { useWorld } from '../app/world'
import { useBackend, useSaveSettings, useSettings, useWrite } from '../data/store'
import { clock, diffDays, glue, hhmm, minutesOf } from '../domain/dates'
import { LIST, SOURCE, classKey, health, listSeen, outcome, readList, reconcile, stateId, type Pasted } from '../domain/sources'
import type { BriefSettings, SourceContainer, SourceItem, SourceState } from '../domain/types'
import { many, words } from '../domain/words'
import { usePlatform, type Service } from '../platform'
import { Card, Dialog, Field, TimeField, ask } from '../ui/ui'
import { toast } from '../ui/toast'
import { useTaskActions } from './actions'
import { madeAt } from './Briefing'

const whole = (t: string) => /^\d\d:\d\d$/.test(t)

export function BriefingSettings() {
  const { v, brief } = useWorld(), S = useSettings().brief, save = useSaveSettings(), store = (patch: Partial<BriefSettings>) => void save({ brief: { ...S, ...patch } })
  const [at, setAt] = useState<string | null>(null), [quiet, setQuiet] = useState<[string, string] | null>(null), hours = quiet ?? (S.quiet ? [hhmm(S.quiet[0]), hhmm(S.quiet[1])] : ['22:00', '06:00'])
  const served = brief.rows.some(b => b.made_by === 'schedule' && diffDays(b.day, v.D0) < 3) // seen working, not only switched on
  const keepQuiet = () => { if (quiet && quiet.every(whole)) { store({ quiet: [minutesOf(quiet[0]), minutesOf(quiet[1])] }); setQuiet(null) } }
  return (
    <Card title={S.on ? `Your briefing is made every day from ${glue(clock(S.at))} on.` : 'The daily briefing is switched off.'} actions={<button type="button" className="btn" onClick={() => navigate('/today?brief=1')}>Open today’s</button>}>
      <p>What today holds, what is due, what changed and where to start, in about a minute of reading. {served ? 'The server makes it within a few minutes after that time, also when LifeOS is closed.' : 'It is made when you first open LifeOS after that time. Making it while LifeOS is closed needs the server part, which is not switched on.'}</p>
      <div className="checks">
        <label className="check"><input type="checkbox" checked={S.on} onChange={e => store({ on: e.target.checked })} />Make it every day</label>
        <label className="check"><input type="checkbox" checked={S.notify} disabled={!S.on} onChange={e => store({ notify: e.target.checked })} />Tell me on this device when it is ready</label>
        <label className="check"><input type="checkbox" checked={!!S.quiet} onChange={e => { setQuiet(null); store({ quiet: e.target.checked ? [22 * 60, 6 * 60] : null }) }} />Keep quiet hours, without any note on the device</label>
      </div>
      <div className="form-grid">
        <Field label="From this time on"><TimeField className="input" value={at ?? hhmm(S.at)} onChange={setAt} onLeave={() => { if (at && whole(at)) store({ at: minutesOf(at) }); setAt(null) }} /></Field>
        {S.quiet && <Field label="Quiet from"><TimeField className="input" value={hours[0]} onChange={x => setQuiet([x, hours[1]])} onLeave={keepQuiet} /></Field>}
        {S.quiet && <Field label="Quiet until"><TimeField className="input" value={hours[1]} onChange={x => setQuiet([hours[0], x])} onLeave={keepQuiet} /></Field>}
      </div>
      {brief.rows.length > 0 && <details><summary>The last {brief.rows.length === 1 ? 'run' : `${words(Math.min(7, brief.rows.length)).toLowerCase()} runs`}</summary><ul className="lines">{brief.rows.slice(0, 7).map(b => <li key={b.id}><button type="button" className="linkish" onClick={() => navigate(`/today?brief=${b.day}`)}><b>{v.dayName(b.day)}</b></button><span>{b.state === 'ready' ? 'complete' : b.state === 'partial' ? 'made, a source was missing' : b.state === 'failed' ? 'did not work' : 'being made'}</span>
        <p>{b.made_at ? `Made ${madeAt(b, v.tz)}` : b.error ?? ''}</p></li>)}</ul></details>}
    </Card>
  )
}

/** What came back with the owner from Google's page. */
const CAME: Record<string, string> = {
  google_calendar: 'Google Calendar is connected.', google_classroom: 'Google Classroom is connected.',
  refused: 'Google did not allow it. Either you said no there, or your school does not let other apps read its accounts. Nothing was kept.',
  late: 'That question to Google was too old or already answered. Start again.', failed: 'The sign-in did not work, and nothing was kept. Try again in a few minutes.',
}
export function Sources() {
  const { external } = useWorld(), { calendar, surface } = usePlatform(), { google } = useServer(true), came = useRoute().query.get('connected') ?? '', actions = useTaskActions(), [pasting, setPasting] = useState(false), [joining, setJoining] = useState<Service | null>(null), { states, rows } = external
  const hidden = rows.filter(r => r.hidden && !r.gone_at), mine = calendar && stateId('google_calendar', calendar.account), missing = calendar && !states.some(s => s.id === mine), good = external.trouble ? external.trouble.text : null
  const live = states.filter(s => s.source !== 'classroom_list' && s.containers.some(c => c.on)), known = (['google_calendar', 'google_classroom'] as const).filter(x => states.some(s => s.source === x)), room = known.includes('google_classroom')
  const join = (x: Service) => <button type="button" className="btn" onClick={() => setJoining(x)}>Connect {SOURCE[x]}</button>
  return (
    <Card title={good ?? (live.length ? `LifeOS reads ${live.map(s => SOURCE[s.source]).filter((x, i, a) => a.indexOf(x) === i).join(' and ')}.` : states.length ? 'Your Classroom list is the only outside source.' : 'No outside calendar is connected.')}
      actions={external.check && <button type="button" className="btn" disabled={external.checking} onClick={() => void external.check!()}>{external.checking ? 'Checking' : 'Check now'}</button>}>
      <p>LifeOS only reads. Of what it finds it keeps the title, times, place, link and status, so that it can say what is new and still knows your day when Google does not answer. It never keeps descriptions, guests, files or grades.</p>
      {CAME[came] && <p className={came in SOURCE ? 'note' : 'note warn'} role="status">{CAME[came]}</p>}
      {states.map(s => <Source key={s.id} s={s} onPaste={() => setPasting(true)} />)}
      {missing && <Choose />}
      {!calendar && !google && !live.length && <p className="hint">{surface === 'claude' ? 'Claude offers no Google Calendar here at the moment.' : 'Google Calendar and Classroom are not connected on the website. That needs the server part of LifeOS, which is not switched on. Inside Claude, LifeOS can read Google Calendar through your own connection.'}</p>}
      {google && !missing && !known.includes('google_calendar') && <div className="source"><h3>Google Calendar</h3><p className="hint">Not connected. LifeOS can read it with your permission, also while it is closed.</p>{join('google_calendar')}</div>}
      {!states.some(s => s.source === 'classroom_list') && !states.some(s => s.source === 'google_classroom' && s.ok_at) && <div className="source"><h3>Google Classroom</h3><p className="hint">{google && !room ? 'Not connected. LifeOS can read your classes and coursework with your permission, if your school allows it. ' : 'Not connected. '}You can copy the list from Classroom’s To-do page and paste it here. It is then as old as your last paste.</p><div className="row">{google && !room && join('google_classroom')}<button type="button" className="btn" onClick={() => setPasting(true)}>Paste a Classroom list</button></div></div>}
      {google && known.length > 0 && <div className="row">{known.map(x => <button key={x} type="button" className="text" onClick={() => setJoining(x)}>Connect another {x === 'google_calendar' ? 'calendar' : 'Classroom'} account</button>)}</div>}
      {hidden.length > 0 && <details><summary>{words(hidden.length)} hidden</summary><ul className="lines">{hidden.map(r => <li key={r.id}><b>{r.title}</b><button type="button" className="text" onClick={() => void actions.hide(r, false)}>Show again<span className="vh"> {r.title}</span></button></li>)}</ul></details>}
      {pasting && <PasteList onClose={() => setPasting(false)} />}
      {joining && <Join source={joining} taken={states.filter(s => s.source === joining).map(s => s.account)} onClose={() => setJoining(null)} />}
    </Card>
  )
}

const ASKS: Record<Service, string> = {
  google_calendar: 'On the next page Google asks whether LifeOS may see your calendars and their events. That is all it asks for: LifeOS cannot add, move or delete anything there.',
  google_classroom: 'On the next page Google asks whether LifeOS may see your classes and your own coursework. That is all it asks for: LifeOS cannot hand in, comment on or change anything there.',
}
/** Before Google's own page: what it will ask, and a name for the account, so that a private and a school account stay apart. */
function Join({ source, taken, onClose }: { source: Service; taken: string[]; onClose: () => void }) {
  const { google } = usePlatform(), qc = useQueryClient(), usual = source === 'google_calendar' ? 'Personal' : 'School', [name, setName] = useState(taken.includes(usual) ? '' : usual), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const wrong = name.includes('@') ? 'Use a short name, not the address.' : taken.includes(name.trim()) ? 'You already use this name for another account.' : ''
  async function go() {
    setBusy(true); setError('')
    try { await google!.connect(source, name.trim()); await Promise.all(['source_items', 'source_state'].map(t => qc.invalidateQueries({ queryKey: ['table', t] }))); onClose() } catch (e) { setBusy(false); setError(e instanceof Error ? e.message : 'It did not work. Try again.') }
  }
  return (
    <Dialog open small onClose={onClose} title={`Connect ${SOURCE[source]}`} footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={busy || !name.trim() || !!wrong} onClick={() => void go()}>{busy ? 'Opening Google' : 'Go on to Google'}</button></>}>
      {error && <p className="form-error" role="alert">{error}</p>}
      <p>{ASKS[source]}</p>
      <Field label="Name for this account" hint="So that you can tell two accounts apart." error={wrong}><input className="input" data-focus value={name} maxLength={60} autoComplete="off" placeholder="like School" onChange={e => setName(e.target.value)} /></Field>
    </Dialog>
  )
}

function Source({ s, onPaste }: { s: SourceState; onPaste: () => void }) {
  const { v, external } = useWorld(), { calendar, google } = usePlatform(), [busy, setBusy] = useState(false), write = useWrite(), h = health(s, v.now, v.tz, external.states.filter(x => x.source === s.source).length > 1), own = calendar && s.id === stateId('google_calendar', calendar.account), work = s.source !== 'google_calendar', count = external.rows.filter(r => r.source === s.source && r.account === s.account).length
  const keep = (containers: SourceContainer[]) => write.update('source_state', s.id, { containers }, { force: true }), set = (id: string, patch: Partial<SourceContainer>) => void keep(s.containers.map(c => (c.id === id ? { ...c, ...patch } : c)))
  const source = s.source === 'classroom_list' || own ? null : s.source, failed = (e: unknown) => toast({ tone: 'error', message: e instanceof Error ? e.message : 'It did not work. Nothing was changed.' })
  async function drop() {
    const kept = `deletes the ${many(count, 'item')} it kept from there`
    if (!await ask({ title: `Remove ${h.name}?`, body: `${source && google ? `LifeOS ends its access at Google and ${kept}. Your ${work ? 'classes' : 'calendar'} there stay as they are.` : `LifeOS ${kept}. Nothing changes at Google.`} Tasks you made from them stay.`, confirm: 'Remove', danger: true })) return
    let end = { ended: true, shared: false }
    if (source && google) try { end = await google.disconnect(source, s.account) } catch (e) { return void failed(e) }
    const ids = external.rows.filter(r => r.source === s.source && r.account === s.account).map(r => r.id)
    if ((!ids.length || await write.remove('source_items', ids)) && await write.remove('source_state', [s.id])) toast(end.ended ? { message: `${h.name} is no longer in LifeOS` }
      : end.shared ? { message: `${h.name} is no longer in LifeOS. The access at Google stays, because ${SOURCE[work ? 'google_calendar' : 'google_classroom']} uses the same account.`, duration: 9000 }
        : { message: `${h.name} is no longer in LifeOS, but Google did not confirm the end of the access. You can end it in your Google account.`, duration: 15_000, action: { label: 'Open it', run: () => void window.open('https://myaccount.google.com/connections', '_blank', 'noopener') } })
  }
  return (
    <div className="source"><h3>{h.name}</h3><p className={h.act || (!h.sure && s.enabled && work) ? 'note' : 'hint'}>{h.text}</p>
      {own ? <Choose chosen={s} /> : s.containers.length > 0 && <ul className="classes">{s.containers.map(c => <li key={c.id}><label className="check"><input type="checkbox" checked={c.on} onChange={e => set(c.id, { on: e.target.checked })} />{c.name}</label>
        {work && <select className="select" aria-label={`Subject of ${c.name}`} value={c.subject_id ?? ''} onChange={e => set(c.id, { subject_id: e.target.value || null })}><option value="">No subject</option>{v.subjects.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</li>)}</ul>}
      <div className="row">{source && google && h.act === 'sign in' && <button type="button" className="btn" disabled={busy} onClick={() => { setBusy(true); void google.connect(source, s.account).then(() => external.check?.(), failed).finally(() => setBusy(false)) }}>{busy ? 'Opening Google' : 'Sign in again'}<span className="vh"> to {h.name}</span></button>}
        {s.source === 'classroom_list' && <button type="button" className="btn" onClick={onPaste}>Paste a newer list</button>}
        <button type="button" className="text" onClick={() => void write.update('source_state', s.id, { enabled: !s.enabled }, { force: true })}>{s.enabled ? 'Pause' : 'Go on'}<span className="vh"> {h.name}</span></button>
        <button type="button" className="text quiet" onClick={() => void drop()}>Remove<span className="vh"> {h.name}</span></button></div>
    </div>
  )
}

/** The calendars this device can read itself. Asking for their names is what brings up Claude's own question, so it waits for a press. */
function Choose({ chosen }: { chosen?: SourceState }) {
  const { calendar } = usePlatform(), write = useWrite(), [list, setList] = useState<{ id: string; name: string }[] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const all = useMemo(() => { const known = chosen?.containers ?? []; return list ? [...list.map(c => ({ on: false, subject_id: null, ...known.find(k => k.id === c.id), ...c })), ...known.filter(k => !list.some(c => c.id === k.id))] : known }, [list, chosen])
  async function look() {
    setBusy(true); setError('')
    try { setList(await calendar!.calendars()) } catch (e) { setError(e instanceof Error ? e.message : 'Google Calendar did not answer.') }
    setBusy(false)
  }
  const pick = (id: string, on: boolean) => { const containers = all.map(c => (c.id === id ? { ...c, on } : c))
    if (chosen) void write.update('source_state', chosen.id, { containers }, { force: true })
    else void write.insert('source_state', [{ id: stateId('google_calendar', calendar!.account), source: 'google_calendar', account: calendar!.account, containers }]) }
  return <div className={chosen ? 'choose' : 'source'}>{!chosen && <><h3>Google Calendar</h3><p className="hint">Claude can read it for LifeOS. It asks you first.</p></>}
    {error && <p className="note warn" role="alert">{error}</p>}
    {all.length > 0 && <ul className="classes">{all.map(c => <li key={c.id}><label className="check"><input type="checkbox" checked={c.on} onChange={e => pick(c.id, e.target.checked)} />{c.name}</label></li>)}</ul>}
    {list ? !list.length && <p className="hint">Google Calendar listed no calendars.</p> : <button type="button" className="btn" disabled={busy} onClick={() => void look()}>{busy ? 'Asking' : chosen ? 'Choose other calendars' : 'Choose calendars'}</button>}</div>
}

/** Coursework copied out of Classroom by hand. Nothing is saved before it was looked over here. */
function PasteList({ onClose }: { onClose: () => void }) {
  const { v, external } = useWorld(), { D0, tz, db } = v, backend = useBackend(), qc = useQueryClient(), id = stateId('classroom_list', LIST), old = external.states.find(s => s.id === id)
  const [text, setText] = useState(''), [list, setList] = useState<Pasted[]>([]), [all, setAll] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const read = (t: string) => { setText(t); setList(readList(t, D0, db.subjects)) }, set = (n: number, patch: Partial<Pasted>) => setList(l => l.map((p, i) => (i === n ? { ...p, ...patch } : p)))
  const good = list.filter(p => p.title.trim()), undated = good.filter(p => !p.day).length, refresh = () => Promise.all(['source_items', 'source_state'].map(t => qc.invalidateQueries({ queryKey: ['table', t] })))
  async function save() {
    setBusy(true); setError('')
    try {
      const at = new Date().toISOString(), before = (await backend.list('source_items')).filter(x => x.source === 'classroom_list'), now = (await backend.list('source_state')).find(s => s.id === id) ?? null
      const names = new Map(good.map(p => [classKey(p), { id: classKey(p), name: p.course || db.subjects.find(s => s.id === p.subject_id)?.name || 'Without a class', on: true, subject_id: p.subject_id }])), known = now?.containers ?? []
      const containers: SourceContainer[] = [...known.map(c => (names.has(c.id) ? { ...c, on: true, subject_id: c.subject_id ?? names.get(c.id)!.subject_id } : c)), ...[...names.values()].filter(c => !known.some(k => k.id === c.id))], ids = containers.map(c => c.id)
      const { add, change } = reconcile(before, { at, tz, source: 'classroom_list', account: LIST, seen: listSeen(good, tz), complete: all ? ids : [], window: null, before: now?.cursors ?? {} })
      if (now) await backend.update('source_state', id, { containers, enabled: true })
      else await backend.insert('source_state', [{ id, source: 'classroom_list', account: LIST, containers }])
      if (add.length) await backend.insert('source_items', add)
      for (const c of change) await backend.update('source_items', c.id, c.patch)
      await backend.update('source_state', id, outcome({ containers, cursors: now?.cursors ?? {}, baseline_at: now?.baseline_at ?? null }, { at, complete: ids }))
      const back = async () => {
        if (add.length) await backend.remove('source_items', add.map(a => a.id))
        for (const c of change) { const was = before.find(x => x.id === c.id)!; await backend.update('source_items', c.id, Object.fromEntries(Object.keys(c.patch).map(k => [k, was[k as keyof SourceItem]]))) }
        if (now) { const { containers, enabled, status, ok_at, tried_at, error, baseline_at, cursors } = now; await backend.update('source_state', id, { containers, enabled, status, ok_at, tried_at, error, baseline_at, cursors }) } else await backend.remove('source_state', [id])
        await refresh()
      }
      await refresh()
      toast({ message: `${many(good.length, 'assignment')} from Classroom read`, action: { label: 'Undo', run: () => void back().catch(() => toast({ tone: 'error', message: 'Not everything could be put back. Paste the list again to repair it.' })) } })
      onClose()
    } catch (e) { setBusy(false); setError(`Not everything was saved: ${e instanceof Error ? e.message : e} Save again; what is already here is not added twice.`); void refresh() }
  }
  return (
    <Dialog open wide onClose={onClose} title="Paste a Classroom list" dirty={!!text.trim() && !busy} footer={<><button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={busy || !good.length} onClick={() => void save()}>{busy ? 'Saving' : good.length ? `Save ${many(good.length, 'assignment')}` : 'Save'}</button></>}>
      {error && <p className="form-error" role="alert">{error}</p>}
      <Field label="From the To-do page of Google Classroom" hint="Select the list there, copy it and paste it here. Each assignment needs its title; class and deadline are read when they stand next to it."><textarea className="textarea" data-focus rows={text ? 4 : 8} value={text} spellCheck={false} onChange={e => read(e.target.value)} placeholder={'like\nProblem set 4\nStructural Analysis\nTomorrow, 11:59 PM'} /></Field>
      {!!text.trim() && !list.length && <p className="note warn" role="status">No assignment could be read from this. Each one needs a line with its title.</p>}
      {list.length > 0 && <section><h3>{words(list.length)} {list.length === 1 ? 'assignment' : 'assignments'}. Check each one before you save.</h3>
        <ul className="pasted">{list.map((p, n) => <li key={n}>
          <input className="input" aria-label={`Title ${n + 1}`} value={p.title} maxLength={500} onChange={e => set(n, { title: e.target.value })} />
          <select className="select" aria-label={`Subject of ${p.title}`} value={p.subject_id ?? ''} onChange={e => set(n, { subject_id: e.target.value || null })}><option value="">{p.course ? `${p.course}, no subject` : 'No subject'}</option>{db.subjects.filter(s => !s.archived || s.id === p.subject_id).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          <input className="input" type="date" aria-label={`Deadline of ${p.title}`} value={p.day ?? ''} onChange={e => set(n, { day: e.target.value || null, ...(!e.target.value && { time: null }) })} />
          <TimeField className="input" label={`Time of ${p.title}`} value={p.time ?? ''} onChange={t => set(n, { time: whole(t) ? t : null })} />
          <label className="check"><input type="checkbox" checked={p.missing} onChange={e => set(n, { missing: e.target.checked })} />Missing</label>
          <button type="button" className="text quiet" onClick={() => setList(l => l.filter((_, i) => i !== n))}>Leave out<span className="vh"> {p.title}</span></button></li>)}</ul>
        {undated > 0 && <p className="hint">{words(undated)} {undated === 1 ? 'has' : 'have'} no deadline. Nothing was filled in.</p>}
        <label className="check"><input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} />This is everything Classroom shows, so what is not on it is gone there</label>
        <p className="hint">{old ? 'What you pasted before is compared with this, so nothing is added twice.' : 'What is on this first list counts as known, not as new.'} Your own tasks are not changed.</p></section>}
    </Dialog>
  )
}
