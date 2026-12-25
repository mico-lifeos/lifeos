// Settings that depend on where LifeOS is running: Claude permissions, connected calendar, desktop app, notifications.
import { useState } from 'react'
import { useSaveSettings, useSettings } from '../data/store'
import { ACTION_LABEL, PREAUTHORISABLE } from '../domain/assistant'
import { usePlatform } from '../platform'
import { many, words } from '../domain/words'
import { Card } from '../ui/ui'
import { toast } from '../ui/toast'
import { chooseCalendars, chosenCalendars } from './External'

export function ClaudeSettings() {
  const { ask } = usePlatform()
  const { assistant_auto } = useSettings()
  const save = useSaveSettings()
  if (!ask) return null
  return (
    <Card title={assistant_auto.length ? `Claude may save ${assistant_auto.length === 1 ? 'one kind' : `${words(assistant_auto.length)} kinds`} of change without asking.` : 'Claude asks before it saves anything.'}>
      <p>Claude reads your open work and schedule only when you ask it something. Every change waits for your approval unless you allow it here. Each one is listed under Ask Claude and can be undone.</p>
      <fieldset className="checks"><legend>Save without asking me</legend>
        {PREAUTHORISABLE.map(t => <label key={t} className="check"><input type="checkbox" checked={assistant_auto.includes(t)}
          onChange={e => void save({ assistant_auto: e.target.checked ? [...assistant_auto, t] : assistant_auto.filter(x => x !== t) })} />{ACTION_LABEL[t]}</label>)}
      </fieldset>
      <p className="hint">Changing or completing a task and adding events always ask first. Suggestions with a warning always ask too.</p>
    </Card>
  )
}

export function CalendarSettings() {
  const { calendar } = usePlatform()
  const [on, setOn] = useState(chosenCalendars)
  const [list, setList] = useState<{ id: string; name: string }[] | null>(null)
  const [state, setState] = useState('')
  if (!calendar) return null
  async function load() {
    setState('busy')
    try { setList(await calendar!.calendars()); setState('') } catch (e) { setState(e instanceof Error ? e.message : 'Google Calendar did not answer.') }
  }
  const change = (ids: string[]) => { setOn(ids); chooseCalendars(ids) }
  return (
    <Card title={on.length ? `${many(on.length, 'Google calendar')} shown here.` : 'No Google calendar is shown here.'}>
      <p>Shows events from the calendars you pick and plans around them. Read-only: LifeOS never changes Google Calendar and does not copy its events. Applies to this device.</p>
      {state && state !== 'busy' && <p className="form-error" role="alert">{state}</p>}
      {list ? <div className="checks">{list.map(c => <label key={c.id} className="check"><input type="checkbox" checked={on.includes(c.id)} onChange={e => change(e.target.checked ? [...on, c.id] : on.filter(x => x !== c.id))} />{c.name}</label>)}</div>
        : <div className="row"><button type="button" className="btn" disabled={state === 'busy'} onClick={load}>{state === 'busy' ? 'Asking Google…' : on.length ? 'Change calendars' : 'Choose calendars'}</button>
          {on.length > 0 && <button type="button" className="text" onClick={() => change([])}>Turn off</button>}</div>}
    </Card>
  )
}

export function DeviceSettings() {
  const { desktop, surface } = usePlatform()
  const [note, setNote] = useState('')
  const [, redraw] = useState(0)
  if (surface === 'web') {
    const p = 'Notification' in window ? Notification.permission : 'none'
    return (
      <Card id="device" title={{ granted: 'Reminders reach this device.', denied: 'This browser blocks notifications from LifeOS.', default: 'Reminders show inside LifeOS only.', none: 'This browser cannot show notifications.' }[p]}>
        <p>{p === 'none' ? 'On iPhone, add LifeOS to the Home Screen and open it from there. Reminders inside LifeOS work everywhere.' : 'A notification 15 minutes before something starts or is due, while LifeOS is open in the background.'}{p === 'denied' && ' Allow it in the browser’s settings for this site.'}</p>
        {p === 'default' && <button type="button" className="btn" onClick={async () => { await Notification.requestPermission(); redraw(n => n + 1) }}>Turn on notifications</button>}
      </Card>
    )
  }
  if (!desktop || (!desktop.inApp && desktop.state === 'unavailable')) return (
    <Card id="device" title="LifeOS can have its own window."><p>In Claude Desktop, open this artifact, use its title menu, then choose <strong>Install as app</strong>. It gets its own window, icon and Start menu entry.</p></Card>
  )
  const turnOn = async (part: 'tray' | 'shortcut' | 'notifications', done: string) => { const err = await desktop.enable(part); setNote(err ?? ''); if (!err) toast({ message: done }) }
  return (
    <Card id="device" title={desktop.inApp ? 'LifeOS runs in its own window.' : desktop.state === 'installed' ? 'LifeOS is installed on this computer.' : 'LifeOS can have its own window.'}>
      {desktop.inApp ? <>
        <p>Each option asks Claude for permission once. After LifeOS is updated, turn it on again here.</p>
        {note && <p className="form-error" role="alert">{note}</p>}
        <div className="row">
          <button type="button" className="btn" onClick={() => void turnOn('shortcut', 'Alt+Shift+L now opens quick capture')}>Alt+Shift+L to capture</button>
          <button type="button" className="btn" onClick={() => void turnOn('tray', 'LifeOS is in the system tray')}>Tray icon</button>
          <button type="button" className="btn" onClick={() => void turnOn('notifications', 'Reminders will show as notifications')}>Notifications</button>
        </div></>
        : <><p>Opens in its own window, with an icon in the Start menu.</p>
          <button type="button" className="btn btn-primary" onClick={async () => { const r = await desktop.install(); toast({ message: r === 'installed' ? 'Installing LifeOS' : r === 'opened' ? 'Opening LifeOS' : r === 'cancelled' ? 'Not installed' : 'Claude could not install it here', tone: r === 'failed' || r === 'unavailable' ? 'error' : 'info' }) }}>{desktop.state === 'installed' ? 'Open the app' : 'Install as an app'}</button></>}
    </Card>
  )
}
