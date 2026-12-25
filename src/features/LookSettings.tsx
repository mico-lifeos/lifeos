// The look of this device: themes, background, motion, density and keys. Every choice shows at once.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { chooseTheme, setLook, storedLook, themeOf, type Look } from '../app/prefs'
import { THEMES, THEME_IDS } from '../app/themes'
import { Segmented } from '../ui/ui'

const PICTURES = import.meta.glob<string>('../assets/themes/*.webp', { eager: true, import: 'default', query: '?url' })
const WALL = { moving: 'Drifts slowly, and rests when this page is not in front.', still: 'The same picture, without movement.', plain: 'Only the colour of the ground.' }

export function LookSettings() {
  const [look, setLocal] = useState<Look>(storedLook), [, redraw] = useState(0), change = (c: Partial<Look>) => setLocal(setLook(c))
  useEffect(() => { // "System" follows the device while this page is open
    const mq = matchMedia('(prefers-color-scheme: dark)'), on = () => redraw(n => n + 1)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const now = themeOf(look), both = look.appearance === 'system'
  return (
    <section id="look">
      <h1 className="mid">{both ? <><b>{THEMES[look.night].name}</b> at night, <b>{THEMES[look.day].name}</b> by day.</> : <><b>{THEMES[now].name}</b>, day and night.</>}</h1>
      <fieldset className="themes"><legend className="vh">Theme</legend>{THEME_IDS.map(id => <label key={id}>
        <input type="radio" name="theme" checked={now === id} onChange={() => setLocal(chooseTheme(id))} />
        <span className="swatch" style={{ color: THEMES[id].ink, background: THEMES[id].ground, '--shade': THEMES[id].ground } as CSSProperties}><img src={PICTURES[`../assets/themes/${id}.webp`]} alt="" width="560" height="350" loading="lazy" decoding="async" /><b>{THEMES[id].name}</b></span>
        <span className="hint">{THEMES[id].mood}.{both && now !== id && (look.day === id || look.night === id) && ` Used ${look.day === id ? 'by day' : 'at night'}.`}</span></label>)}</fieldset>
      <div className="choices-grid">
        <Choice label="Day or night" hint={both ? 'Follows this device.' : `Stays ${look.appearance}, whatever the device does.`}><Segmented label="Day or night" value={look.appearance} onChange={v => change({ appearance: v })} options={[['system', 'As the device'], ['light', 'Light'], ['dark', 'Dark']]} /></Choice>
        <Choice label="Background" hint={WALL[look.backdrop]}><Segmented label="Background" value={look.backdrop} onChange={v => change({ backdrop: v })} options={[['moving', 'Moving'], ['still', 'Still'], ['plain', 'Plain']]} /></Choice>
        <Choice label="Movement of the page" hint={look.motion === 'reduced' ? 'Nothing moves, the background neither.' : 'Short movement that shows where something went.'}><Segmented label="Movement of the page" value={look.motion} onChange={v => change({ motion: v })} options={[['standard', 'Standard'], ['reduced', 'Reduced']]} /></Choice>
        <Choice label="Lists" hint={look.density === 'compact' ? 'More lines on a screen.' : 'More room around each line.'}><Segmented label="Lists" value={look.density} onChange={v => change({ density: v })} options={[['comfortable', 'Comfortable'], ['compact', 'Compact']]} /></Choice>
        <Choice label="Single keys" hint="1 to 5 open the pages, P plans the day. On a task: X done, T tomorrow, S start, E open. Slash always adds or finds."><Segmented label="Single keys" value={look.keys} onChange={v => change({ keys: v })} options={[['on', 'On'], ['off', 'Off']]} /></Choice>
      </div>
      <p className="hint">These choices stay on this device.</p>
    </section>
  )
}
const Choice = ({ label, hint, children }: { label: string; hint: string; children: ReactNode }) => <div className="field"><span aria-hidden="true">{label}</span>{children}<span className="hint">{hint}</span></div>
