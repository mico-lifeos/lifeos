// One day as a road: fixed items, planned work, suggested work and the free stretches between them, in order.
import { localMinutes } from './dates'
import { layoutDay, timedOn, type CalItem } from './calendar'
import type { Proposal, Slot } from './plan'
import type { ISODate } from './types'

export type Stretch =
  | { kind: 'item'; key: string; start: number; end: number; item: CalItem; lane: number; lanes: number; past: boolean }
  | { kind: 'idea'; key: string; start: number; end: number; idea: Proposal; past: false }
  | { kind: 'free'; key: string; start: number; end: number; past: false }

/** Free time shorter than this is a pause, not a place for work. */
const SHORTEST = 15

/** `win`: the planning hours. The road grows past them for anything that lies outside. */
export function road(items: CalItem[], ideas: Proposal[], win: Slot, now: number | null, tz: string, day: ISODate): { from: number; to: number; stretches: Stretch[] } {
  const timed = layoutDay(timedOn(items, day).filter(i => i.kind !== 'deadline' && i.endMin !== undefined))
  const placed: Stretch[] = [
    ...timed.map(i => ({ kind: 'item' as const, key: i.key, start: Math.max(0, i.startMin!), end: Math.min(1440, i.endMin!), item: i, lane: i.lane, lanes: i.lanes, past: now !== null && i.endMin! <= now })),
    ...ideas.map(p => { const start = localMinutes(p.start, tz); return { kind: 'idea' as const, key: `i:${p.task.id}`, start, end: start + p.minutes, idea: p, past: false as const } }),
  ].sort((a, b) => a.start - b.start || a.end - b.end)
  const from = Math.floor(Math.min(win.start, now ?? win.start, ...placed.map(s => s.start)) / 60) * 60
  const to = Math.min(1440, Math.ceil(Math.max(win.end, now ?? 0, ...placed.map(s => s.end)) / 60) * 60)
  const stretches: Stretch[] = []
  let at = Math.max(win.start, now === null ? win.start : Math.ceil(now / 5) * 5)
  const free = (until: number) => { if (until - at >= SHORTEST) stretches.push({ kind: 'free', key: `f:${at}`, start: at, end: until, past: false }) }
  for (const s of placed) { free(Math.min(s.start, win.end)); stretches.push(s); at = Math.max(at, s.end) }
  free(win.end)
  return { from, to, stretches }
}
