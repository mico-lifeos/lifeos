import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { pendingWrites, useBackend } from '../data/store'
import type { Session } from '../data/backend'
import { session } from '../platform'
import { dropTexts, unsavedTexts } from '../features/useDraft'
import { Field, Loading, ask } from '../ui/ui'
import { clearToasts } from '../ui/toast'

type State =
  | { s: 'loading' } | { s: 'signedOut' } | { s: 'recovery' }
  | { s: 'checking'; session: Session } | { s: 'owner'; session: Session } | { s: 'denied'; session: Session }
  | { s: 'error'; message: string; session: Session }

/** Clears every private cache and transient state on sign-out or account change. */
export function useSignOut() {
  const backend = useBackend()
  const qc = useQueryClient()
  return async () => {
    dispatchEvent(new Event('lifeos:flush')) // text that is still being typed
    for (let i = 0; i < 30 && pendingWrites() > 0; i++) await new Promise(r => setTimeout(r, 100))
    if ((pendingWrites() > 0 || unsavedTexts() > 0) && !await ask({ title: 'Sign out now?', body: 'A change is not saved yet and would be lost.', confirm: 'Sign out', danger: true })) return
    await backend.signOut()
    qc.clear()
    clearToasts()
    session.set('lifeos.draft', null)
    dropTexts()
    location.hash = ''
  }
}

export function AuthGate({ children }: { children: (session: Session) => ReactNode }) {
  const backend = useBackend()
  const qc = useQueryClient()
  const [state, setState] = useState<State>({ s: 'loading' })

  useEffect(() => {
    let lastUser: string | null = null
    let verified: string | null = null // account already confirmed as owner in this page
    let recovering = false
    const check = async (session: Session | null) => {
      if (recovering) return
      if (session?.userId !== lastUser) { qc.clear(); clearToasts(); verified = null } // account changed: drop everything cached
      lastUser = session?.userId ?? null
      if (!session) return setState({ s: 'signedOut' })
      // supabase-js re-emits SIGNED_IN when the tab becomes visible; re-checking would unmount the app and lose open editors.
      if (session.userId === verified) return
      setState({ s: 'checking', session })
      try {
        const ok = await backend.isOwner()
        if (ok) verified = session.userId
        if (!recovering) setState({ s: ok ? 'owner' : 'denied', session })
      } catch (e) { setState({ s: 'error', session, message: e instanceof Error ? e.message : 'Unknown error' }) }
    }
    const off = backend.onAuthChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') { recovering = true; return setState({ s: 'recovery' }) }
      if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') return
      if (event === 'INITIAL_SESSION') return
      void check(session)
    })
    backend.getSession().then(check, e => setState({ s: 'error', message: String(e), session: { userId: '', email: null } }))
    return off
  }, [backend, qc])

  switch (state.s) {
    case 'loading': case 'checking': return <div className="auth"><Loading label="Opening LifeOS" /></div>
    case 'signedOut': return <SignIn />
    case 'recovery': return <SetPassword onDone={() => backend.getSession().then(s => s && setState({ s: 'checking', session: s })).then(() => location.reload())} />
    case 'denied': return <Denied />
    case 'error': return <AuthError message={state.message} />
    case 'owner': return <>{children(state.session)}</>
  }
}

function Brand() {
  return <div className="brand"><span className="brand-mark" aria-hidden="true" /><span>LifeOS</span></div>
}

function SignIn() {
  const backend = useBackend()
  const [mode, setMode] = useState<'signin' | 'reset'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(''); setBusy(true)
    try {
      if (mode === 'signin') await backend.signIn(email.trim(), password)
      else {
        await backend.sendPasswordReset(email.trim(), location.origin + location.pathname)
        setSent(true)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally { setBusy(false) }
  }

  return (
    <main className="auth">
      <form className="card auth-card" onSubmit={submit} noValidate>
        <Brand />
        <h1 className="sr-only">{mode === 'signin' ? 'Sign in to LifeOS' : 'Reset password'}</h1>
        {mode === 'reset' && <p className="small muted">Enter your account email. If it belongs to this LifeOS, a reset link is sent. Open the link in this same browser.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {sent && <p className="note" role="status">If that address has an account, a reset link is on its way. It can take a few minutes; check spam too.</p>}
        <Field label="Email"><input className="input" type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></Field>
        {mode === 'signin' && <Field label="Password"><input className="input" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></Field>}
        <button className="btn btn-primary" disabled={busy || !email || (mode === 'signin' && !password)}>
          {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Send reset link'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => { setMode(mode === 'signin' ? 'reset' : 'signin'); setError(''); setSent(false) }}>
          {mode === 'signin' ? 'Forgot password?' : 'Back to sign in'}
        </button>
        <p className="small muted">Private app. Registration is closed.</p>
      </form>
    </main>
  )
}

function SetPassword({ onDone }: { onDone: () => void }) {
  const backend = useBackend()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pw.length < 12) return setError('Use at least 12 characters.')
    if (pw !== pw2) return setError('The passwords do not match.')
    setBusy(true); setError('')
    try { await backend.updatePassword(pw); onDone() }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not update the password.') }
    finally { setBusy(false) }
  }
  return (
    <main className="auth">
      <form className="card auth-card" onSubmit={submit}>
        <Brand />
        <h1 className="small" style={{ textAlign: 'center' }}>Choose a new password</h1>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Field label="New password" hint="At least 12 characters."><input className="input" type="password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
        <Field label="Repeat new password"><input className="input" type="password" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} /></Field>
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </main>
  )
}

function Denied() {
  const signOut = useSignOut()
  return (
    <main className="auth">
      <div className="card auth-card" role="alert">
        <Brand />
        <h1 className="small" style={{ textAlign: 'center', fontWeight: 600 }}>This account is not authorized</h1>
        <p className="small muted">LifeOS is a private, single-user app. This account has no access to any data.</p>
        <button className="btn btn-primary" onClick={signOut}>Sign out</button>
      </div>
    </main>
  )
}

function AuthError({ message }: { message: string }) {
  const signOut = useSignOut()
  return (
    <main className="auth">
      <div className="card auth-card" role="alert">
        <Brand />
        <p className="form-error">Could not verify your access: {message}</p>
        <p className="small muted">If your internet works and this keeps happening, the free database may be asleep: Supabase pauses it after about a week without use. Open the Supabase dashboard and restore the project. Your records are kept.</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>Try again</button>
        <button className="btn btn-ghost" onClick={signOut}>Sign out</button>
      </div>
    </main>
  )
}
