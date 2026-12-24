// Order and visibility of the sections below the road on Now. Unknown ids are dropped and new sections appear in their default place, so an old saved layout keeps working.
import type { TodayLayout } from './types'

export const TODAY_CARDS = {
  work: ['For today', 'main'], reviews: ['Reviews due', 'main'], done: ['Done today', 'main'],
  upcoming: ['Deadlines', 'side'], habits: ['Habits', 'side'], inbox: ['Inbox', 'side'], projects: ['Projects without a next step', 'side'],
} as const
export type CardId = keyof typeof TODAY_CARDS
const ALL = Object.keys(TODAY_CARDS) as CardId[]
export const column = (id: CardId) => TODAY_CARDS[id][1]

export function resolveLayout(l: TodayLayout | null): { order: CardId[]; hidden: Set<CardId> } {
  const known = (l?.order ?? []).filter((x, i, a): x is CardId => ALL.includes(x as CardId) && a.indexOf(x) === i)
  const order = [...known]
  for (const id of ALL) if (!order.includes(id)) { // after its default predecessor that is present
    const before = ALL.slice(0, ALL.indexOf(id)).reverse().find(x => order.includes(x))
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id)
  }
  return { order, hidden: new Set((l?.hidden ?? []).filter((x): x is CardId => ALL.includes(x as CardId))) }
}
/** Moves a card past its neighbour in the same column. */
export function moveCard(order: CardId[], id: CardId, by: 1 | -1): CardId[] {
  const same = order.filter(x => column(x) === column(id)), other = same[same.indexOf(id) + by]
  if (!other) return order
  return order.map(x => (x === id ? other : x === other ? id : x))
}
