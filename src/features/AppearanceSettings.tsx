import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { THEMES, THEME_IDS, themeVars, type ThemeId } from '../app/themes'
import { resolveScheme, setLook, storedLook, type Look } from '../app/prefs'
import { Card, Segmented } from '../ui/ui'

/** Device-local look: theme, appearance, motion, density. Applies immediately, no reload. */
export function AppearanceSettings() {
  const [look, setLocal] = useState<Look>(storedLook)
  const [, rerender] = useState(0)
  useEffect(() => { // the previews follow the device when Appearance is System
    const mq = matchMedia('(prefers-color-scheme: dark)'), on = () => rerender(n => n + 1)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const change = (c: Partial<Look>) => setLocal(setLook(c))
  const scheme = resolveScheme(look.appearance)
  return (
    <Card title="Appearance">
      <fieldset className="theme-grid">
        <legend className="field-label">Theme</legend>
        {THEME_IDS.map(id => <ThemeOption key={id} id={id} scheme={scheme} checked={look.theme === id} onPick={() => change({ theme: id })} />)}
      </fieldset>
      <div className="pref-grid">
        <Pref label="Appearance" hint="System follows this device.">
          <Segmented label="Appearance" value={look.appearance} onChange={v => change({ appearance: v })} options={[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]} />
        </Pref>
        <Pref label="Motion" hint={look.motion === 'reduced' ? 'Nothing moves.' : 'Short movement that shows where something went.'}>
          <Segmented label="Motion" value={look.motion} onChange={v => change({ motion: v })} options={[['standard', 'Standard'], ['reduced', 'Reduced']]} />
        </Pref>
        <Pref label="Density" hint="Compact fits more rows on a screen.">
          <Segmented label="Density" value={look.density} onChange={v => change({ density: v })} options={[['comfortable', 'Comfortable'], ['compact', 'Compact']]} />
        </Pref>
      </div>
      <p className="small muted">Saved on this device only; each device keeps its own look.</p>
    </Card>
  )
}
const Pref = ({ label, hint, children }: { label: string; hint: string; children: ReactNode }) => <div className="pref"><span className="field-label">{label}</span>{children}<span className="hint">{hint}</span></div>

function ThemeOption({ id, scheme, checked, onPick }: { id: ThemeId; scheme: 'dark' | 'light'; checked: boolean; onPick: () => void }) {
  const t = THEMES[id]
  return (
    <label className="theme-card" data-checked={checked || undefined}>
      <input type="radio" name="lifeos-theme" className="sr-only" value={id} checked={checked} onChange={onPick} aria-labelledby={`theme-${id}-name`} aria-describedby={`theme-${id}-mood`} />
      {/* a small Now page in this theme's real colours */}
      <span className="theme-preview" style={themeVars(id, scheme) as CSSProperties} aria-hidden="true"><b><i />Aa</b><span><i /><i /><i /></span><em /></span>
      <strong id={`theme-${id}-name`}>{t.name}</strong>
      <span className="small muted" id={`theme-${id}-mood`}>{t.mood}</span>
    </label>
  )
}
