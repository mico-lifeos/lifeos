// Configurable weighted-grade estimates. These are estimates, never official university grades.
//
// Category average:
//   points  = sum(scores) / sum(max) of graded items
//   average = mean of (score / max) of graded items
// Current standing = sum(w_c * avg_c) / sum(w_c) over categories that have at least one graded item.
// Required score: the single percentage p on every remaining (ungraded) item - and on categories that have
// no items yet - that makes the final grade reach the target. final(p) is linear in p, so p = (T - A) / B.
import type { Assessment, GradingCategory } from './types'

export type CategoryResult = {
  id: string; name: string; weight: number
  graded: number; total: number
  average: number | null       // 0..100+, null when nothing graded
}

export type GradeResult = {
  weightTotal: number
  weightsValid: boolean        // total within 0.01 of 100
  categories: CategoryResult[]
  uncategorised: number        // assessments without a category (ignored in the weighted grade)
  current: number | null       // estimated standing on graded work, 0..100
  gradedWeight: number         // share of the course weight already graded, 0..100
  complete: boolean            // every category has items and every item is graded
  required: Requirement | null
}

export type Requirement =
  | { kind: 'needed'; percent: number }          // average needed on remaining work
  | { kind: 'secured' }                           // target reached even with zeros on the rest
  | { kind: 'unreachable'; best: number }         // even 100% on the rest falls short
  | { kind: 'final'; final: number; met: boolean } // nothing left to grade

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d

export function computeGrades(
  cats: Pick<GradingCategory, 'id' | 'name' | 'weight'>[],
  items: Pick<Assessment, 'category_id' | 'score' | 'max_score'>[],
  method: 'points' | 'average',
  target: number | null,
): GradeResult {
  const weightTotal = round(cats.reduce((s, c) => s + Number(c.weight), 0), 3)
  const valid = cats.length > 0 && Math.abs(weightTotal - 100) < 0.01
  const W = weightTotal || 1

  // final(p) = A + B * p, built per category (p as a fraction 0..1)
  let A = 0, B = 0, curNum = 0, curDen = 0, anyRemaining = false, complete = cats.length > 0
  const categories: CategoryResult[] = cats.map(c => {
    const w = Number(c.weight) / W // normalised weight
    const mine = items.filter(i => i.category_id === c.id && Number(i.max_score) > 0)
    const graded = mine.filter(i => i.score !== null && i.score !== undefined)
    const remaining = mine.filter(i => i.score === null || i.score === undefined)
    let average: number | null = null
    if (graded.length) {
      average = method === 'points'
        ? graded.reduce((s, i) => s + Number(i.score), 0) / graded.reduce((s, i) => s + Number(i.max_score), 0)
        : graded.reduce((s, i) => s + Number(i.score) / Number(i.max_score), 0) / graded.length
      curNum += w * average
      curDen += w
    }
    if (!mine.length) {
      // No items yet: the whole category is still to come.
      B += w; anyRemaining = true; complete = false
    } else if (method === 'points') {
      const S = graded.reduce((s, i) => s + Number(i.score), 0)
      const M = mine.reduce((s, i) => s + Number(i.max_score), 0)
      const R = remaining.reduce((s, i) => s + Number(i.max_score), 0)
      A += w * (S / M); B += w * (R / M)
      if (R > 0) { anyRemaining = true; complete = false }
    } else {
      const n = mine.length
      A += w * graded.reduce((s, i) => s + Number(i.score) / Number(i.max_score), 0) / n
      B += w * remaining.length / n
      if (remaining.length) { anyRemaining = true; complete = false }
    }
    return { id: c.id, name: c.name, weight: Number(c.weight), graded: graded.length, total: mine.length,
      average: average === null ? null : round(average * 100) }
  })

  const current = curDen > 0 ? round((curNum / curDen) * 100) : null
  let required: Requirement | null = null
  if (target !== null && cats.length) {
    const T = target / 100
    if (!anyRemaining) required = { kind: 'final', final: round(A * 100), met: A + 1e-9 >= T }
    else if (A + 1e-9 >= T) required = { kind: 'secured' }
    else {
      const p = (T - A) / B
      required = p > 1 + 1e-9 ? { kind: 'unreachable', best: round((A + B) * 100) } : { kind: 'needed', percent: round(p * 100) }
    }
  }
  return {
    weightTotal, weightsValid: valid, categories,
    uncategorised: items.filter(i => !i.category_id || !cats.some(c => c.id === i.category_id)).length,
    current, gradedWeight: round(curDen * 100), complete, required,
  }
}

/** Units-weighted average of official numeric grades (e.g. 1.00–5.00). Non-numeric grades (INC, DRP) are skipped. */
export function weightedAverage(rows: { units: number | null; grade: string | null }[]): number | null {
  let num = 0, den = 0
  for (const r of rows) {
    const g = r.grade === null ? NaN : Number(r.grade)
    const u = Number(r.units ?? 0)
    if (Number.isFinite(g) && u > 0) { num += g * u; den += u }
  }
  return den ? round(num / den, 4) : null
}
