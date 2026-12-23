// Moves the artifact from its own storage to the website's database, once: compare, copy what is only here (same ids), then switch.
import { useState } from 'react'
import { useBackend } from '../data/store'
import type { Backend } from '../data/backend'
import { linkedBackend } from '../data/linkedBackend'
import { applyImport, exportAll, planImport, type ImportPlan } from '../data/portability'
import { TABLE_ORDER, type TableName } from '../domain/types'
import { usePlatform } from '../platform'
import { Card, ask } from '../ui/ui'

type All = Partial<Record<TableName, Record<string, unknown>[]>>
const readAll = async (b: Backend) => Object.fromEntries(await Promise.all(TABLE_ORDER.map(async t => [t, await b.list(t)]))) as All
const size = (a: All) => Object.entries(a).reduce((n, [t, rows]) => n + (t === 'user_settings' ? 0 : rows!.length), 0)

export function LinkSettings() {
  const backend = useBackend()
  const { link } = usePlatform()
  const [state, setState] = useState<{ here: number; there: number; add: number; plan: ImportPlan; rows: All; remote: Backend } | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  if (!link || (backend.kind !== 'claude' && backend.kind !== 'linked')) return null
  const run = async (label: string, f: () => Promise<void>) => { setBusy(label); setError(''); try { await f() } catch (e) { setError(e instanceof Error ? e.message : 'That did not work. Nothing was switched.') } setBusy('') }

  const compare = () => run('Comparing…', async () => {
    const remote = linkedBackend(link.call, { ...backend, onChange: undefined } as never)
    const [here, rows] = [await readAll(backend), await readAll(remote)]
    const plan = planImport(JSON.stringify(await exportAll(backend)), rows as never, 'merge')
    setState({ here: size(here), there: size(rows), add: plan.summary.reduce((n, s) => n + s.valid, 0), plan, rows, remote })
  })
  const move = () => run('Copying…', async () => {
    const s = state!
    if (s.add) {
      await applyImport(s.remote, s.plan, 'merge', s.rows as never)
      // Check before switching: every record from here must now be there.
      const left = planImport(JSON.stringify(await exportAll(backend)), (await readAll(s.remote)) as never, 'merge').summary.reduce((n, x) => n + x.valid, 0)
      if (left) throw new Error(`${left} records did not arrive. Nothing was switched; compare again to finish.`)
    }
    await link.use('linked')
    location.reload()
  })
  async function back() {
    if (!await ask({ title: 'Stop using the website’s records here?', body: 'This artifact goes back to its own storage, as it was when you connected. Changes made since then stay on the website.', confirm: 'Use Claude storage' })) return
    await run('Switching…', async () => { await link!.use('local'); location.reload() })
  }
  return (
    <Card title="Same records as the website">
      {error && <p className="form-error" role="alert" style={{ marginBottom: 10 }}>{error}</p>}
      {backend.kind === 'linked' ? <>
        <p className="small" style={{ marginBottom: 10 }}>Connected. This artifact and the LifeOS website show and change the same records.</p>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void back()}>{busy || 'Go back to Claude storage'}</button>
      </> : !state ? <>
        <p className="small muted" style={{ marginBottom: 10 }}>Use the website’s database here too, so your laptop and phone always agree. Compare first; nothing changes until you confirm.</p>
        <button type="button" className="btn" disabled={!!busy} onClick={() => void compare()}>{busy || 'Compare with the website'}</button>
      </> : <>
        <dl className="kv" style={{ marginBottom: 10 }}><dt>In this artifact</dt><dd>{state.here} records</dd><dt>On the website</dt><dd>{state.there} records</dd><dt>Only here</dt><dd>{state.add} to copy{state.plan.errors.length > 0 && `, ${state.plan.errors.length} note${state.plan.errors.length === 1 ? '' : 's'}`}</dd></dl>
        {state.plan.errors.length > 0 && <ul className="note warn small" style={{ marginBottom: 10 }}>{state.plan.errors.slice(0, 6).map(e => <li key={e}>{e}</li>)}</ul>}
        <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => void move()}>{busy || (state.add ? `Copy ${state.add} and connect` : 'Connect')}</button>
        <p className="small muted" style={{ marginTop: 8 }}>The copy in Claude’s storage stays as it is, as a backup.</p>
      </>}
    </Card>
  )
}
