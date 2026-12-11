// Column defaults mirrored from the migration. Used for optimistic rows and the demo backend.
import type { TableName, Tables } from './types'

export const DEFAULTS: { [T in TableName]: Partial<Tables[T]> } = {
  tasks: { kind: 'task', notes: null, status: 'todo', priority: 0, category_id: null, project_id: null, subject_id: null, topic_id: null,
    parent_id: null, due_date: null, due_at: null, scheduled_start: null, scheduled_end: null, estimate_min: null, focus_date: null,
    recurrence: null, series_id: null, links: [], sort_order: 0, completed_at: null },
  academic_requirements: { requirement_type: 'assignment', submission_state: 'not_submitted', submitted_at: null, submission_url: null },
  events: { kind: 'event', notes: null, location: null, category_id: null, subject_id: null, all_day: false, start_at: null, end_at: null,
    start_date: null, end_date: null, recurrence: null, exdates: [], external_source: null, external_id: null, external_etag: null },
  inbox_items: { kind: 'note', url: null, processed_at: null, outcome: null },
  projects: { description: null, objective: null, category_id: null, subject_id: null, status: 'active', priority: 0, deadline: null,
    links: [], notes: null, completed_at: null },
  milestones: { due_date: null, completed_at: null, sort_order: 0 },
  categories: { color: 'gray', sort_order: 0 },
  terms: { school_year: null, start_date: null, end_date: null, is_current: false },
  subjects: { term_id: null, code: null, professor: null, units: null, color: 'blue', grading_method: 'points', target_percent: null,
    official_grade: null, notes: null, archived: false },
  grading_categories: { sort_order: 0 },
  assessments: { category_id: null, task_id: null, score: null, graded_on: null },
  study_topics: { status: 'not_started', step: 0, last_reviewed_on: null, next_review_on: null },
  user_settings: { display_name: null, timezone: 'Asia/Manila', week_start: 1, appearance: 'system', default_calendar_view: 'week',
    default_priority: 0, review_ladder: [1, 3, 7, 14, 30], reminders_enabled: true },
}
