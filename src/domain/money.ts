// Manual money tracking: one-line entry, monthly limits, and what is left per day. Plain arithmetic, shown as such. No advice and no accounts.
import { daysInMonth, parts } from './dates'
import type { ISODate, MoneyBudget, MoneyEntry } from './types'

export const START_CATEGORIES = ['Food', 'Transport', 'School', 'Bills', 'Health', 'Fun', 'Other']
export interface MoneyLine { kind: 'expense' | 'income'; amount: number; category: string; note: string | null }

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Categories in use: those with a limit, then those used, then the usual ones. */
export function categories(entries: Pick<MoneyEntry, 'category' | 'kind'>[], budgets: Pick<MoneyBudget, 'category'>[]): string[] {
  return [...new Set([...budgets.map(b => b.category), ...entries.filter(e => e.kind === 'expense').map(e => e.category), ...START_CATEGORIES])]
}

/**
 * "spent 150 lunch", "₱85 jeepney", "paid 1,200.50 bills internet", "received 5000 allowance". Needs a money word or a currency sign, so
 * "150 lunch boxes" stays a task. The category is the first word when it names one, else the one used last time for the same note, else Other.
 */
export function parseMoney(text: string, entries: MoneyEntry[], budgets: MoneyBudget[], currency = 'PHP'): MoneyLine | null {
  const m = text.trim().match(/^(?:(spent|spend|paid|pay|bought)|(received|got|earned))?\s*(₱|php|[$€£¥])?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?(?![\d.,:/])\s*(php|pesos?)?\b\s*(?:(?:on|for|from)\s+)?(.*)$/iu)
  if (!m || !(m[1] || m[2] || m[3] || m[6])) return null
  const sign = m[3] ?? m[6]
  if (sign && /^(?:₱|php|pesos?)$/i.test(sign) !== (currency === 'PHP') && currency === 'PHP') return null // another currency's sign: not guessed
  if (m[1] && /^pay$/i.test(m[1]) && !sign) return null // "pay 2 bills" is something to do
  const amount = Number(m[4].replaceAll(',', '') + (m[5] ?? ''))
  if (!(amount > 0) || amount > 9_999_999_999) return null
  const kind = m[2] ? 'income' : 'expense', rest = m[7].trim().slice(0, 300)
  if (kind === 'income') return { kind, amount, category: 'Income', note: rest || null }
  const known = categories(entries, budgets), [first = '', ...more] = rest.split(/\s+/)
  const named = known.find(c => plain(c) === plain(first)) ?? known.find(c => plain(c) === plain(rest))
  if (named) return { kind, amount, category: named, note: (plain(named) === plain(rest) ? '' : more.join(' ')) || null }
  const before = rest && [...entries].filter(e => e.kind === 'expense' && e.note && plain(e.note) === plain(rest)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]
  return { kind, amount, category: before ? before.category : 'Other', note: rest || null }
}

const cents = (n: number) => Math.round(n * 100) / 100
const sum = (list: { amount: number }[]) => cents(list.reduce((n, e) => n + e.amount, 0))

export interface MonthSummary {
  income: number; spent: number
  rows: { category: string; spent: number; limit: number | null; left: number | null; budget?: MoneyBudget }[]
  /** Over the categories that have a limit only. */
  limit: number; limited: number; left: number
  /** `left` divided by the days that remain, today included. Null for a month that is not the current one, or without limits. */
  perDay: number | null; daysLeft: number
}
export function monthSummary(entries: MoneyEntry[], budgets: MoneyBudget[], month: string, today: ISODate): MonthSummary {
  const mine = entries.filter(e => e.entry_date.startsWith(month)), out = mine.filter(e => e.kind === 'expense')
  const names = [...new Set([...budgets.map(b => b.category), ...out.map(e => e.category)])]
  const rows = names.map(category => {
    const budget = budgets.find(b => b.category === category), spent = sum(out.filter(e => e.category === category)), limit = budget?.monthly_limit ?? null
    return { category, spent, limit, left: limit === null ? null : cents(limit - spent), budget }
  }).sort((a, b) => Number(b.limit !== null) - Number(a.limit !== null) || b.spent - a.spent || a.category.localeCompare(b.category))
  const limit = cents(budgets.reduce((n, b) => n + b.monthly_limit, 0)), limited = cents(rows.filter(r => r.limit !== null).reduce((n, r) => n + r.spent, 0))
  const { y, m, day } = parts(today), current = today.startsWith(month), daysLeft = current ? daysInMonth(y, m) - day + 1 : 0
  const left = cents(limit - limited)
  return { income: sum(mine.filter(e => e.kind === 'income')), spent: sum(out), rows, limit, limited, left, daysLeft, perDay: current && budgets.length ? Math.floor((Math.max(0, left) / daysLeft) * 100) / 100 : null }
}

export function formatMoney(n: number, currency: string): string {
  try { return new Intl.NumberFormat('en-PH', { style: 'currency', currency, minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n) }
  catch { return `${currency} ${n.toFixed(2)}` } // a code this browser does not know
}
