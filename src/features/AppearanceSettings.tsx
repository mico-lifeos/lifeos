import { useEffect, useState, type CSSProperties } from 'react'
import { Check } from 'lucide-react'
import { THEMES, THEME_IDS, themeVars, type ThemeId } from '../app/themes'
import { resolveScheme, setLook, setSidebarCollapsed, sidebarCollapsed, storedLook, type Look } from '../app/prefs'
import { Card, Segmented } from '../ui/ui'

/** Device-local look: theme, appearance, motion, background, density, sidebar. Applies immediately, no reload. */
export function AppearanceSettings() {
  const [look, setLocal] = useState<Look>(storedLook)
  const [collapsed, setCollapsed] = useState(sidebarCollapsed)
  const [, rerender] = useState(0)
  // "System" previews follow the OS scheme live
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => rerender(n => n + 1)
    mq.addEventListener('change', on)
    const onSidebar = () => setCollapsed(sidebarCollapsed())
    addEventListener('lifeos:sidebar', onSidebar)
    return () => { mq.removeEventListener('change', on); removeEventListener('lifeos:sidebar', onSidebar) }
  }, [])
  const change = (c: Partial<Look>) => setLocal(setLook(c))
  const scheme = resolveScheme(look.appearance)

  return (
    <Card title="Appearance" className="appearance">
      <fieldset className="theme-grid">
        <legend className="field-label">Theme</legend>
        {THEME_IDS.map(id => <ThemeOption key={id} id={id} scheme={scheme} checked={look.theme === id} onPick={() => change({ theme: id })} />)}
      </fieldset>
      <div className="pref-grid">
        <Pref label="Appearance" hint="Dark is the signature LifeOS look. System follows this device.">
          <Segmented label="Appearance" value={look.appearance} onChange={v => change({ appearance: v })}
            options={[['dark', 'Dark'], ['light', 'Light'], ['system', 'System']]} />
        </Pref>
        <Pref label="Motion" hint={look.motion === 'reduced' ? 'Animations off.' : look.motion === 'cinematic' ? 'Longer entrances and page transitions.' : 'Quick, subtle feedback.'}>
          <Segmented label="Motion" value={look.motion} onChange={v => change({ motion: v })}
            options={[['reduced', 'Reduced'], ['standard', 'Standard'], ['cinematic', 'Cinematic']]} />
        </Pref>
        <Pref label="Background" hint="Ambient light drifts slowly behind the app; Static keeps it still.">
          <Segmented label="Background" value={look.background} onChange={v => change({ background: v })}
            options={[['ambient', 'Ambient'], ['static', 'Static']]} />
        </Pref>
        <Pref label="Density" hint="Compact tightens cards and lists.">
          <Segmented label="Density" value={look.density} onChange={v => change({ density: v })}
            options={[['comfortable', 'Comfortable'], ['compact', 'Compact']]} />
        </Pref>
        <Pref label="Sidebar" hint="Desktop only. Also toggled from the sidebar itself.">
          <Segmented label="Sidebar" value={collapsed ? 'collapsed' : 'expanded'}
            onChange={v => { const c = v === 'collapsed'; setSidebarCollapsed(c); setCollapsed(c); dispatchEvent(new Event('lifeos:sidebar')) }}
            options={[['expanded', 'Labels'], ['collapsed', 'Icons only']]} />
        </Pref>
      </div>
      <p className="small muted">Saved on this device only; each device keeps its own look.</p>
    </Card>
  )
}

function Pref({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return <div className="pref"><span className="field-label">{label}</span>{children}<span className="hint">{hint}</span></div>
}

function ThemeOption({ id, scheme, checked, onPick }: { id: ThemeId; scheme: 'dark' | 'light'; checked: boolean; onPick: () => void }) {
  const t = THEMES[id]
  return (
    <label className="theme-card" data-checked={checked || undefined}>
      <input type="radio" name="lifeos-theme" className="sr-only" value={id} checked={checked} onChange={onPick} aria-labelledby={`theme-${id}-name`} aria-describedby={`theme-${id}-mood`} />
      {/* miniature LifeOS rendered with this theme's real tokens */}
      <span className="theme-scope theme-preview" data-scheme={scheme} style={themeVars(id, scheme) as CSSProperties} aria-hidden="true">
        <span className="tp-side"><i className="tp-dot" /><i className="tp-nav on" /><i className="tp-nav" /><i className="tp-nav" /></span>
        <span className="tp-main">
          <span className="tp-hero"><i className="tp-line w60" /><i className="tp-line w35" /><i className="tp-btn" /><i className="tp-ring" /></span>
          <span className="tp-row"><i className="tp-card" /><i className="tp-card" /></span>
        </span>
      </span>
      <span className="theme-label"><strong id={`theme-${id}-name`}>{t.name}</strong>{checked && <Check size={15} aria-hidden="true" />}</span>
      <span className="theme-mood" id={`theme-${id}-mood`}>{t.mood}</span>
    </label>
  )
}
