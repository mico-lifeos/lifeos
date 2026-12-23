// Shown when Claude asks to use this LifeOS (Supabase's OAuth server sends the browser here with an authorization_id).
// Approving gives Claude the same access as this account, so only Claude's own address may receive it, and the database
// additionally accepts only the client listed in private.oauth_client.
import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { useBackend } from '../data/store'
import type { ConsentRequest } from '../data/backend'
import { Loading } from '../ui/ui'

export const consentId = () => new URLSearchParams(location.search).get('authorization_id')
/** Only Claude's hosted callback. Anything else, however it is named, is refused. */
export const isClaude = (redirect: string) => { try { const u = new URL(redirect); return u.protocol === 'https:' && ['claude.ai', 'claude.com'].includes(u.hostname) } catch { return false } }

export function Consent({ id }: { id: string }) {
  const { consent } = useBackend()
  const [state, setState] = useState<{ req?: ConsentRequest; error?: string; busy?: boolean }>({})
  useEffect(() => {
    let live = true
    if (!consent) { setState({ error: 'Connecting other apps is not available here.' }); return }
    consent.details(id).then(r => { if (!live) return; if ('redirect' in r) location.replace(r.redirect); else setState({ req: r }) }, e => live && setState({ error: e instanceof Error ? e.message : 'This request could not be read.' }))
    return () => { live = false }
  }, [consent, id])
  async function decide(yes: boolean) {
    setState(s => ({ ...s, busy: true }))
    try { location.replace(await consent!.decide(id, yes)) } catch (e) { setState(s => ({ ...s, busy: false, error: e instanceof Error ? e.message : 'That did not work.' })) }
  }
  if (!state.req && !state.error) return <div className="auth"><Loading label="Reading the request" /></div>
  const trusted = !!state.req && isClaude(state.req.redirectUri)
  return (
    <main className="auth"><div className="card auth-card">
      <div className="brand"><span className="brand-mark" aria-hidden="true" /><span>LifeOS</span></div>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
      {state.req && (trusted ? <>
        <h1 className="small" style={{ textAlign: 'center', fontWeight: 600 }}><ShieldCheck size={16} aria-hidden="true" /> Let Claude use your LifeOS?</h1>
        <p className="small">Claude will be able to read your LifeOS records when you use it. In a chat it can add and change tasks, events and notes; each change is recorded and can be undone. The LifeOS artifact can change everything once you enter a code there. Claude never sees your password.</p>
        <p className="small muted">Requested by “{state.req.client}”. Only approve if you just added the LifeOS connector in Claude. You can disconnect it there at any time.</p>
        <button className="btn btn-primary" disabled={state.busy} onClick={() => void decide(true)}>{state.busy ? 'Connecting…' : 'Allow Claude'}</button>
      </> : <p className="form-error" role="alert">“{state.req.client}” is not Claude, so it cannot be connected. Nothing was shared.</p>)}
      {state.req && <button className="btn" disabled={state.busy} onClick={() => void decide(false)}>Do not allow</button>}
      <a className="btn btn-ghost" href={import.meta.env.BASE_URL}>Back to LifeOS</a>
    </div></main>
  )
}
