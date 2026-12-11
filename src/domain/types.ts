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
  outcome: 'task' | 'event' | 'project' | 'requirement' | 'archived' | null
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
}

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
  user_settings: UserSettings
}
export type TableName = keyof Tables

/** Primary key column per table. */
export const KEY: { [T in TableName]: keyof Tables[T] & string } = {
  tasks: 'id', academic_requirements: 'task_id', events: 'id', inbox_items: 'id', projects: 'id', milestones: 'id',
  categories: 'id', terms: 'id', subjects: 'id', grading_categories: 'id', assessments: 'id', study_topics: 'id',
  user_settings: 'user_id',
}

/** Insert order that satisfies foreign keys (export/import, restore). */
export const TABLE_ORDER: TableName[] = ['user_settings', 'categories', 'terms', 'subjects', 'grading_categories',
  'study_topics', 'projects', 'milestones', 'tasks', 'academic_requirements', 'assessments', 'events', 'inbox_items']

export const PRIORITY_LABEL: Record<Priority, string> = { 4: 'Urgent', 3: 'High', 2: 'Medium', 1: 'Low', 0: 'No priority' }
export const STATUS_LABEL: Record<TaskStatus, string> = {
  inbox: 'Inbox', todo: 'To do', in_progress: 'In progress', waiting: 'Waiting', completed: 'Completed', archived: 'Archived',
}
