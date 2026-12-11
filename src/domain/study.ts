// Spaced review on a fixed, user-editable ladder (default 1, 3, 7, 14, 30 days). Deterministic; no AI.
import { addDays } from './dates'
import type { ISODate, StudyTopic } from './types'

export const DEFAULT_LADDER = [1, 3, 7, 14, 30]

/**
 * Result of reviewing a topic today.
 * 'good'  -> climb one step; past the last step the topic is mastered (no further reviews).
 * 'again' -> back to the first step.
 */
export function review(topic: Pick<StudyTopic, 'step'>, outcome: 'good' | 'again', todayDate: ISODate, ladder = DEFAULT_LADDER):
  Pick<StudyTopic, 'step' | 'status' | 'last_reviewed_on' | 'next_review_on'> {
  const steps = ladder.length ? ladder : DEFAULT_LADDER
  if (outcome === 'again') return { step: 0, status: 'learning', last_reviewed_on: todayDate, next_review_on: addDays(todayDate, steps[0]) }
  const step = topic.step + 1
  if (step > steps.length) return { step, status: 'mastered', last_reviewed_on: todayDate, next_review_on: null }
  return { step, status: 'reviewing', last_reviewed_on: todayDate, next_review_on: addDays(todayDate, steps[step - 1]) }
}

export const isDue = (t: Pick<StudyTopic, 'next_review_on' | 'status'>, todayDate: ISODate) =>
  t.status !== 'mastered' && !!t.next_review_on && t.next_review_on <= todayDate
