import { describe, expect, it } from 'vitest'
import { stageOf, toStage } from './academics'

describe('requirement lifecycle', () => {
  it('keeps completed and submitted distinct', () => {
    expect(stageOf({ status: 'completed' }, { submission_state: 'not_submitted' })).toBe('completed')
    expect(stageOf({ status: 'completed' }, { submission_state: 'submitted' })).toBe('submitted')
    expect(stageOf({ status: 'todo' }, undefined)).toBe('not_started')
    expect(stageOf({ status: 'waiting' }, undefined)).toBe('in_progress')
  })
  it('maps stages to fields', () => {
    const now = '2026-12-11T00:00:00Z'
    expect(toStage('completed', { status: 'todo', completed_at: null }, undefined, now))
      .toEqual({ task: { status: 'completed', completed_at: now }, req: { submission_state: 'not_submitted', submitted_at: null } })
    expect(toStage('confirmed', { status: 'completed', completed_at: 'earlier' }, { submitted_at: 'sub' }, now))
      .toEqual({ task: { status: 'completed', completed_at: 'earlier' }, req: { submission_state: 'confirmed', submitted_at: 'sub' } })
    expect(toStage('in_progress', { status: 'completed', completed_at: 'x' }, { submitted_at: 'sub' }, now))
      .toEqual({ task: { status: 'in_progress', completed_at: null }, req: { submission_state: 'not_submitted', submitted_at: null } })
  })
})
