// First run only: shown on Today while there is nothing to show. Three useful starts, all optional.
import { ClipboardPaste, Plus, Upload } from 'lucide-react'
import { href } from '../app/router'
import { useBackend } from '../data/store'
import { session, usePlatform } from '../platform'
import { openTask } from './editors'

export function Welcome() {
  const { surface } = usePlatform()
  const { kind } = useBackend()
  return (
    <section className="card welcome" aria-labelledby="welcome-title">
      <h2 id="welcome-title">Set up LifeOS</h2>
      <p className="muted">Start with whichever helps most today. This disappears once there is something here.</p>
      <ul>
        <li><ClipboardPaste size={20} aria-hidden="true" /><div><strong>Your classes</strong><span className="small muted">Paste your registration form and every subject and class time is added at once.</span></div><a className="btn" href={href('/academics')}>Open Academics</a></li>
        <li><Plus size={20} aria-hidden="true" /><div><strong>What is on your mind</strong><span className="small muted">Type it as you would say it: “Quiz 3 Friday 9am”.</span></div><button type="button" className="btn" onClick={() => dispatchEvent(new Event('lifeos:capture'))}>Capture</button></li>
        <li><Upload size={20} aria-hidden="true" /><div><strong>A LifeOS backup</strong><span className="small muted">Bring records over from {surface === 'claude' ? 'the website' : 'another LifeOS'} with a JSON backup.</span></div><a className="btn" href={href('/settings')}>Import</a></li>
      </ul>
      <p className="small"><button type="button" className="linkish" onClick={() => openTask()}>Or add one task by hand</button>{kind === 'claude' && <> · <button type="button" className="linkish" onClick={() => { session.set('lifeos.sample', '1'); location.reload() }}>Look around with sample data</button></>}</p>
    </section>
  )
}
