// One reading of everything on screen: the rows, the owner's settings, outside calendars and the clock. Pages ask this, so no two of them can disagree.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSettings, useTables } from '../data/store'
import { today } from '../domain/dates'
import { paceFactor } from '../domain/insights'
import type { ISODate } from '../domain/types'
import { WORLD_TABLES, view, type View, type WorldData } from '../domain/view'
import { local } from '../platform'
import { useNow } from '../views/useNow'
import { useBriefing, type Brief } from './brief'
import { useSources, type External } from './sources'

const PACE = 'lifeos.pace'
export interface World { v: View; ready: boolean; error: unknown; /** The records are here, but one of them makes the reading fail. `v` is empty then. */ fault: Error | null; refetch: () => void; external: External; brief: Brief
  /** How long work really takes against the estimates, and whether plans use it. */ factor: number; ownPace: boolean; setOwnPace: (on: boolean) => void
  /** “Not now”: leaves the suggestions until the page is loaded again. */ putAside: (id: string) => void
  /** Outside calendars are read for these days too. */ reach: (span: [ISODate, ISODate] | null) => void }
const NOTHING = Object.fromEntries(WORLD_TABLES.map(t => [t, []])) as unknown as WorldData
const Ctx = createContext<World | null>(null)
export const useWorld = () => useContext(Ctx)!

export function WorldProvider({ children }: { children: ReactNode }) {
  const { data, ready: loaded, error, refetch } = useTables(...WORLD_TABLES)
  const settings = useSettings(), now = useNow(30_000), tz = settings.timezone, d0 = today(tz, now)
  const [span, setSpan] = useState<[ISODate, ISODate] | null>(null)
  const external = useSources(d0, now, tz, data.tasks, span)
  const [ownPace, set] = useState(() => local.get(PACE) === 'own')
  const [skip, setSkip] = useState<ReadonlySet<string>>(() => new Set())
  const factor = useMemo(() => paceFactor(data.tasks, data.focus_sessions), [data.tasks, data.focus_sessions])
  const { v, fault } = useMemo(() => {
    const more = { now, tz, settings, pace: ownPace ? factor : 1, skip }
    try { const v = view({ data, external: external.items, ...more }); v.day(); v.counts(); return { v, fault: null } } // the frame itself needs both: a record that breaks them must not take it down
    catch (e) { return { v: view({ data: NOTHING, ...more }), fault: e instanceof Error ? e : new Error(String(e)) } } // the frame stays, so a backup can still be saved
  }, [data, now, tz, settings, external.items, ownPace, factor, skip])
  const ready = loaded && external.ready && !fault
  const more = useMemo(() => ({ putAside: (id: string) => setSkip(s => new Set(s).add(id)), setOwnPace: (on: boolean) => { local.set(PACE, on ? 'own' : ''); set(on) }, reach: setSpan }), [])
  const brief = useBriefing(v, external, ready)
  const world = useMemo(() => ({ v, ready, error, fault, refetch, external, brief, factor, ownPace, ...more }), [v, ready, error, fault, refetch, external, brief, factor, ownPace, more])
  return <Ctx.Provider value={world}>{children}</Ctx.Provider>
}
/** A page that shows other days asks for the outside events of those days, as long as it is open. */
export function useReach(from: ISODate, to: ISODate) { const { reach } = useWorld(); useEffect(() => { reach([from, to]); return () => reach(null) }, [from, to, reach]) }
