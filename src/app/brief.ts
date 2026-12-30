// Makes this morning's briefing when LifeOS is opened after the chosen time, and keeps it. The server part, where it is switched on, makes it at that minute.
// The day's row is the lock for both: whoever writes it first has made it, and a day has one briefing.
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useBackend, useSettings, useTables } from '../data/store'
import { briefDue, isQuiet, makeBriefing, type BriefContent } from '../domain/briefing'
import { stableId } from '../domain/ids'
import type { Briefing } from '../domain/types'
import type { View } from '../domain/view'
import { platform } from '../platform'
import type { External } from './sources'

export interface Brief {
  /** Newest first. */ rows: Briefing[]; /** This morning's, when it exists. */ today: Briefing | null
  /** Made just now, but it could not be kept. */ loose: BriefContent | null
  /** The day's first one is on its way: its line keeps its place, so nothing jumps when it stands there. */ coming: boolean
  making: boolean; /** Makes it now, also when there is one already. */ make: () => Promise<void>
}
const RETRY = 5 * 60_000
export const hasContent = (b: Briefing | null): b is Briefing & { content: BriefContent; made_at: string } => !!b?.made_at && b.content?.v === 1

export function useBriefing(v: View, external: External, ready: boolean): Brief {
  const backend = useBackend(), qc = useQueryClient(), { brief: settings } = useSettings(), { data, ready: loaded, error } = useTables('briefings')
  const rows = useMemo(() => [...data.briefings].sort((a, b) => b.day.localeCompare(a.day)), [data.briefings]), today = rows.find(b => b.day === v.D0) ?? null
  const [making, setMaking] = useState(false), [loose, setLoose] = useState<{ content: BriefContent; at: number } | null>(null)
  const latest = useRef({ v, external, rows, settings }), busy = useRef(false)
  latest.current = { v, external, rows, settings }

  const make = useCallback(async (by: 'open' | 'you') => {
    if (busy.current) return
    busy.current = true
    setMaking(true)
    if (by === 'you') { // asked for by hand: with what the sources say now, not with what they said some minutes ago
      await latest.current.external.check?.().catch(() => {})
      await Promise.all(['source_items', 'source_state'].map(t => qc.refetchQueries({ queryKey: ['table', t] }))).catch(() => {})
      await new Promise(r => setTimeout(r, 50)) // one drawing later, `latest` holds the new rows
    }
    const { v, external, rows, settings } = latest.current, day = v.D0, { state, content } = makeBriefing(v, { items: external.rows, states: external.states, past: rows })
    const own = async () => (await backend.list('briefings')).find(b => b.day === day) ?? null
    try {
      const mine = await own(), at = new Date().toISOString()
      if (by === 'you' || briefDue(settings, mine, new Date(), v.tz)) {
        const row = { state, made_by: by, tries: Math.min(100, (mine?.tries ?? 0) + 1), tried_at: at, made_at: at, error: null, content }
        if (mine) await backend.update('briefings', mine.id, row, mine.updated_at)
        else await backend.insert('briefings', [{ id: stableId('briefing', day), day, ...row }])
        if (by === 'open' && settings.notify && !isQuiet(settings, v.minute)) void platform().notify(`Your morning briefing: ${content.say[0]}`)
      }
      setLoose(null)
    } catch { // another device may have been faster: then its briefing stands
      setLoose((await own().catch(() => null))?.content ? null : { content, at: Date.now() })
    } finally { // first the saved row, then the release: otherwise it would still look due and be made twice
      await qc.invalidateQueries({ queryKey: ['table', 'briefings'] }).catch(() => {})
      busy.current = false
      setMaking(false)
    }
  }, [backend, qc])

  // Nothing is written by itself into a LifeOS that is still empty: there is nothing to report either.
  const open = ready && loaded && !error && v.moment().kind !== 'empty' && briefDue(settings, today, v.now, v.tz) && !(loose && +v.now - loose.at < RETRY), due = open && external.settled && !making, coming = open && !today && !loose
  useEffect(() => { if (due) void make('open') }, [due, make])
  return useMemo(() => ({ rows, today, loose: loose && loose.content.day === v.D0 ? loose.content : null, coming, making, make: () => make('you') }), [rows, today, loose, v.D0, coming, making, make])
}
