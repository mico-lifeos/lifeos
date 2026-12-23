// Moves the artifact from its own storage to the website's database, once: compare, copy what is only here (same ids), let the user
// decide where both sides say something different, check the result, then switch. Until that last step nothing here changes.
import { useEffect, useState } from 'react'
import { useBackend, useSettings } from '../data/store'
import type { Backend } from '../data/backend'
import { linkedBackend } from '../data/linkedBackend'
import { applyImport, differences, exportAll, planImport, type Difference, type ImportPlan, type Rows } from '../data/portability'
import { formatDateTime } from '../domain/dates'
import { TABLE_ORDER } from '../domain/types'
import { usePlatform } from '../platform'
import { Card, Field, Segmented, ask } from '../ui/ui'

const readAll = async (b: Backend) => Object.fromEntries(await Promise.all(TABLE_ORDER.map(async t => [t, await b.list(t)]))) as Rows
const size = (a: Rows) => Object.entries(a).reduce((n, [t, rows]) => n + (t === 'user_settings' ? 0 : rows!.length), 0)
const id = (d: Difference) => `${d.table}/${d.key}`
type Side = 'here' | 'there'
interface Found { here: number; there: number; add: number; damaged: number; plan: ImportPlan; rows: Rows; remote: Backend; differ: Difference[] }

export function LinkSettings() {
  const backend = useBackend()
  const { timezone: tz } = useSettings()
  const { link } = usePlatform()
  const [code, setCode] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const [pick, setPick] = useState<Record<string, Side>>({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  if (!link || (backend.kind !== 'claude' && backend.kind !== 'linked')) return null
  const run = async (label: string, f: () => Promise<void>) => { setBusy(label); setError(''); try { await f() } catch (e) { setError(e instanceof Error ? e.message : 'That did not work. Nothing was switched.') } setBusy('') }
  const checked = async () => { const c = code.trim(); await link.call('app_check', { code: c }); return c }
  const only = (plan: ImportPlan) => plan.summary.reduce((n, s) => n + s.valid, 0)

  const compare = () => run('Comparing…', async () => {
    const remote = linkedBackend(link.call, await checked(), backend)
    const mine = await exportAll(backend), rows = await readAll(remote), plan = planImport(JSON.stringify(mine), rows, 'merge')
    setPick({})
    setFound({ here: size(mine.tables), there: size(rows), add: only(plan), damaged: mine.damaged?.length ?? 0, plan, rows, remote, differ: differences(mine.tables, rows) })
  })
  const move = () => run('Copying…', async () => {
    const f = found!
    if (f.add) await applyImport(f.remote, f.plan, 'merge', f.rows)
    for (const d of f.differ) if (pick[id(d)] === 'here') await f.remote.update(d.table, d.key, Object.fromEntries(d.fields.map(k => [k, d.here[k]])) as never, d.there.updated_at as string)
    // Check before switching: every record from here must be there now, and say what was decided.
    const mine = (await exportAll(backend)), now = await readAll(f.remote)
    const left = only(planImport(JSON.stringify(mine), now, 'merge')), off = differences(mine.tables, now).filter(d => pick[id(d)] !== 'there').length
    if (left || off) { setFound(null); throw new Error(`${left + off} record${left + off === 1 ? '' : 's'} did not arrive as expected. Nothing was switched; compare again.`) }
    await link.use('linked', code.trim())
    location.reload()
  })
  async function back() {
    if (!await ask({ title: 'Stop using the website’s records here?', body: 'This artifact goes back to its own storage, as it was when you connected. Changes made since then stay on the website.', confirm: 'Use Claude storage' })) return
    await run('Switching…', async () => { await link!.use('local'); location.reload() })
  }
  const show = (v: unknown) => (v === null || v === undefined || v === '' ? 'empty' : typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v) ? formatDateTime(v, tz) : typeof v === 'object' ? JSON.stringify(v).slice(0, 60) : String(v).slice(0, 60))
  const open = found?.differ.filter(d => !pick[id(d)]).length ?? 0
  const all = (s: Side) => setPick(Object.fromEntries(found!.differ.map(d => [id(d), s])))
  const codeField = <Field label="Code from the website" hint="On the LifeOS website: Settings, LifeOS in Claude, Create a code."><input className="input" autoComplete="off" spellCheck={false} value={code} onChange={e => setCode(e.target.value)} /></Field>
  return (
    <Card title="Same records as the website">
      {error && <p className="form-error" role="alert" style={{ marginBottom: 10 }}>{error}</p>}
      {backend.kind === 'linked' ? <>
        <p className="small" style={{ marginBottom: 10 }}>Connected. This artifact and the LifeOS website show and change the same records.</p>
        <div className="row"><button type="button" className="btn" disabled={!!busy} onClick={() => void back()}>{busy || 'Go back to Claude storage'}</button></div>
        <details className="how"><summary>Enter a new code</summary>{codeField}
          <button type="button" className="btn btn-sm" disabled={!!busy || !code.trim()} onClick={() => void run('Checking…', async () => { await link.use('linked', await checked()); location.reload() })}>Use this code</button></details>
      </> : !found ? <>
        <p className="small muted" style={{ marginBottom: 10 }}>Use the website’s database here too, so your laptop and phone always agree. Compare first; nothing changes until you confirm. Close LifeOS on your other devices while you do this.</p>
        {codeField}
        <button type="button" className="btn" style={{ marginTop: 10 }} disabled={!!busy || !code.trim()} onClick={() => void compare()}>{busy || 'Compare with the website'}</button>
      </> : <>
        <dl className="kv" style={{ marginBottom: 10 }}><dt>In this artifact</dt><dd>{found.here} records</dd><dt>On the website</dt><dd>{found.there} records</dd><dt>Only here</dt><dd>{found.add} to copy</dd><dt>Different</dt><dd>{found.differ.length ? `${found.differ.length} to decide` : 'none'}</dd></dl>
        {found.damaged > 0 && <p className="note warn small" style={{ marginBottom: 10 }}>{found.damaged} damaged record{found.damaged === 1 ? '' : 's'} here cannot be copied. {found.damaged === 1 ? 'It stays' : 'They stay'} in Claude’s storage and in your backup.</p>}
        {found.plan.errors.length > 0 && <ul className="note warn small" style={{ marginBottom: 10 }}>{found.plan.errors.slice(0, 6).map(e => <li key={e}>{e}</li>)}</ul>}
        {found.differ.length > 0 && <section aria-label="Records that differ" className="differ">
          <div className="row"><span className="small strong">Which version is right?</span><span className="spacer" />
            <button type="button" className="btn btn-sm" onClick={() => all('here')}>All from here</button><button type="button" className="btn btn-sm" onClick={() => all('there')}>All from the website</button></div>
          <ul className="rows">{found.differ.map(d => <li key={id(d)}>
            <span style={{ minWidth: 0 }}><strong className="small">{d.title}</strong>{d.fields.slice(0, 4).map(k => <span key={k} className="small muted" style={{ display: 'block' }}>{k.replaceAll('_', ' ')}: {show(d.here[k])} here, {show(d.there[k])} on the website</span>)}{d.fields.length > 4 && <span className="small muted">and {d.fields.length - 4} more fields</span>}</span>
            <Segmented label={`Version of ${d.title} to keep`} value={pick[id(d)] ?? ('' as Side)} onChange={v => setPick(p => ({ ...p, [id(d)]: v }))} options={[['here', 'Here'], ['there', 'Website']]} />
          </li>)}</ul></section>}
        <button type="button" className="btn btn-primary" disabled={!!busy || open > 0} onClick={() => void move()}>{busy || (open ? `${open} left to decide` : found.add ? `Copy ${found.add} and connect` : 'Connect')}</button>
        <p className="small muted" style={{ marginTop: 8 }}>Records that exist only on the website will show here too, also ones you deleted here before. The copy in Claude’s storage stays as it is, as a backup.</p>
      </>}
    </Card>
  )
}

/** Website: creates the code the artifact needs. Hidden until the connector's database part is installed. */
export function AppCode() {
  const { appCode } = useBackend()
  const [code, setCode] = useState('')
  const [state, setState] = useState<'unknown' | 'ready' | 'busy'>('unknown')
  const [error, setError] = useState('')
  useEffect(() => { let live = true; void appCode?.available().then(yes => { if (live && yes) setState('ready') }, () => {}); return () => { live = false } }, [appCode])
  if (!appCode || state === 'unknown') return null
  async function create() {
    setState('busy'); setError('')
    try { setCode(await appCode!.create()) } catch (e) { setError(e instanceof Error ? e.message : 'No code was created.') }
    setState('ready')
  }
  return (
    <Card title="LifeOS in Claude">
      <p className="small muted" style={{ marginBottom: 10 }}>The LifeOS artifact needs a code once before it may change these records. Create it here and enter it there, under Settings. Never give it to a chat. A new code stops the old one.</p>
      {error && <p className="form-error" role="alert" style={{ marginBottom: 10 }}>{error}</p>}
      {code ? <Field label="Code for the artifact" hint="Shown only now."><input className="input" readOnly value={code} onFocus={e => e.target.select()} /></Field>
        : <button type="button" className="btn" disabled={state === 'busy'} onClick={() => void create()}>{state === 'busy' ? 'Creating…' : 'Create a code'}</button>}
    </Card>
  )
}
