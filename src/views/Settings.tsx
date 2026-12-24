import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Download, Trash2, Upload } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useBackend, useSaveSettings, useSettings, useTables, useWrite } from '../data/store'
import { storedLook } from '../app/prefs'
import { platform } from '../platform'
import { AppearanceSettings } from '../features/AppearanceSettings'
import { CalendarSettings, ClaudeSettings, DeviceSettings } from '../features/SurfaceSettings'
import { Changes } from '../features/Changes'
import { AppCode, LinkSettings } from '../features/LinkSettings'
import { useSignOut } from '../app/Auth'
import { today } from '../domain/dates'
import { COLORS, PRIORITY_LABEL, TABLE_ORDER, type Color, type Priority, type TableName, type UserSettings } from '../domain/types'
import { ASSESSMENT_COLUMNS, EVENT_COLUMNS, TASK_COLUMNS, applyImport, backupMessage, exportAll, orphans, planImport, toCSV, toICS, type ImportPlan } from '../data/portability'
import type { Damaged } from '../data/backend'
import { Card, Dialog, Field, Loading, PageHead, Segmented, ask } from '../ui/ui'
import { toast } from '../ui/toast'

export default function Settings() {
  const settings = useSettings()
  const save_ = useSaveSettings()
  const backend = useBackend()
  const signOut = useSignOut()
  const { data, ready } = useTables('categories', 'tasks', 'events', 'assessments')
  const zones = useMemo(() => { try { return Intl.supportedValuesOf('timeZone') } catch { return ['Asia/Manila', 'UTC'] } }, [])
  const init = useMemo(() => ({ ...settings, ladder: settings.review_ladder.join(', '), from: hhmm(settings.plan_start), to: hhmm(settings.plan_end), estimate: String(settings.default_estimate), full: String(settings.daily_limit / 60) }), [settings.updated_at]) // eslint-disable-line react-hooks/exhaustive-deps
  const [f, setF] = useState(init)
  const [err, setErr] = useState('')
  const [email, setEmail] = useState<string | null>(null)
  useEffect(() => setF(init), [init])
  useEffect(() => { backend.getSession().then(s => setEmail(s?.email ?? null)) }, [backend])
  if (!ready) return <Loading label="Loading settings" />

  async function save(e: FormEvent) {
    e.preventDefault()
    const ladder = f.ladder.split(/[,\s]+/).filter(Boolean).map(Number)
    if (!ladder.length || ladder.some(n => !Number.isInteger(n) || n < 1 || n > 3650) || ladder.length > 12) return setErr('Review intervals: up to 12 whole numbers of days, e.g. 1, 3, 7, 14, 30.')
    const plan_start = mins(f.from), plan_end = f.to === '00:00' ? 1440 : mins(f.to), default_estimate = Number(f.estimate)
    if (!(plan_end > plan_start)) return setErr('Planning hours must end after they start.')
    if (!Number.isInteger(default_estimate) || default_estimate < 5 || default_estimate > 600) return setErr('The usual task length must be 5 to 600 minutes.')
    const daily_limit = Math.round(Number(f.full) * 60), currency = f.currency.trim().toUpperCase()
    if (!(daily_limit >= 30 && daily_limit <= 960)) return setErr('A full day of work must be 0.5 to 16 hours.')
    if (!/^[A-Z]{3}$/.test(currency)) return setErr('The currency is a three-letter code, such as PHP.')
    const row: Partial<UserSettings> = { plan_start, plan_end, default_estimate, daily_limit, currency, display_name: f.display_name?.trim() || null, timezone: f.timezone, week_start: f.week_start, appearance: storedLook().appearance, // synced copy of this device's appearance
      default_calendar_view: f.default_calendar_view, default_priority: f.default_priority, review_ladder: ladder, reminders_enabled: f.reminders_enabled }
    setErr('')
    if (await save_(row)) toast({ message: 'Settings saved' })
  }

  return (
    <>
      <PageHead title="Settings" />
      <AppearanceSettings />
      <div className="grid-2">
        <div className="stack">
          <Card title="Preferences">
            <form className="form-grid" onSubmit={save} noValidate>
              {err && <p className="form-error full" role="alert">{err}</p>}
              <Field label="Display name" hint="Used by Claude when you ask it something."><input className="input" value={f.display_name ?? ''} onChange={e => setF({ ...f, display_name: e.target.value })} /></Field>
              <Field label="Time zone"><select className="select" value={f.timezone} onChange={e => setF({ ...f, timezone: e.target.value })}>{zones.map(z => <option key={z}>{z}</option>)}</select></Field>
              <Field label="Week starts on"><select className="select" value={f.week_start} onChange={e => setF({ ...f, week_start: Number(e.target.value) as 0 | 1 | 6 })}>
                <option value={1}>Monday</option><option value={0}>Sunday</option><option value={6}>Saturday</option></select></Field>
              <Field label="Default calendar view"><select className="select" value={f.default_calendar_view} onChange={e => setF({ ...f, default_calendar_view: e.target.value as UserSettings['default_calendar_view'] })}>
                <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="agenda">Agenda</option></select></Field>
              <Field label="Default task priority"><select className="select" value={f.default_priority} onChange={e => setF({ ...f, default_priority: Number(e.target.value) as Priority })}>
                {([4, 3, 2, 1, 0] as Priority[]).map(p => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}</select></Field>
              <Field label="Planning hours start" hint="Suggested times and free time stay within these hours."><input className="input" type="time" step={300} value={f.from} onChange={e => setF({ ...f, from: e.target.value })} /></Field>
              <Field label="Planning hours end"><input className="input" type="time" step={300} value={f.to} onChange={e => setF({ ...f, to: e.target.value })} /></Field>
              <Field label="Usual task length (minutes)" hint="Assumed when a task has no estimate."><input className="input" type="number" min={5} max={600} step={5} value={f.estimate} onChange={e => setF({ ...f, estimate: e.target.value })} /></Field>
              <Field label="A full day of work (hours)" hint="Ahead marks a day as over when its work passes this, or the free time that classes leave."><input className="input" type="number" min={0.5} max={16} step={0.5} value={f.full} onChange={e => setF({ ...f, full: e.target.value })} /></Field>
              <Field label="Currency" hint="Three-letter code for the Money page."><input className="input" maxLength={3} autoCapitalize="characters" value={f.currency} onChange={e => setF({ ...f, currency: e.target.value })} /></Field>
              <Field label="Study review intervals (days)" hint="Used for spaced review of study topics."><input className="input" value={f.ladder} onChange={e => setF({ ...f, ladder: e.target.value })} /></Field>
              <label className="check full"><input type="checkbox" checked={f.reminders_enabled} onChange={e => setF({ ...f, reminders_enabled: e.target.checked })} />
                Reminders: a notice 15 minutes before timed deadlines and events while LifeOS is open</label>
              <button className="btn btn-primary" style={{ justifySelf: 'start' }}>Save preferences</button>
            </form>
          </Card>
          <Categories categories={data.categories} />
          <Card title="Academic configuration">
            <p className="small muted" style={{ marginBottom: 10 }}>Terms, subjects, class schedules and grading weights are managed in Study.</p>
            <a className="btn" href="#/academics">Open Study</a>
          </Card>
        </div>
        <div className="stack">
          <DataCard data={data} tz={settings.timezone} />
          <DamagedRecords />
          <LinkSettings />
          <AppCode />
          {backend.kind !== 'claude' && <Changes hideEmpty />}
          <ClaudeSettings />
          <CalendarSettings />
          <DeviceSettings />
          {backend.accounts && <Account email={email} onSignOut={signOut} />}
          <Card title="Privacy and security">
            <ul className="small" style={{ display: 'grid', gap: 6, listStyle: 'disc', paddingLeft: 18 }}>
              {backend.kind === 'linked' ? <>
                <li>Your records are on the LifeOS website’s database, protected by row-level security. This artifact reads and writes them through the LifeOS connector and keeps no copy of new changes.</li>
                <li>Disconnect the connector in Claude at any time; the website keeps working.</li>
              </> : backend.kind === 'claude' ? <>
                <li>Your records are stored in this artifact’s private database, on Claude’s servers under your account. Its rules let only you, the owner, read or change them, even if the page were shared.</li>
                <li>Deleting the artifact deletes these records. Keep a backup.</li>
                <li>This is separate from the LifeOS website. Move records between them with a JSON backup: import skips what is already there.</li>
                <li>This device keeps display preferences, the calendars you picked and text you typed into the add bar but did not send.</li>
              </> : <><li>Your records are stored in your private database and protected by row-level security. Only the one authorized account can read or change them.</li>
              <li>Public registration is disabled on the server. The app code is public; your data is not.</li>
              <li>This device keeps only display preferences (theme, appearance, motion, density) and, for the current tab, text you typed into the add bar but did not send. Your records are not stored offline.</li>
              <li>Signing out clears all cached records from this browser tab.</li></>}
              <li>Exports contain your personal data. Store them privately.</li>
            </ul>
          </Card>
          <Card title="About">
            <dl className="kv"><dt>Version</dt><dd>{__APP_VERSION__}</dd><dt>Data</dt><dd>{{ memory: 'Sample data (not saved)', supabase: 'Synced database', claude: 'Private Claude storage, synced between your devices', linked: 'Synced database, through Claude' }[backend.kind]}</dd></dl>
          </Card>
        </div>
      </div>
    </>
  )
}

const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

function Categories({ categories }: { categories: { id: string; name: string; color: Color; sort_order: number }[] }) {
  const write = useWrite()
  const [name, setName] = useState('')
  const [color, setColor] = useState<Color>('blue')
  const list = [...categories].sort((a, b) => a.sort_order - b.sort_order)
  async function add(e: FormEvent) {
    e.preventDefault()
    if (name.trim() && await write.insert('categories', [{ name: name.trim().slice(0, 60), color, sort_order: list.length + 1 }])) setName('')
  }
  return (
    <Card title="Categories" count={list.length}>
      <ul className="list">
        {list.map(c => (
          <li key={c.id} className="task" style={{ gridTemplateColumns: 'auto 1fr auto auto', alignItems: 'center' }}>
            <span className="dot" style={{ color: `var(--${c.color})` }} aria-hidden="true" />
            <input className="input" aria-label={`Rename ${c.name}`} defaultValue={c.name} onBlur={e => e.target.value.trim() && e.target.value !== c.name && write.update('categories', c.id, { name: e.target.value.trim() })} />
            <select className="select" aria-label={`Color of ${c.name}`} style={{ width: 'auto' }} value={c.color} onChange={e => write.update('categories', c.id, { color: e.target.value as Color })}>
              {COLORS.map(x => <option key={x}>{x}</option>)}</select>
            <button className="icon-btn sm" aria-label={`Delete category ${c.name}`} onClick={async () => { if (await ask({ title: `Delete ${c.name}?`, body: 'Its items stay, without a category.', confirm: 'Delete', danger: true })) await write.remove('categories', [c.id]) }}><Trash2 size={15} /></button>
          </li>
        ))}
      </ul>
      <form className="quick-add" style={{ marginTop: 8 }} onSubmit={add}>
        <input className="input" placeholder="New category" aria-label="New category" value={name} onChange={e => setName(e.target.value)} />
        <select className="select" aria-label="Color" style={{ width: 'auto' }} value={color} onChange={e => setColor(e.target.value as Color)}>{COLORS.map(x => <option key={x}>{x}</option>)}</select>
        <button className="btn" disabled={!name.trim()}>Add</button>
      </form>
    </Card>
  )
}

function DataCard({ data, tz }: { data: { tasks: never[] | import('../domain/types').Task[]; events: import('../domain/types').CalendarEvent[]; assessments: import('../domain/types').Assessment[] }; tz: string }) {
  const backend = useBackend()
  const qc = useQueryClient()
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [newer, setNewer] = useState<'here' | 'file'>('here')
  const [existing, setExisting] = useState<Partial<Record<TableName, Record<string, unknown>[]>>>({})
  const [busy, setBusy] = useState(false)
  const d0 = today(tz)

  async function exportJson() {
    setBusy(true)
    try { const all = await exportAll(backend); if (await platform().save(`lifeos-export-${d0}.json`, JSON.stringify(all, null, 2), 'application/json')) toast({ message: backupMessage(all), tone: all.damaged ? 'error' : 'info', duration: all.damaged ? 0 : undefined }) }
    catch (e) { toast({ tone: 'error', message: `Export failed: ${e instanceof Error ? e.message : e}` }) }
    finally { setBusy(false) }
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
      toast({ message: `Imported ${n} records.` })
      setPlan(null)
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e)
      toast({ tone: 'error', message: (e as { untouched?: boolean })?.untouched ? `Not imported. ${why}` : `Import stopped: ${why}. Records written before the error remain; re-run in merge mode to finish.`, duration: 0 })
    } finally { setBusy(false); qc.invalidateQueries() }
  }

  const differ = plan?.differ ?? [], valid = plan ? plan.summary.reduce((s, r) => s + r.valid, 0) + (newer === 'file' ? differ.length : 0) : 0
  return (
    <Card title="Data export and import">
      <div style={{ display: 'grid', gap: 10 }}>
        <div className="row">
          <button className="btn btn-primary" onClick={exportJson} disabled={busy}><Download size={16} aria-hidden="true" />Full backup (JSON)</button>
          <button className="btn" onClick={() => void platform().save(`lifeos-calendar-${d0}.ics`, toICS(data.events, data.tasks as never, tz), 'text/calendar')}>Calendar (ICS)</button>
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={() => void platform().save(`lifeos-tasks-${d0}.csv`, toCSV(data.tasks as never, TASK_COLUMNS), 'text/csv')}>Tasks CSV</button>
          <button className="btn btn-sm" onClick={() => void platform().save(`lifeos-events-${d0}.csv`, toCSV(data.events as never, EVENT_COLUMNS), 'text/csv')}>Events CSV</button>
          <button className="btn btn-sm" onClick={() => void platform().save(`lifeos-grades-${d0}.csv`, toCSV(data.assessments as never, ASSESSMENT_COLUMNS), 'text/csv')}>Grades CSV</button>
        </div>
        <hr style={{ border: 0, borderTop: '1px solid var(--line)', width: '100%' }} />
        <Field label="Restore from a LifeOS JSON backup" hint={mode === 'merge' ? 'Merge adds records that are not already here (matched by id). Where a record is here but differs, you choose.' : 'Replace deletes all current records first, then restores the file.'}>
          <div className="row">
            <select className="select" style={{ width: 'auto' }} aria-label="Import mode" value={mode} onChange={e => { setMode(e.target.value as 'merge' | 'replace'); setPlan(null) }}>
              <option value="merge">Merge</option><option value="replace">Replace everything</option></select>
            <label className="btn"><Upload size={16} aria-hidden="true" />Choose file…<input type="file" accept="application/json,.json" className="sr-only" onChange={e => { void pick(e.target.files?.[0]); e.target.value = '' }} /></label>
          </div>
        </Field>
      </div>
      <Dialog open={!!plan} onClose={() => setPlan(null)} title="Review import" wide footer={<>
        <button className="btn" onClick={() => setPlan(null)}>Cancel</button>
        <button className={`btn ${mode === 'replace' ? 'btn-danger' : 'btn-primary'}`} disabled={busy || !plan || (!valid && mode === 'merge')} onClick={apply}>
          {busy ? 'Importing…' : mode === 'replace' ? `Replace with ${valid} records` : `Import ${valid} records`}</button>
      </>}>
        {plan && <>
          {plan.summary.length > 0 && <div className="table-wrap"><table className="data">
            <thead><tr><th>Section</th><th className="num">In file</th><th className="num">To import</th><th className="num">Already here</th><th className="num">Invalid</th></tr></thead>
            <tbody>{plan.summary.map(r => <tr key={r.table}><td>{r.table.replaceAll('_', ' ')}</td><td className="num">{r.total}</td><td className="num">{r.valid}</td><td className="num">{r.existing}</td><td className="num">{r.invalid}</td></tr>)}</tbody>
          </table></div>}
          {differ.length > 0 && <div className="note" style={{ display: 'grid', gap: 8 }}>
            <p><strong>{differ.length} record{differ.length === 1 ? '' : 's'} already here say{differ.length === 1 ? 's' : ''} something else in the file:</strong> {differ.slice(0, 5).map(d => `“${d.title.slice(0, 60)}” (${d.fields.slice(0, 3).map(f => f.replaceAll('_', ' ')).join(', ')})`).join('; ')}{differ.length > 5 && ` and ${differ.length - 5} more`}.</p>
            <Segmented label="Which version to keep" value={newer} onChange={setNewer} options={[['here', 'Keep what is here'], ['file', 'Use the file’s version']]} /></div>}
          {plan.errors.length > 0 && <div className="note warn" role="status"><strong>Notes</strong><ul style={{ listStyle: 'disc', paddingLeft: 18 }}>{plan.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
          {mode === 'replace' && <p className="form-error">Replace deletes every current record before restoring. You will be asked to type REPLACE, and a backup of the current data downloads first.</p>}
        </>}
      </Dialog>
    </Card>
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
    <Card title="Damaged records" count={list.length}>
      <p className="small muted" style={{ marginBottom: 8 }}>These could not be read or belong to nothing, so they are not shown anywhere. A backup keeps unreadable ones as they are, but cannot restore them. Everything else is unaffected.</p>
      <ul className="rows small">{list.slice(0, 10).map(d => <li key={`${d.table}${d.key}`}><span>{d.table.replaceAll('_', ' ')}{typeof (d.row.title ?? d.row.name) === 'string' && ` “${String(d.row.title ?? d.row.name).slice(0, 60)}”`}: {d.problem}</span></li>)}{list.length > 10 && <li className="muted">and {list.length - 10} more</li>}</ul>
      <button type="button" className="btn btn-danger" style={{ marginTop: 8 }} onClick={() => void remove()}>Delete them</button>
    </Card>
  )
}

function Account({ email, onSignOut }: { email: string | null; onSignOut: () => void }) {
  const backend = useBackend()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  async function change(e: FormEvent) {
    e.preventDefault()
    if (pw.length < 12) return setMsg({ ok: false, text: 'Use at least 12 characters.' })
    if (pw !== pw2) return setMsg({ ok: false, text: 'The passwords do not match.' })
    try { await backend.updatePassword(pw); setPw(''); setPw2(''); setMsg({ ok: true, text: 'Password changed.' }) }
    catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not change the password.' }) }
  }
  return (
    <Card title="Account">
      <dl className="kv" style={{ marginBottom: 12 }}><dt>Signed in as</dt><dd>{email ?? '—'}</dd></dl>
      <form className="form-grid" onSubmit={change}>
        {msg && <p className={msg.ok ? 'note full' : 'form-error full'} role="status">{msg.text}</p>}
        <Field label="New password"><input className="input" type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
        <Field label="Repeat"><input className="input" type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} /></Field>
        <div className="row full"><button className="btn" disabled={!pw}>Change password</button><span className="spacer" /><button type="button" className="btn btn-danger" onClick={onSignOut}>Sign out</button></div>
      </form>
    </Card>
  )
}
