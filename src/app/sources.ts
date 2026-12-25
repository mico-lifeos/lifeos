// Outside calendars and Google Classroom. Where this device can read a calendar itself (inside Claude) it does so every quarter of an hour; elsewhere the server part does.
// Kept in LifeOS are title, times, place, link and status, so that it can say what is new and still knows the day when Google does not answer. Notes and guests are never kept.
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { keepReading, sweep } from '../data/keep'
import { useBackend, useTables } from '../data/store'
import type { CalItem } from '../domain/calendar'
import { addDays, localDate } from '../domain/dates'
import { AHEAD, applied, health, outcome, outside, stateId, type Health } from '../domain/sources'
import type { ISODate, SourceItem, SourceState, Task } from '../domain/types'
import { local, setPlatform, usePlatform } from '../platform'
import { toast } from '../ui/toast'

export interface External {
  /** Outside events and deadlines as the calendar draws them. */ items: CalItem[]
  rows: SourceItem[]; states: SourceState[]
  /** A source is connected, whether or not it has answered. */ on: boolean
  /** The last day Google Calendar was read for; '' when it never answered, null when none is connected. */ to: ISODate | '' | null
  /** A source that needs the owner, or that has not been read for half a day. A short hiccup is no news. */ trouble: Health | null
  /** Asks every source now. Null where this device cannot. */ check: (() => Promise<void>) | null; checking: boolean
  /** The first answer or failure is in, so a briefing may be made. */ settled: boolean
}

const OLD = 'lifeos.calendars', SWEPT = 'lifeos.swept', MIN = 60_000
const oldChoice = (): string[] => { try { const v = JSON.parse(local.get(OLD) ?? '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : [] } catch { return [] } }

/** The server part, once it has answered that it is there. It is asked only where that matters. `open`: the answer is not in yet. */
export function useServer(when: boolean) {
  const { google: server } = useBackend(), { google } = usePlatform(), [known, setKnown] = useState(false)
  useEffect(() => { if (when && server && !google && !known) void server.ready().then(ok => { if (ok) setPlatform({ google: server }); setKnown(true) }) }, [when, server, google, known])
  return { google, open: when && !!server && !google && !known }
}

/** `span`: the days a page shows. Those beyond the next two weeks are read for the page and not kept. */
export function useSources(d0: ISODate, now: Date, tz: string, tasks: Task[], span: [ISODate, ISODate] | null): External & { ready: boolean } {
  const backend = useBackend(), qc = useQueryClient(), { calendar, surface } = usePlatform()
  const { data: { source_items: kept, source_state: noted }, ready, error } = useTables('source_items', 'source_state')
  const id = calendar && stateId('google_calendar', calendar.account), state = noted.find(s => s.id === id), last = addDays(d0, AHEAD)
  const served = noted.filter(s => s.enabled && s.source !== 'classroom_list' && s.id !== id), { google, open } = useServer(served.length > 0)
  const on = useMemo(() => (state?.enabled ? state.containers.filter(c => c.on).map(c => ({ id: c.id, name: c.name })) : []), [state]), which = on.map(c => c.id).join('\n')
  const reads = !!calendar && on.length > 0, refused = state?.status === 'refused' // asking again unasked would only repeat Claude's question
  const beyond = span && (span[0] < d0 || span[1] > last) ? span : null, [a, b] = beyond ?? ['', '']

  const fresh = useRef(false)
  const read = async (from: ISODate, to: ISODate) => ({ ...(await calendar!.read(on, from, to, tz, fresh.current)), window: { from, to } })
  const near = useQuery({ queryKey: ['outside', which, d0, last, tz], queryFn: () => read(d0, last), enabled: reads && !refused, staleTime: 5 * MIN, refetchInterval: 15 * MIN, retry: false })
  const far = useQuery({ queryKey: ['outside', which, a, b, tz], queryFn: () => read(a, b), enabled: reads && !refused && !!beyond, staleTime: 5 * MIN, refetchInterval: false, retry: false, placeholderData: keepPreviousData })

  // ---------------------------------------------------------------- keeping it
  const refresh = useCallback(() => Promise.all(['source_items', 'source_state', 'briefings'].map(t => qc.invalidateQueries({ queryKey: ['table', t] }))), [qc]), queue = useRef<Promise<unknown>>(Promise.resolve())
  useEffect(() => { const r = near.data; if (r && id) queue.current = queue.current.then(() => keepReading(backend, id, r, tz)).then(wrote => { if (wrote) refresh() }, () => {}) }, [near.data, id, backend, tz, refresh]) // not saved: the next reading tries again
  // The server part reads once a day by itself. While LifeOS is open, half an hour is old enough to ask again, but not where only the owner can help.
  const old = served.some(s => s.status !== 'signed_out' && s.status !== 'refused' && +now - Date.parse(s.tried_at ?? '1970-01-01') > 30 * MIN), [tried, setTried] = useState(false)
  useEffect(() => { if (google && old) void google.refresh().then(refresh, () => {}).then(() => setTried(true)) }, [google, old, refresh])
  useEffect(() => { // LifeOS 3 kept the choice of calendars on each device
    const old = oldChoice()
    if (!calendar || !id || !ready || error || state || !old.length) return
    void calendar.calendars().catch(() => []).then(list => backend.insert('source_state', [{ id, source: 'google_calendar', account: calendar.account, containers: old.map(c => ({ id: c, name: list.find(x => x.id === c)?.name ?? 'Calendar', on: true, subject_id: null })) }])).then(() => { local.set(OLD, '[]'); refresh() }, () => {})
  }, [calendar, id, ready, error, state, backend, refresh])
  useEffect(() => { // once a day, what is long past leaves LifeOS
    if (!ready || error || local.get(SWEPT) === d0) return
    const t = setTimeout(async () => {
      try {
        const went = await sweep(backend, d0, tz)
        local.set(SWEPT, d0)
        if (went) refresh()
      } catch { /* tomorrow is soon enough */ }
    }, 30_000)
    return () => clearTimeout(t)
  }, [ready, error, d0, tz, backend, refresh])

  // ---------------------------------------------------------------- showing it
  const live = near.data, other = far.data
  const states = useMemo(() => (live && state && Date.parse(live.at) > Date.parse(state.tried_at ?? '1970-01-01') ? noted.map(s => (s === state ? { ...s, ...outcome(s, live) } : s)) : noted), [noted, state, live])
  const rows = useMemo(() => {
    if (!state) return kept
    const of = { tz, source: state.source, account: state.account }, first = live ? applied(kept, { ...of, ...live, before: state.cursors }) : kept
    return other ? applied(first, { ...of, ...other, before: {} }) : first
  }, [kept, state, live, other, tz])
  const items = useMemo(() => outside(rows, states, tasks, tz), [rows, states, tasks, tz])
  const used = states.filter(s => s.enabled && s.containers.some(c => c.on)), calendars = used.filter(s => s.source === 'google_calendar')
  const soonest = calendars.map(s => (s.ok_at ? addDays(localDate(s.ok_at, tz), AHEAD) : '')).sort()[0] ?? null
  const to = soonest !== null && beyond && other && !other.problem && other.window.to > soonest && other.window.from <= addDays(soonest || d0, 1) ? other.window.to : soonest
  const trouble = useMemo(() => used.filter(s => s.source !== 'classroom_list').map(s => health(s, now, tz)).find(h => h.act === 'sign in' || (h.act && (!h.at || +now - Date.parse(h.at) > 12 * 60 * MIN))) ?? null, [states, now, tz]) // eslint-disable-line react-hooks/exhaustive-deps

  const [asking, setAsking] = useState(false), again = near.refetch, more = far.refetch
  const ask = useCallback(async () => {
    fresh.current = true
    setAsking(true)
    try { await Promise.all([reads && again(), reads && beyond && more(), google?.refresh().catch((e: Error) => { toast({ tone: 'error', message: e.message }) })]) } finally { fresh.current = false; setAsking(false); void refresh() }
  }, [reads, !beyond, again, more, google, refresh]) // eslint-disable-line react-hooks/exhaustive-deps
  const [waited, setWaited] = useState(false)
  useEffect(() => { const t = setTimeout(() => setWaited(true), 20_000); return () => clearTimeout(t) }, [])
  const expects = calendars.some(s => (calendar ? s.id === id : surface === 'claude')) // inside Claude the connector can take some seconds to appear
  const settled = waited || ((ready || !!error) && (!expects || refused || near.isFetched) && !open && !(google && old && !tried)), check = reads || google ? ask : null, checking = asking || near.isFetching
  return useMemo(() => ({ items, rows, states, on: used.length > 0, to, trouble, check, checking, settled, ready: ready || !!error }), [items, rows, states, to, trouble, check, checking, settled, ready, error]) // eslint-disable-line react-hooks/exhaustive-deps
}
