// First run only: shown on Today while there is nothing to show. Useful starts, all optional.
import { href } from '../app/router'
import { useBackend } from '../data/store'
import { session, usePlatform } from '../platform'
import { openTask } from './editors'

export function Welcome() {
  const { surface } = usePlatform(), { kind } = useBackend()
  return (
    <section className="first" aria-label="Start here">
      <p className="lead">Write the first thing on your mind, the way you would say it: “Quiz 3 Friday 9 AM”.</p>
      <div className="do"><button type="button" className="slab" onClick={() => dispatchEvent(new CustomEvent('lifeos:capture'))}>Add the first thing</button></div>
      <ul className="lines starts">
        <li><a href={href('/study?add=schedule')}><b>Paste your class schedule</b></a><p>Every subject and class time in your registration form is added at once.</p></li>
        <li><a href={href('/settings?part=data')}><b>Bring in a backup</b></a><p>Records from {surface === 'claude' ? 'the website' : 'another LifeOS'}, as a JSON file.</p></li>
        <li><button type="button" onClick={() => openTask()}><b>Fill in one task by hand</b></button><p>With every field open.</p></li>
        {kind === 'claude' && <li><button type="button" onClick={() => { session.set('lifeos.sample', '1'); location.reload() }}><b>Look around with sample data</b></button><p>Nothing you do there is saved.</p></li>}
      </ul>
    </section>
  )
}
