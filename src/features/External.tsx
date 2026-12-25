// Read-only events from a connected calendar (Claude artifact only). Shown and counted as busy time; never copied into LifeOS.
import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { useSettings } from '../data/store'
import { formatDateTime } from '../domain/dates'
import type { CalItem } from '../domain/calendar'
import type { ISODate } from '../domain/types'
import { local, usePlatform } from '../platform'
import { Dialog } from '../ui/ui'

const KEY = 'lifeos.calendars' // calendar ids chosen on this device
export const chosenCalendars = (): string[] => { try { const v = JSON.parse(local.get(KEY) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] } }
export const chooseCalendars = (ids: string[]) => { local.set(KEY, JSON.stringify(ids)); dispatchEvent(new Event('lifeos:calendars')) }

export interface External { items: CalItem[]; at: number | null; error: string | null; /** A calendar was chosen, whether or not it has answered. */ on: boolean }
const NONE = { items: [] as CalItem[], at: null as number | null, error: null as string | null }
export function useExternal(from: ISODate, to: ISODate): External {
  const { calendar } = usePlatform()
  const { timezone: tz } = useSettings()
  const [ids, setIds] = useState(chosenCalendars)
  const [state, setState] = useState(NONE)
  useEffect(() => { const on = () => setIds(chosenCalendars()); addEventListener('lifeos:calendars', on); return () => removeEventListener('lifeos:calendars', on) }, [])
  useEffect(() => {
    if (!calendar || !ids.length) return setState(NONE)
    // A failed refresh keeps what was shown; a refusal clears it.
    return calendar.watch(ids, from, to, tz, r => setState(s => ('error' in r ? { ...s, error: r.error } : { ...r, error: null })))
  }, [calendar, ids, from, to, tz])
  return { ...state, on: !!calendar && ids.length > 0 }
}

export function ExternalDialog({ item, onClose }: { item: CalItem; onClose: () => void }) {
  const { timezone: tz } = useSettings()
  return (
    <Dialog open small onClose={onClose} title={item.title} footer={<button type="button" className="btn" onClick={onClose}>Close</button>}>
      <p>{item.allDay ? 'All day' : `${formatDateTime(item.start!, tz)}${item.end ? ` to ${formatDateTime(item.end, tz)}` : ''}`}</p>
      <p className="small muted">From Google Calendar, read-only. Change it there and LifeOS follows.</p>
      {item.url && <a className="btn" href={item.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" />Open in Google Calendar</a>}
    </Dialog>
  )
}
