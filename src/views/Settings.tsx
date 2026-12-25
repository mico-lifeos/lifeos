// Settings: how LifeOS looks, plans and connects, and where the records are. Everything saves as you leave a field.
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { goTo, usePart } from '../app/motion'
import { setQuery, useRoute } from '../app/router'
import { useSignOut } from '../app/Auth'
import { useBackend, useSaveSettings, useSettings, useTables, useWrite } from '../data/store'
import { ASSESSMENT_COLUMNS, EVENT_COLUMNS, TASK_COLUMNS, applyImport, exportAll, orphans, planImport, sectionName, toCSV, toICS, type ImportPlan } from '../data/portability'
import type { Damaged } from '../data/backend'
import { clock, glue, long, today } from '../domain/dates'
import { COLORS, PRIORITY_LABEL, TABLE_ORDER, type Category, type Color, type Priority, type TableName, type UserSettings } from '../domain/types'
import { many, words } from '../domain/words'
import { Changes } from '../features/Changes'
import { AppCode, LinkSettings } from '../features/LinkSettings'
import { LookSettings } from '../features/LookSettings'
import { saveBackup } from '../features/backup'
import { BriefingSettings, Sources } from '../features/Connections'
import { ClaudeSettings, DeviceSettings } from '../features/SurfaceSettings'
import { swatch } from '../features/TaskRow'
import { platform } from '../platform'
import { Card, Dialog, Field, Loading, Segmented, TimeField, ask } from '../ui/ui'
import { toast } from '../ui/toast'

const PARTS = [['look', 'Look'], ['planning', 'Planning'], ['categories', 'Categories'], ['connections', 'Connections'], ['device', 'This device'], ['data', 'Your data'], ['account', 'Account and privacy']] as const

export default function Settings() {
  const part = useRoute().query.get('part'), { data, ready } = useTables('categories')
  usePart(part, ready)
  if (!ready) return <div className="page"><Loading label="Loading settings" /></div>
  return (
    <div className="page wide settings">
      <nav aria-label="Parts of Settings">{PARTS.map(([id, name]) => <button key={id} type="button" className="text" aria-current={part === id || undefined} onClick={() => (part === id ? goTo(id) : setQuery({ part: id }))}>{name}</button>)}</nav>
      <div>
        <LookSettings />
        <Planning />
        <Categories categories={data.categories} />
        <div id="connections"><BriefingSettings /><Sources /><ClaudeSettings /><LinkSettings /><AppCode /><Changes hideEmpty /></div>
        <DeviceSettings />
        <Data />
        <DamagedRecords />
        <Account />
      </div>
    </div>
  )
}

const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/** One value that saves when you leave it. What does not fit stays as typed and says why; nothing is saved then. */
function Value({ label, hint, value, read, save, ...input }: { label: string; hint?: string; value: string; /** The change to save, or what is wrong. */ read: (text: string) => Partial<UserSettings> | string; save: (row: Partial<UserSettings>) => void } & Pick<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'min' | 'max' | 'step' | 'maxLength' | 'autoCapitalize' | 'inputMode'>) {
  const [err, setErr] = useState('')
  return <Field label={label} hint={hint} error={err}><input key={value} className="input" defaultValue={value} {...input} aria-invalid={!!err || undefined} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
    onBlur={e => { const text = e.target.value.trim(), row = text === value ? null : read(text); setErr(typeof row === 'string' ? row : ''); if (row && typeof row !== 'string') save(row) }} /></Field>
}

function Planning() {
  const S = useSettings(), store = useSaveSettings(), save = (row: Partial<UserSettings>) => void store(row)
  const zones = useMemo(() => { try { return Intl.supportedValuesOf('timeZone') } catch { return ['Asia/Manila', 'UTC'] } }, [])
  const [hours, setHours] = useState({ from: hhmm(S.plan_start), to: hhmm(S.plan_end) }), [err, setErr] = useState('')
  useEffect(() => setHours({ from: hhmm(S.plan_start), to: hhmm(S.plan_end) }), [S.plan_start, S.plan_end])
  const leave = () => {
    if (![hours.from, hours.to].every(t => /^\d\d:/.test(t))) return
    const plan_start = mins(hours.from), plan_end = mins(hours.to) || 1440
    if (plan_end <= plan_start) return setErr('The day must end after it starts.')
    setErr('')
    if (plan_start !== S.plan_start || plan_end !== S.plan_end) save({ plan_start, plan_end })
  }
  const pick = <K extends keyof UserSettings>(label: string, key: K, options: [UserSettings[K], string][], hint?: string) => <Field label={label} hint={hint}>
    <select className="select" value={String(S[key])} onChange={e => save({ [key]: options.find(o => String(o[0]) === e.target.value)![0] })}>{options.map(([v, name]) => <option key={name} value={String(v)}>{name}</option>)}</select></Field>
  return (
    <section id="planning">
      <h2>A full day is <b>{long(S.daily_limit)}</b> of work, between {glue(clock(S.plan_start))} and {glue(clock(S.plan_end))}.</h2>
      <div className="form-grid">
        <Field label="The day starts" error={err} hint="Free time and suggested times stay within these hours."><TimeField className="input" value={hours.from} onChange={from => setHours(h => ({ ...h, from }))} onLeave={leave} /></Field>
        <Field label="The day ends"><TimeField className="input" value={hours.to} onChange={to => setHours(h => ({ ...h, to }))} onLeave={leave} /></Field>
        <Value label="A full day of work, in hours" hint="A day counts as too full beyond this, or beyond the time that classes leave." type="number" inputMode="decimal" min={0.5} max={16} step={0.5} value={String(S.daily_limit / 60)} save={save}
          read={t => { const n = Math.round(Number(t) * 60); return n >= 30 && n <= 960 ? { daily_limit: n } : 'Write 0.5 to 16 hours.' }} />
        <Value label="Usual length of a task, in minutes" hint="Used for a task without its own estimate." type="number" inputMode="numeric" min={5} max={600} step={5} value={String(S.default_estimate)} save={save}
          read={t => { const n = Number(t); return Number.isInteger(n) && n >= 5 && n <= 600 ? { default_estimate: n } : 'Write 5 to 600 minutes.' }} />
        {pick('New tasks get', 'default_priority', ([4, 3, 2, 1, 0] as Priority[]).map(p => [p, p ? `${PRIORITY_LABEL[p]} priority` : 'No priority']))}
        {pick('The week starts on', 'week_start', [[1, 'Monday'], [0, 'Sunday'], [6, 'Saturday']])}
        {pick('The calendar opens with', 'default_calendar_view', [['day', 'The day'], ['week', 'The week'], ['month', 'The month'], ['agenda', 'The agenda']])}
        <Value label="Days between reviews of a topic" hint="For spaced review in Study, for example 1, 3, 7, 14, 30." value={S.review_ladder.join(', ')} save={save}
          read={t => { const l = t.split(/[,\s]+/).filter(Boolean).map(Number); return l.length && l.length <= 12 && l.every(n => Number.isInteger(n) && n >= 1 && n <= 3650) ? { review_ladder: l } : 'Write up to 12 whole numbers of days, for example 1, 3, 7, 14, 30.' }} />
        {pick('Time zone', 'timezone', (zones.includes(S.timezone) ? zones : [S.timezone, ...zones]).map(z => [z, z.replaceAll('_', ' ')]))}
        <Value label="Currency" hint="The three-letter code for Money." maxLength={3} autoCapitalize="characters" value={S.currency} save={save} read={t => (/^[A-Za-z]{3}$/.test(t) ? { currency: t.toUpperCase() } : 'Write a three-letter code, such as PHP.')} />
        <Value label="Your name" hint="Claude uses it when you ask it something." maxLength={80} value={S.display_name ?? ''} save={save} read={t => ({ display_name: t || null })} />
        <label className="check full"><input type="checkbox" checked={S.reminders_enabled} onChange={e => save({ reminders_enabled: e.target.checked })} />Remind me 15 minutes before a timed deadline or event, while LifeOS is open</label>
      </div>
    </section>
  )
}

function Categories({ categories }: { categories: Category[] }) {
  const write = useWrite(), [name, setName] = useState(''), [color, setColor] = useState<Color>('blue'), list = [...categories].sort((a, b) => a.sort_order - b.sort_order)
  const colors = COLORS.map(c => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)
  async function add(e: FormEvent) {
    e.preventDefault()
    if (name.trim() && await write.insert('categories', [{ name: name.trim().slice(0, 60), color, sort_order: list.length + 1 }])) setName('')
  }
  return (
    <section id="categories">
      <h2>{list.length ? <><b>{words(list.length)} {list.length === 1 ? 'category' : 'categories'}</b> for work that belongs to no subject or project.</> : 'No categories yet.'}</h2>
      <ul className="cats">{list.map(c => <li key={c.id}>{swatch(c.color)}
        <input key={c.name} className="input" aria-label={`Name of ${c.name}`} defaultValue={c.name} maxLength={60} onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()} onBlur={e => { const n = e.target.value.trim(); if (!n) e.target.value = c.name; else if (n !== c.name) void write.update('categories', c.id, { name: n }) }} />
        <select className="select" aria-label={`Color of ${c.name}`} value={c.color} onChange={e => void write.update('categories', c.id, { color: e.target.value as Color })}>{colors}</select>
        <button type="button" className="text" onClick={async () => { if (await ask({ title: `Delete ${c.name}?`, body: 'Its items stay, without a category.', confirm: 'Delete', danger: true })) await write.remove('categories', [c.id]) }}>Delete<span className="vh"> {c.name}</span></button></li>)}
        <li><form onSubmit={add}>{swatch(color)}<input className="input" placeholder="New category" aria-label="New category" maxLength={60} value={name} onChange={e => setName(e.target.value)} />
          <select className="select" aria-label="Color of the new category" value={color} onChange={e => setColor(e.target.value as Color)}>{colors}</select><button className="btn" disabled={!name.trim()}>Add</button></form></li></ul>
      <p className="hint">Subjects, class schedules and grading weights are in Study. Projects are under Tasks.</p>
    </section>
  )
}

function Data() {
  const backend = useBackend(), qc = useQueryClient(), { timezone: tz } = useSettings(), { data } = useTables('tasks', 'events', 'assessments')
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [newer, setNewer] = useState<'here' | 'file'>('here')
  const [existing, setExisting] = useState<Partial<Record<TableName, Record<string, unknown>[]>>>({})
  const [busy, setBusy] = useState(false)
  const d0 = today(tz), csv = (what: string, rows: unknown[], columns: string[]) => void platform().save(`lifeos-${what}-${d0}.csv`, toCSV(rows as never, columns as never), 'text/csv')

  async function exportJson() {
    setBusy(true); await saveBackup(backend, d0); setBusy(false)
  }
  async function pick(file: File | undefined) {
    if (!file) return
    if (file.size > 20 * 1024 * 1024) return toast({ tone: 'error', message: 'File is larger than 20 MB; not a LifeOS export.' })
    setBusy(true)
    try {
      const cur: typeof existing = {}
      for (const t of TABLE_ORDER) cur[t] = (await backend.list(t)) as unknown as Record<string, unknown>[]
      setExisting(cur)
      setNewer('here')
      setPlan(planImport(await file.text(), cur, mode))
    } catch (e) { toast({ tone: 'error', message: `Could not read current data: ${e instanceof Error ? e.message : e}` }) }
    finally { setBusy(false) }
  }
  async function apply() {
    if (!plan) return
    if (mode === 'replace' && !await ask({ title: 'Replace all LifeOS data?', body: 'Every current record is deleted, then the file is restored. A backup of the current data is saved first.', confirm: 'Replace everything', danger: true, typed: 'REPLACE' })) return
    setBusy(true)
    try {
      if (mode === 'replace' && !await platform().save(`lifeos-backup-before-restore-${d0}.json`, JSON.stringify(await exportAll(backend), null, 2), 'application/json')) {
        return toast({ tone: 'error', message: 'Nothing was replaced: the safety backup was not saved.' })
      }
      const n = await applyImport(backend, plan, mode, existing, newer === 'file' ? plan.differ : [])
      toast({ message: `Imported ${many(n, 'record')}.` })
      setPlan(null)
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e)
      toast({ tone: 'error', message: (e as { untouched?: boolean })?.untouched ? `Not imported. ${why}` : `Import stopped: ${why}. Records written before the error remain; re-run in merge mode to finish.`, duration: 0 })
    } finally { setBusy(false); qc.invalidateQueries() }
  }

  const sum = (k: 'valid' | 'existing' | 'invalid') => plan?.summary.reduce((s, r) => s + r[k], 0) ?? 0, fresh = sum('valid'), out = sum('invalid') ? `, ${sum('invalid')} left out` : ''
  const differ = plan?.differ ?? [], valid = fresh + (newer === 'file' ? differ.length : 0)
  return (
    <section id="data">
      <h2><b>One file</b> holds everything you keep here.</h2>
      <div className="do"><button type="button" className="slab" onClick={exportJson} disabled={busy}>Save a full backup</button>
        <button type="button" className="text" onClick={() => void platform().save(`lifeos-calendar-${d0}.ics`, toICS(data.events, data.tasks as never, tz), 'text/calendar')}>Calendar (ICS)</button>
        <button type="button" className="text" onClick={() => csv('tasks', data.tasks, TASK_COLUMNS)}>Tasks (CSV)</button><button type="button" className="text" onClick={() => csv('events', data.events, EVENT_COLUMNS)}>Events (CSV)</button><button type="button" className="text" onClick={() => csv('grades', data.assessments, ASSESSMENT_COLUMNS)}>Grades (CSV)</button></div>
      <div className="field restore" role="group" aria-label="Bring back a backup"><span>Bring back a backup</span>
        <div className="row"><Segmented label="How to bring it back" value={mode} onChange={m => { setMode(m); setPlan(null) }} options={[['merge', 'Add what is missing'], ['replace', 'Replace everything']]} />
          <label className="btn">Choose the file<input type="file" accept="application/json,.json" className="vh" onChange={e => { void pick(e.target.files?.[0]); e.target.value = '' }} /></label></div>
        <span className="hint">{mode === 'merge' ? 'Records that are not here yet are added. Where one is here but differs, you choose. Nothing changes before you confirm.' : 'Every current record is deleted first, then the file is brought back. A backup of the current records is saved before that.'}</span></div>
      <Dialog open={!!plan} onClose={() => setPlan(null)} title="Review import" wide footer={<>
        <button className="btn" onClick={() => setPlan(null)}>Cancel</button>
        <button className={`btn ${mode === 'replace' ? 'btn-danger' : 'btn-primary'}`} disabled={busy || !plan || (!valid && mode === 'merge')} onClick={apply}>
          {busy ? 'Importing…' : mode === 'replace' ? `Replace with ${many(valid, 'record')}` : `Import ${many(valid, 'record')}`}</button>
      </>}>
        {plan && <>
          {plan.summary.length > 0 && <p className="lead">{mode === 'replace' ? `${many(fresh, 'record')} will come back${out}.`
            : `${fresh ? `${many(fresh, 'record')} ${fresh === 1 ? 'is' : 'are'} new` : 'Nothing in this file is new'}. ${sum('existing')} already here${out}.`}</p>}
          {differ.length > 0 && <div className="note" style={{ display: 'grid', gap: 8 }}>
            <p><strong>{differ.length} record{differ.length === 1 ? '' : 's'} already here say{differ.length === 1 ? 's' : ''} something else in the file:</strong> {differ.slice(0, 5).map(d => `“${d.title.slice(0, 60)}” (${d.fields.slice(0, 3).map(f => f.replaceAll('_', ' ')).join(', ')})`).join('; ')}{differ.length > 5 && ` and ${differ.length - 5} more`}.</p>
            <Segmented label="Which version to keep" value={newer} onChange={setNewer} options={[['here', 'Keep what is here'], ['file', 'Use the file’s version']]} /></div>}
          {plan.errors.length > 0 && <div className="note warn" role="status">{plan.summary.length > 0 && <strong>Not everything can come back</strong>}<ul style={{ listStyle: 'disc', paddingLeft: 18 }}>{plan.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
          {mode === 'replace' && <p className="form-error">Replace deletes every current record before restoring. You will be asked to type REPLACE, and a backup of the current data downloads first.</p>}
          {plan.summary.length > 0 && <div className="table-wrap"><table className="data">
            <thead><tr><th>Section</th><th className="num wide-only">In the file</th><th className="num">To import</th><th className="num">Already here</th><th className="num">Left out</th></tr></thead>
            <tbody>{plan.summary.map(r => <tr key={r.table}><td>{sectionName(r.table)}</td><td className="num wide-only">{r.total}</td><td className="num">{r.valid}</td><td className="num">{r.existing}</td><td className="num">{r.invalid}</td></tr>)}</tbody>
          </table></div>}
        </>}
      </Dialog>
    </section>
  )
}

function DamagedRecords() {
  const backend = useBackend()
  const qc = useQueryClient()
  const [list, setList] = useState<Damaged[]>([])
  useEffect(() => { // only a full read finds them all: tables that no page has opened yet have not been checked
    let live = true
    if (backend.damaged) void Promise.all(TABLE_ORDER.map(async t => [t, await backend.list(t)] as const)).then(all => { if (live) setList([...backend.damaged!(), ...orphans(Object.fromEntries(all) as never)]) }, () => {})
    return () => { live = false }
  }, [backend])
  if (!list.length) return null
  async function remove() {
    if (!await ask({ title: `Delete ${list.length} damaged record${list.length === 1 ? '' : 's'}?`, body: 'They cannot be shown or repaired here. This cannot be undone, so save a backup first if you may want their text.', confirm: 'Delete', danger: true })) return
    for (const d of list) await backend.remove(d.table, [d.key])
    qc.invalidateQueries()
    setList([])
  }
  return (
    <Card title={`${many(list.length, 'record')} cannot be shown.`}>
      <p>They could not be read or belong to nothing. A backup keeps unreadable ones as they are, but cannot restore them. Everything else is unaffected.</p>
      <ul className="rows">{list.slice(0, 10).map(d => <li key={`${d.table}${d.key}`}><span>{sectionName(d.table)}{typeof (d.row.title ?? d.row.name) === 'string' && ` “${String(d.row.title ?? d.row.name).slice(0, 60)}”`}: {d.problem}</span></li>)}{list.length > 10 && <li>and {list.length - 10} more</li>}</ul>
      <button type="button" className="btn btn-danger" onClick={() => void remove()}>Delete them</button>
    </Card>
  )
}

function Account() {
  const backend = useBackend(), signOut = useSignOut(), [email, setEmail] = useState<string | null>(null), [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => { void backend.getSession().then(s => setEmail(s?.email ?? null)) }, [backend])
  async function change(e: FormEvent) {
    e.preventDefault()
    if (pw.length < 12) return setMsg({ ok: false, text: 'Use at least 12 characters.' })
    if (pw !== pw2) return setMsg({ ok: false, text: 'The passwords do not match.' })
    try { await backend.updatePassword(pw); setPw(''); setPw2(''); setMsg({ ok: true, text: 'Password changed.' }) }
    catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not change the password.' }) }
  }
  return (
    <section id="account">
      <h2>{backend.kind === 'memory' ? <>These records are <b>made up</b> and stay in this tab.</> : <><b>Only you</b> can read these records.</>}</h2>
      {backend.accounts && <form className="form-grid" onSubmit={change}>
        <p className="full signed"><span>Signed in as <b>{email ?? 'unknown'}</b></span><button type="button" className="text" onClick={signOut}>Sign out</button></p>
        {msg && <p className={`${msg.ok ? 'note' : 'form-error'} full`} role="status">{msg.text}</p>}
        <Field label="New password" hint="At least 12 characters."><input className="input" type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
        <Field label="The same again"><input className="input" type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} /></Field>
        <div className="full"><button className="btn" disabled={!pw}>Change password</button></div>
      </form>}
      <ul className="facts">
        {backend.kind === 'linked' ? <>
          <li>Your records are in the LifeOS website’s database, protected by row-level security. This artifact reads and writes them through the LifeOS connector and keeps no copy of new changes.</li>
          <li>Disconnect the connector in Claude at any time; the website keeps working.</li>
        </> : backend.kind === 'claude' ? <>
          <li>Your records are in this artifact’s private database, on Claude’s servers under your account. Its rules let only you, the owner, read or change them, even if the page were shared.</li>
          <li>Deleting the artifact deletes these records. Keep a backup.</li>
          <li>This is separate from the LifeOS website. Move records between them with a backup file: what is already there is skipped.</li>
          <li>This device keeps its look, the calendars you picked and text you typed that is not saved yet.</li>
        </> : backend.kind === 'memory' ? <>
          <li>Everything here is invented. Nothing is sent anywhere, and closing the tab removes what you changed.</li>
          <li>This device keeps only its look.</li>
        </> : <><li>Your records are in your private database, protected by row-level security. Only the one authorized account can read or change them.</li>
          <li>Nobody else can register. The app’s code is public; your data is not.</li>
          <li>This device keeps only its look and, for the current tab, text you typed that is not saved yet. Your records are not stored offline.</li>
          <li>Signing out clears every record from this browser tab.</li></>}
        {backend.kind !== 'memory' && <li>A backup file holds your personal data. Keep it private.</li>}
      </ul>
      <p className="hint">LifeOS {__APP_VERSION__}. {{ memory: 'Sample data, not saved.', supabase: 'Synced database.', claude: 'Private Claude storage, synced between your devices.', linked: 'Synced database, through Claude.' }[backend.kind]}</p>
    </section>
  )
}
