// Stable ids for rows that must exist at most once (the next occurrence of a series, one habit log per day).
// Two devices that create the same thing at the same moment then write the same row instead of two.

/** A UUID (version 8) derived from text. 128-bit cyrb hash: for uniqueness only, not for security. */
export function stableId(...parts: string[]): string {
  const s = parts.join('\u001f')
  let a = 1779033703, b = 3144134277, c = 1013904242, d = 2773480762
  for (let i = 0; i < s.length; i++) {
    const k = s.charCodeAt(i)
    a = b ^ Math.imul(a ^ k, 597399067); b = c ^ Math.imul(b ^ k, 2869860233)
    c = d ^ Math.imul(c ^ k, 951274213); d = a ^ Math.imul(d ^ k, 2716044179)
  }
  a = Math.imul(c ^ (a >>> 18), 597399067); b = Math.imul(d ^ (b >>> 22), 2869860233)
  c = Math.imul(a ^ (c >>> 17), 951274213); d = Math.imul(b ^ (d >>> 19), 2716044179)
  a ^= b ^ c ^ d; b ^= a; c ^= a; d ^= a
  const h = [a, b, c, d].map(n => (n >>> 0).toString(16).padStart(8, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20)}`
}

/** JSON with sorted keys: stores may return nested objects with their keys in another order. */
export const canonical = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x))
