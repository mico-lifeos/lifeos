// Row types mirror supabase/migrations. Dates: 'YYYY-MM-DD' strings; timestamps: ISO strings.

export type ISODate = string
export type ISOTime = string
export type Priority = 0 | 1 | 2 | 3 | 4
export type Link = { label?: string; url: string }

export interface Recurrence {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly'
  interval: number
  /** 0 = Sunday … 6 = Saturday. Weekly only; defaults to the anchor's weekday. */
  byWeekday?: number[]
  /** Last allowed occurrence date, inclusive. */
  until?: ISODate
  /** Series anchor; keeps weekly-interval and month-end rules stable across occurrences. */
  anchor?: ISODate
}

interface Base { id: string; user_id?: string; created_at: ISOTime; updated_at: ISOTime }

export type TaskStatus = 'inbox' | 'todo' | 'in_progress' | 'waiting' | 'completed' | 'archived'
export type TaskKind = 'task' | 'requirement' | 'study'

export interface Task extends Base {
  kind: TaskKind
  title: string
  notes: string | null
  status: TaskStatus
  priority: Priority
  category_id: string | null
  project_id: string | null
  subject_id: string | null
  topic_id: string | null
  parent_id: string | null
  due_date: ISODate | null
  due_at: ISOTime | null
  scheduled_start: ISOTime | null
  scheduled_end: ISOTime | null
  estimate_min: number | null
  focus_date: ISODate | null
  recurrence: Recurrence | null
  series_id: string | null
  links: Link[]
  sort_order: number
  completed_at: ISOTime | null
}

export type RequirementType = 'assignment' | 'quiz' | 'exam' | 'project' | 'lab' | 'report' | 'recitation' | 'other'
export type SubmissionState = 'not_submitted' | 'submitted' | 'confirmed' | 'graded'

export interface AcademicRequirement {
  task_id: string
  user_id?: string
  requirement_type: RequirementType
  submission_state: SubmissionState
  submitted_at: ISOTime | null
  submission_url: string | null
  created_at: ISOTime
  updated_at: ISOTime
}

export type EventKind = 'event' | 'class' | 'exam'
export interface CalendarEvent extends Base {
  kind: EventKind
  title: string
  notes: string | null
  location: string | null
  category_id: string | null
  subject_id: string | null
  all_day: boolean
  start_at: ISOTime | null
  end_at: ISOTime | null
  start_date: ISODate | null
  end_date: ISODate | null
  recurrence: Recurrence | null
  exdates: ISODate[]
  external_source: 'google' | null
  external_id: string | null
  external_etag: string | null
}

export type InboxKind = 'note' | 'task' | 'idea' | 'url' | 'academic' | 'project' | 'reminder'
export interface InboxItem extends Base {
  kind: InboxKind
  content: string
  url: string | null
  processed_at: ISOTime | null
  outcome: 'task' | 'event' | 'project' | 'requirement' | 'note' | 'money' | 'archived' | null
}

export type ProjectStatus = 'planned' | 'active' | 'on_hold' | 'completed' | 'archived'
export interface Project extends Base {
  name: string
  description: string | null
  objective: string | null
  category_id: string | null
  subject_id: string | null
  status: ProjectStatus
  priority: Priority
  deadline: ISODate | null
  links: Link[]
  notes: string | null
  completed_at: ISOTime | null
  goal_id: string | null
}

export interface Milestone extends Base {
  project_id: string
  title: string
  due_date: ISODate | null
  completed_at: ISOTime | null
  sort_order: number
}

export const COLORS = ['gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink'] as const
export type Color = (typeof COLORS)[number]

export interface Category extends Base { name: string; color: Color; sort_order: number }

export interface Term extends Base {
  name: string
  school_year: string | null
  start_date: ISODate | null
  end_date: ISODate | null
  is_current: boolean
}

export interface Subject extends Base {
  term_id: string | null
  code: string | null
  name: string
  professor: string | null
  units: number | null
  color: Color
  grading_method: 'points' | 'average'
  target_percent: number | null
  official_grade: string | null
  notes: string | null
  /** What the course wants its students to be able to do, one per line. */
  objectives: string | null
  /** The place among the tabs of Study; subjects with the same number stand as they were added. */
  sort_order: number
  archived: boolean
}

export interface GradingCategory extends Base { subject_id: string; name: string; weight: number; sort_order: number }

export interface Assessment extends Base {
  subject_id: string
  category_id: string | null
  task_id: string | null
  title: string
  score: number | null
  max_score: number
  graded_on: ISODate | null
}

export type TopicStatus = 'not_started' | 'learning' | 'reviewing' | 'mastered'
export interface StudyTopic extends Base {
  subject_id: string
  title: string
  status: TopicStatus
  step: number
  last_reviewed_on: ISODate | null
  next_review_on: ISODate | null
  /** The order of the course; topics with the same number stand as they were added. */
  sort_order: number
}

export const GOAL_AREAS = ['academics', 'career', 'health', 'finance', 'personal', 'skills'] as const
export type GoalArea = (typeof GOAL_AREAS)[number]
export type GoalStatus = 'active' | 'paused' | 'achieved' | 'dropped'
export interface Goal extends Base {
  title: string
  why: string | null
  area: GoalArea
  status: GoalStatus
  target_date: ISODate | null
  /** Optional measure, e.g. 12 books. Without one, progress comes from linked projects. */
  metric_unit: string | null
  metric_target: number | null
  metric_current: number | null
  achieved_at: ISOTime | null
  sort_order: number
}

export interface Habit extends Base {
  name: string
  goal_id: string | null
  /** Fixed weekdays (0 = Sunday), or empty for "any N days a week". */
  weekdays: number[]
  /** Used when weekdays is empty. */
  times_per_week: number
  /** Optional quantity, e.g. km, pages. */
  unit: string | null
  color: Color
  start_date: ISODate
  archived: boolean
  sort_order: number
}
export interface HabitLog extends Base { habit_id: string; log_date: ISODate; amount: number | null }

/** Explicitly tracked work. ended_at null = running now (at most one). */
export interface FocusSession extends Base {
  task_id: string | null
  subject_id: string | null
  started_at: ISOTime
  ended_at: ISOTime | null
}

/** Audit trail of changes made by Claude. `undo` holds what is needed to reverse them. */
export interface Activity extends Base {
  source: 'claude' | 'connector'
  action: string
  summary: string
  undo: Record<string, unknown> | null
  undone_at: ISOTime | null
}

/** Plain-text knowledge: a formula, a decision, how something is done. Can belong to a subject or a project. */
export interface Note extends Base { title: string; body: string | null; subject_id: string | null; project_id: string | null; pinned: boolean }

/** Money is only what the user types in: no accounts, no balances, no bank data. */
export interface MoneyEntry extends Base { entry_date: ISODate; kind: 'expense' | 'income'; amount: number; category: string; note: string | null }
export interface MoneyBudget extends Base { category: string; monthly_limit: number }

/** One thing a syllabus says, with the place where it says it. `ref`: the record it became after the owner approved it. */
export interface SyllabusFact { kind: 'name' | 'code' | 'professor' | 'units' | 'term' | 'class' | 'weight' | 'topic' | 'objective' | 'date'; text: string; page: number | null; line: number; ref?: { table: string; id: string } | null }
export interface Syllabus extends Base { subject_id: string; file_name: string; file_type: 'pdf' | 'docx' | 'text'; file_size: number; file_hash: string; pages: number | null; content: string | null; facts: SyllabusFact[] }

export type SourceName = 'google_calendar' | 'google_classroom' | 'classroom_list'
export type SourceStatus = 'confirmed' | 'tentative' | 'cancelled' | 'assigned' | 'missing' | 'handed_in' | 'returned' | 'unknown'
/** An event or a piece of coursework as its source last showed it. Only its links (task, event, subject) and `hidden` belong to LifeOS. */
export interface SourceItem extends Base {
  source: SourceName; account: string; container_id: string; container_name: string | null; external_id: string; kind: 'event' | 'work'; title: string
  start_at: ISOTime | null; end_at: ISOTime | null; start_date: ISODate | null; end_date: ISODate | null; due_at: ISOTime | null; due_date: ISODate | null
  free: boolean; status: SourceStatus; location: string | null; url: string | null; version: string | null; source_updated_at: ISOTime | null; seen_at: ISOTime
  /** There at the first reading, so it is not news. */ baseline: boolean
  changed_at: ISOTime | null; /** The values before the last change. */ was: Partial<Record<string, unknown>> | null; gone_at: ISOTime | null
  hidden: boolean; task_id: string | null; event_id: string | null; subject_id: string | null
}
export interface SourceContainer { id: string; name: string; on: boolean; subject_id: string | null }
export interface SourceState extends Base {
  source: SourceName; account: string; enabled: boolean; status: 'never' | 'ok' | 'partial' | 'failed' | 'signed_out' | 'refused'
  ok_at: ISOTime | null; tried_at: ISOTime | null; error: string | null; baseline_at: ISOTime | null; containers: SourceContainer[]; cursors: Record<string, string>
}
/** One per day. The row is also the lock: whoever writes the day first makes it. */
export interface Briefing extends Base {
  day: ISODate; state: 'making' | 'ready' | 'partial' | 'failed'; made_by: 'schedule' | 'open' | 'you'; tries: number; tried_at: ISOTime
  made_at: ISOTime | null; error: string | null; content: Record<string, unknown> | null; seen_at: ISOTime | null
}
/** `at`: minutes after midnight. `quiet`: LifeOS shows no notes on the device between these minutes. */
export interface BriefSettings { on: boolean; at: number; notify: boolean; quiet: [number, number] | null }

export interface TodayLayout { order: string[]; hidden: string[] }

export interface UserSettings {
  user_id?: string
  display_name: string | null
  timezone: string
  week_start: 0 | 1 | 6
  appearance: 'system' | 'light' | 'dark'
  default_calendar_view: 'day' | 'week' | 'month' | 'agenda'
  default_priority: Priority
  review_ladder: number[]
  reminders_enabled: boolean
  /** Planning window, minutes after local midnight. */
  plan_start: number
  plan_end: number
  /** Assumed minutes for work without an estimate. Always shown as an assumption. */
  default_estimate: number
  today_layout: TodayLayout | null
  /** Low-risk Claude actions the user allowed without asking each time. */
  assistant_auto: string[]
  /** ISO 4217 code used to show amounts. */
  currency: string
  /** Minutes of planned work that make a full day. Load above it is shown as over. */
  daily_limit: number
  brief: BriefSettings
  created_at: ISOTime
  updated_at: ISOTime
}

export interface Tables {
  tasks: Task
  academic_requirements: AcademicRequirement
  events: CalendarEvent
  inbox_items: InboxItem
  projects: Project
  milestones: Milestone
  categories: Category
  terms: Term
  subjects: Subject
  grading_categories: GradingCategory
  assessments: Assessment
  study_topics: StudyTopic
  goals: Goal
  habits: Habit
  habit_logs: HabitLog
  focus_sessions: FocusSession
  activity: Activity
  notes: Note
  money_entries: MoneyEntry
  money_budgets: MoneyBudget
  syllabi: Syllabus
  source_items: SourceItem
  source_state: SourceState
  briefings: Briefing
  user_settings: UserSettings
}
export type TableName = keyof Tables

/** Primary key column per table. */
export const KEY: { [T in TableName]: keyof Tables[T] & string } = {
  tasks: 'id', academic_requirements: 'task_id', events: 'id', inbox_items: 'id', projects: 'id', milestones: 'id',
  categories: 'id', terms: 'id', subjects: 'id', grading_categories: 'id', assessments: 'id', study_topics: 'id',
  goals: 'id', habits: 'id', habit_logs: 'id', focus_sessions: 'id', activity: 'id', notes: 'id', money_entries: 'id', money_budgets: 'id',
  syllabi: 'id', source_items: 'id', source_state: 'id', briefings: 'id', user_settings: 'user_id',
}

/** Insert order that satisfies foreign keys (export/import, restore). */
export const TABLE_ORDER: TableName[] = ['user_settings', 'categories', 'terms', 'subjects', 'grading_categories',
  'study_topics', 'goals', 'projects', 'milestones', 'tasks', 'academic_requirements', 'assessments', 'events', 'inbox_items',
  'habits', 'habit_logs', 'focus_sessions', 'activity', 'notes', 'money_entries', 'money_budgets',
  'syllabi', 'source_items', 'source_state', 'briefings']

/** Foreign keys: [child table, column, parent table, on delete]. Mirrors the migrations; used by document stores and import checks. */
export const FOREIGN_KEYS: [TableName, string, TableName, 'cascade' | 'null'][] = [
  ['subjects', 'term_id', 'terms', 'null'], ['grading_categories', 'subject_id', 'subjects', 'cascade'],
  ['study_topics', 'subject_id', 'subjects', 'cascade'], ['projects', 'category_id', 'categories', 'null'],
  ['projects', 'subject_id', 'subjects', 'null'], ['projects', 'goal_id', 'goals', 'null'], ['milestones', 'project_id', 'projects', 'cascade'],
  ['tasks', 'category_id', 'categories', 'null'], ['tasks', 'project_id', 'projects', 'null'], ['tasks', 'subject_id', 'subjects', 'null'],
  ['tasks', 'topic_id', 'study_topics', 'null'], ['tasks', 'parent_id', 'tasks', 'cascade'],
  ['academic_requirements', 'task_id', 'tasks', 'cascade'], ['assessments', 'subject_id', 'subjects', 'cascade'],
  ['assessments', 'category_id', 'grading_categories', 'null'], ['assessments', 'task_id', 'tasks', 'null'],
  ['events', 'category_id', 'categories', 'null'], ['events', 'subject_id', 'subjects', 'null'],
  ['habits', 'goal_id', 'goals', 'null'], ['habit_logs', 'habit_id', 'habits', 'cascade'],
  ['focus_sessions', 'task_id', 'tasks', 'null'], ['focus_sessions', 'subject_id', 'subjects', 'null'],
  ['notes', 'subject_id', 'subjects', 'null'], ['notes', 'project_id', 'projects', 'null'],
  ['syllabi', 'subject_id', 'subjects', 'cascade'], ['source_items', 'task_id', 'tasks', 'null'], ['source_items', 'event_id', 'events', 'null'],
  ['source_items', 'subject_id', 'subjects', 'null'],
]

export const PRIORITY_LABEL: Record<Priority, string> = { 4: 'Urgent', 3: 'High', 2: 'Medium', 1: 'Low', 0: 'No priority' }
export const STATUS_LABEL: Record<TaskStatus, string> = {
  inbox: 'Inbox', todo: 'To do', in_progress: 'In progress', waiting: 'Waiting', completed: 'Completed', archived: 'Archived',
}
