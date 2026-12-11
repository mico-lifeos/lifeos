import { describe } from '../domain/recurrence'
import { weekday } from '../domain/dates'
import type { Recurrence } from '../domain/types'
import { Field } from '../ui/ui'

const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export function RecurrencePicker({ value, onChange, anchor }: { value: Recurrence | null; onChange: (r: Recurrence | null) => void; anchor: string }) {
  const freq = value?.freq ?? 'none'
  const set = (patch: Partial<Recurrence>) => onChange({ freq: 'daily', interval: 1, ...value, ...patch })
  return (
    <div className="form-grid">
      <Field label="Repeat">
        <select className="select" value={freq} onChange={e => {
          const v = e.target.value
          if (v === 'none') return onChange(null)
          set({ freq: v as Recurrence['freq'], byWeekday: v === 'weekly' && anchor ? [weekday(anchor)] : undefined })
        }}>
          <option value="none">Does not repeat</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option><option value="yearly">Yearly</option>
        </select>
      </Field>
      {value && <>
        <Field label="Every">
          <input className="input" type="number" min={1} max={99} value={value.interval} onChange={e => set({ interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })} />
        </Field>
        {value.freq === 'weekly' && (
          <fieldset className="field full" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend>On</legend>
            <div className="segmented" role="group" aria-label="Weekdays">
              {DAYS.map((d, i) => {
                const on = value.byWeekday?.includes(i) ?? false
                return <button key={i} type="button" aria-pressed={on} aria-label={DAY_NAMES[i]}
                  onClick={() => { const next = on ? value.byWeekday!.filter(x => x !== i) : [...(value.byWeekday ?? []), i]; set({ byWeekday: next.length ? next.sort() : undefined }) }}>{d}</button>
              })}
            </div>
          </fieldset>
        )}
        <Field label="Until (optional)"><input className="input" type="date" value={value.until ?? ''} min={anchor || undefined} onChange={e => set({ until: e.target.value || undefined })} /></Field>
        <p className="small muted" style={{ alignSelf: 'end' }}>{describe(value)}</p>
      </>}
    </div>
  )
}
