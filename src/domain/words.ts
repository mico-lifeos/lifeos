// Small helpers for the sentences on screen.
const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve']
/** “Three”, at the start of a sentence; figures from thirteen on. */
export const words = (n: number) => NUMBERS[n] ?? String(n)
export const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`
/** A percentage or points with one decimal at most: 87.5, 90. */
export const pc = (n: number) => String(Math.round(n * 10) / 10)
/** A text of at most `max` characters, with an ellipsis where it was cut. */
export const cut = (s: string, max = 160) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s)
/** Letters and digits only, for comparing names that are written a little differently. */
export const plain = (s: string | null | undefined) => (s ?? '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '')
export const cap = (s: string) => s && s[0].toUpperCase() + s.slice(1)
const small = (s: string) => s && s[0].toLowerCase() + s.slice(1)
/** Reasons as one part of a sentence, strongest first. */
export const because = (why: string[], start = true) => why.map((w, i) => (i || !start ? small(w) : w)).join(', ')
