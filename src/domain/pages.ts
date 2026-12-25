// Puts the loose pieces of text on a PDF page back into lines and table cells.
import type { Line } from './syllabus'

/** One piece of text: its left edge, baseline (up is more), width and letter size. */
export interface Bit { text: string; x: number; y: number; w: number; h: number }
interface Cell { x: number; end: number; text: string }

/** A gap wider than most of a letter's height is the border of a cell and becomes a tab. A line that only goes on with cells of the row above joins them. */
export function linesOf(bits: Bit[], page: number): Line[] {
  const rows: { y: number; h: number; bits: Bit[] }[] = []
  for (const b of bits.filter(b => b.text.trim() && b.h > 0).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.at(-1)
    if (row && row.y - b.y <= Math.min(row.h, b.h) * .45) row.bits.push(b); else rows.push({ y: b.y, h: b.h, bits: [b] })
  }
  const right = Math.max(0, ...bits.map(b => b.x + b.w)), out: { y: number; h: number; cells: Cell[] }[] = []
  for (const { y, h, bits } of rows) {
    const line: Cell[] = []
    for (const b of bits.sort((a, b) => a.x - b.x)) {
      const last = line.at(-1), gap = last ? b.x - last.end : 0
      if (!last || gap > .85 * b.h) line.push({ x: b.x, end: b.x + b.w, text: b.text.trim() })
      else { last.text += (gap > .12 * b.h || /^\s/.test(b.text) ? ' ' : '') + b.text.trim(); last.end = Math.max(last.end, b.x + b.w) }
    }
    const above = out.at(-1), into = above && above.cells.length > 1 && above.y - y < 1.75 * h ? line.map(c => {
      const k = above.cells.findIndex((p, k) => k > 0 && Math.abs(p.x - c.x) < .8 * h); if (k < 0) return null
      // Only a word that had no room left in the cell above has been wrapped.
      const word = (c.end - c.x) * (c.text.indexOf(' ') + 1 || c.text.length) / c.text.length
      return above.cells[k].end + word > (above.cells[k + 1]?.x ?? right) - 1.2 * h ? k : null
    }) : [null]
    if (above && into.every(k => k !== null)) { line.forEach((c, i) => { const p = above.cells[into[i]!]; p.text += ` ${c.text}`; p.end = c.end }); above.y = y } else out.push({ y, h, cells: line })
  }
  return out.map((r, i) => ({ text: r.cells.map(c => c.text.replace(/\s+/g, ' ')).join('\t'), page, line: i + 1 }))
}
