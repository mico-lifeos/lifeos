// One reading of everything on screen: the rows, the owner's settings, outside calendars and the clock. Pages ask this, so no two of them can disagree.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSettings, useTables } from '../data/store'
import { addDays, today } from '../domain/dates'
import { paceFactor } from '../domain/insights'
import type { ISODate } from '../domain/types'
import { WORLD_TABLES, view, type View } from '../domain/view'
import { useExternal, type External } from '../features/External'
import { local } from '../platform'
import { useNow } from '../views/useNow'

const PACE = 'lifeos.pace'
export interface World { v: View; ready: boolean; error: unknown; refetch: () => void; external: External
  /** How long work really takes against the estimates, and whether plans use it. */ factor: number; ownPace: boolean; setOwnPace: (on: boolean) => void
  /** “Not now”: leaves the suggestions until the page is loaded again. */ putAside: (id: string) => void
  /** Outside calendars are read for these days. */ reach: (from: ISODate, to: ISODate) => void }
const Ctx = createContext<World | null>(null)
export const useWorld = () => useContext(Ctx)!

export function WorldProvider({ children }: { children: ReactNode }) {
  const { data, ready, error, refetch } = useTables(...WORLD_TABLES)
  const settings = useSettings(), now = useNow(30_000), tz = settings.timezone, d0 = today(tz, now)
  const [span, setSpan] = useState<[ISODate, ISODate] | null>(null)
  const from = span && span[0] < d0 ? span[0] : d0, far = addDays(d0, 14), to = span && span[1] > far ? span[1] : far
  const external = useExternal(from, to)
  const [ownPace, set] = useState(() => local.get(PACE) === 'own')
  const [skip, setSkip] = useState<ReadonlySet<string>>(() => new Set())
  const factor = useMemo(() => paceFactor(data.tasks, data.focus_sessions), [data.tasks, data.focus_sessions])
  const v = useMemo(() => view({ data, now, tz, settings, external: external.items, pace: ownPace ? factor : 1, skip }), [data, now, tz, settings, external.items, ownPace, factor, skip])
  const more = useMemo(() => ({ putAside: (id: string) => setSkip(s => new Set(s).add(id)), setOwnPace: (on: boolean) => { local.set(PACE, on ? 'own' : ''); set(on) }, reach: (a: ISODate, b: ISODate) => setSpan(s => (s && s[0] === a && s[1] === b ? s : [a, b])) }), [])
  const world = useMemo(() => ({ v, ready, error, refetch, external, factor, ownPace, ...more }), [v, ready, error, refetch, external, factor, ownPace, more])
  return <Ctx.Provider value={world}>{children}</Ctx.Provider>
}
/** A page that shows other days asks for the outside events of those days. */
export function useReach(from: ISODate, to: ISODate) { const { reach } = useWorld(); useEffect(() => reach(from, to), [from, to, reach]) }
