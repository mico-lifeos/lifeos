// Academic requirement lifecycle. Work state (tasks.status) and submission state (academic_requirements)
// are stored separately, so "completed" never implies "submitted". The stage is derived from both.
import type { AcademicRequirement, SubmissionState, Task, TaskStatus } from './types'

export const STAGES = ['not_started', 'in_progress', 'completed', 'submitted', 'confirmed', 'graded'] as const
export type Stage = (typeof STAGES)[number]
export const STAGE_LABEL: Record<Stage, string> = {
  not_started: 'Not started', in_progress: 'In progress', completed: 'Work completed', submitted: 'Submitted', confirmed: 'Submission confirmed', graded: 'Graded',
}

export function stageOf(t: Pick<Task, 'status'>, r: Pick<AcademicRequirement, 'submission_state'> | undefined): Stage {
  const s = r?.submission_state ?? 'not_submitted'
  if (s !== 'not_submitted') return s
  if (t.status === 'completed' || t.status === 'archived') return 'completed'
  if (t.status === 'in_progress' || t.status === 'waiting') return 'in_progress'
  return 'not_started'
}

/** Field changes that move a requirement to a stage. */
export function toStage(stage: Stage, t: Pick<Task, 'status' | 'completed_at'>, r: Pick<AcademicRequirement, 'submitted_at'> | undefined, nowIso: string):
  { task: { status: TaskStatus; completed_at: string | null }; req: { submission_state: SubmissionState; submitted_at: string | null } } {
  const workDone = ['completed', 'submitted', 'confirmed', 'graded'].includes(stage)
  const status: TaskStatus = workDone ? 'completed' : stage === 'in_progress' ? 'in_progress' : 'todo'
  const submission: SubmissionState = workDone && stage !== 'completed' ? (stage as SubmissionState) : 'not_submitted'
  return {
    task: { status, completed_at: workDone ? (t.status === 'completed' && t.completed_at ? t.completed_at : nowIso) : null },
    req: { submission_state: submission, submitted_at: submission === 'not_submitted' ? null : (r?.submitted_at ?? nowIso) },
  }
}
