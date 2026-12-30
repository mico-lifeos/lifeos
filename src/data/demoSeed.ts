// SYNTHETIC demo data for development and tests. Not real people, grades or schedules.
import { addDays, startOfWeek, today, zoned } from '../domain/dates'
import type { Tables } from '../domain/types'

const TZ = 'Asia/Manila'
export function seed(user: string): { [T in keyof Tables]?: Partial<Tables[T]>[] } {
  const d0 = today(TZ)
  const mon = startOfWeek(d0, 1)
  const ts = new Date().toISOString()
  const base = { user_id: user, created_at: ts, updated_at: ts }
  const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`
  const T = (n: number, x: Partial<Tables['tasks']>): Partial<Tables['tasks']> => ({
    ...base, id: id(n), kind: 'task', notes: null, status: 'todo', priority: 0, category_id: null, project_id: null, subject_id: null,
    topic_id: null, parent_id: null, due_date: null, due_at: null, scheduled_start: null, scheduled_end: null, estimate_min: null,
    focus_date: null, recurrence: null, series_id: null, links: [], sort_order: n, completed_at: null, ...x,
  })
  const E = (n: number, x: Partial<Tables['events']>): Partial<Tables['events']> => ({
    ...base, id: id(n), kind: 'event', notes: null, location: null, category_id: null, subject_id: null, all_day: false, start_at: null,
    end_at: null, start_date: null, end_date: null, recurrence: null, exdates: [], external_source: null, external_id: null, external_etag: null, ...x,
  })
  const term = id(100), s1 = id(101), s2 = id(102), s3 = id(103)
  const cSchool = id(1), cPersonal = id(2), cTraining = id(3), cDev = id(4)
  const pBridge = id(200), pSite = id(201), gTerm = id(500), hRun = id(510), hRead = id(511)
  const past = (days: number, hm: string, min: number) => { const s = zoned(addDays(d0, -days), hm, TZ); return [s, new Date(+new Date(s) + min * 60_000).toISOString()] as const }
  const finished = [['Problem set 2', 60, 85, 3], ['Lab report: orifice', 90, 120, 5], ['Read chapter 6', 45, 50, 6], ['Quiz 2 review', 60, 90, 9], ['Problem set 3', 75, 100, 12], ['Beam sketches', 30, 40, 15]] as const
  return {
    user_settings: [{ ...base, user_id: user, display_name: null, timezone: TZ, week_start: 1, appearance: 'system', default_calendar_view: 'week',
      default_priority: 0, review_ladder: [1, 3, 7, 14, 30], reminders_enabled: true }],
    categories: [
      { ...base, id: cSchool, name: 'School', color: 'blue', sort_order: 1 },
      { ...base, id: cPersonal, name: 'Personal', color: 'green', sort_order: 2 },
      { ...base, id: cTraining, name: 'Training', color: 'orange', sort_order: 3 },
      { ...base, id: cDev, name: 'Development', color: 'purple', sort_order: 4 },
    ],
    terms: [{ ...base, id: term, name: 'Demo Semester', school_year: '2026–2027', start_date: addDays(mon, -60), end_date: addDays(mon, 60), is_current: true }],
    subjects: [
      { ...base, id: s1, term_id: term, code: 'DEMO 101', name: 'Structural Analysis (demo)', professor: 'Prof. Example', units: 3, color: 'blue',
        grading_method: 'points', target_percent: 85, official_grade: null, notes: null, archived: false },
      { ...base, id: s2, term_id: term, code: 'DEMO 102', name: 'Fluid Mechanics (demo)', professor: 'Prof. Sample', units: 3, color: 'teal',
        grading_method: 'average', target_percent: 80, official_grade: null, notes: null, archived: false },
      { ...base, id: s3, term_id: term, code: 'DEMO 103', name: 'Engineering Surveying (demo)', professor: null, units: 2, color: 'orange',
        grading_method: 'points', target_percent: null, official_grade: null, notes: null, archived: false },
    ],
    grading_categories: [
      { ...base, id: id(110), subject_id: s1, name: 'Quizzes', weight: 30, sort_order: 1 },
      { ...base, id: id(111), subject_id: s1, name: 'Major exams', weight: 50, sort_order: 2 },
      { ...base, id: id(112), subject_id: s1, name: 'Plates', weight: 20, sort_order: 3 },
      { ...base, id: id(113), subject_id: s2, name: 'Quizzes', weight: 40, sort_order: 1 },
      { ...base, id: id(114), subject_id: s2, name: 'Exams', weight: 60, sort_order: 2 },
    ],
    assessments: [
      { ...base, id: id(120), subject_id: s1, category_id: id(110), task_id: null, title: 'Quiz 1', score: 18, max_score: 20, graded_on: addDays(d0, -20) },
      { ...base, id: id(121), subject_id: s1, category_id: id(110), task_id: null, title: 'Quiz 2', score: 31, max_score: 40, graded_on: addDays(d0, -10) },
      { ...base, id: id(122), subject_id: s1, category_id: id(111), task_id: null, title: 'Midterm exam', score: 72, max_score: 100, graded_on: addDays(d0, -7) },
      { ...base, id: id(123), subject_id: s1, category_id: id(111), task_id: id(15), title: 'Final exam', score: null, max_score: 100, graded_on: null },
      { ...base, id: id(124), subject_id: s2, category_id: id(113), task_id: null, title: 'Quiz 1', score: 9, max_score: 10, graded_on: addDays(d0, -12) },
    ],
    study_topics: [
      { ...base, id: id(130), subject_id: s1, title: 'Moment distribution method', status: 'reviewing', step: 2, last_reviewed_on: addDays(d0, -3), next_review_on: d0 },
      { ...base, id: id(131), subject_id: s1, title: 'Influence lines', status: 'learning', step: 0, last_reviewed_on: null, next_review_on: addDays(d0, 2) },
      { ...base, id: id(132), subject_id: s2, title: "Bernoulli's equation", status: 'not_started', step: 0, last_reviewed_on: null, next_review_on: null },
    ],
    projects: [
      { ...base, id: pBridge, name: 'Truss bridge model', description: 'Design, build and load-test a balsa truss.', objective: 'Carry 15 kg at under 80 g self-weight.',
        category_id: cSchool, subject_id: s1, status: 'active', priority: 3, deadline: addDays(d0, 18), links: [], notes: null, completed_at: null, goal_id: gTerm },
      { ...base, id: pSite, name: 'Portfolio website refresh', description: null, objective: 'Publish three case studies.', category_id: cDev,
        subject_id: null, status: 'active', priority: 2, deadline: null, links: [{ label: 'Repo', url: 'https://example.com/repo' }], notes: null, completed_at: null },
    ],
    milestones: [
      { ...base, id: id(210), project_id: pBridge, title: 'Member sizing calculations', due_date: addDays(d0, -2), completed_at: ts, sort_order: 1 },
      { ...base, id: id(211), project_id: pBridge, title: 'Build model', due_date: addDays(d0, 10), completed_at: null, sort_order: 2 },
      { ...base, id: id(212), project_id: pBridge, title: 'Load test + report', due_date: addDays(d0, 18), completed_at: null, sort_order: 3 },
    ],
    tasks: [
      T(10, { title: 'Review lecture notes on beam deflection', priority: 2, category_id: cSchool, subject_id: s1, due_date: d0, focus_date: d0, estimate_min: 45 }),
      T(11, { title: 'Pay electricity bill', priority: 3, category_id: cPersonal, due_date: addDays(d0, -1) }),
      T(12, { title: 'Strength session: lower body', category_id: cTraining, scheduled_start: zoned(d0, '17:30', TZ), scheduled_end: zoned(d0, '18:45', TZ),
        recurrence: { freq: 'weekly', interval: 1, byWeekday: [1, 3, 5], anchor: mon }, due_date: d0 }),
      T(13, { title: 'Cut balsa members', project_id: pBridge, category_id: cSchool, priority: 2, due_date: addDays(d0, 4) }),
      T(14, { kind: 'requirement', title: 'Problem set 4: indeterminate beams', subject_id: s1, category_id: cSchool, priority: 3, due_at: zoned(addDays(d0, 1), '23:59', TZ),
        links: [{ label: 'Classroom', url: 'https://classroom.google.com/' }] }),
      T(15, { kind: 'requirement', title: 'Final exam', subject_id: s1, category_id: cSchool, priority: 4, due_at: zoned(addDays(d0, 12), '08:00', TZ) }),
      T(16, { kind: 'requirement', title: 'Lab report: Reynolds experiment', subject_id: s2, category_id: cSchool, priority: 2, due_date: addDays(d0, 5), status: 'in_progress' }),
      T(17, { kind: 'requirement', title: 'Traverse computation worksheet', subject_id: s3, category_id: cSchool, status: 'completed', completed_at: ts, due_date: addDays(d0, -1) }),
      T(18, { title: 'Write case study #1 outline', project_id: pSite, category_id: cDev, priority: 1 }),
      T(19, { title: 'Draft reaction calculations', parent_id: id(14), status: 'completed', completed_at: ts }),
      T(20, { title: 'Check sign conventions', parent_id: id(14) }),
      T(21, { title: 'Renew library card', status: 'waiting', category_id: cPersonal }),
      T(22, { kind: 'study', title: 'Study: moment distribution', subject_id: s1, topic_id: id(130), category_id: cSchool,
        scheduled_start: zoned(addDays(d0, 1), '19:00', TZ), scheduled_end: zoned(addDays(d0, 1), '20:00', TZ) }),
      // One day with more work than it can hold, so Ahead has something true to say.
      T(23, { kind: 'requirement', title: 'Plate 5: shear and moment diagrams', subject_id: s1, category_id: cSchool, priority: 3, due_date: addDays(d0, 3), estimate_min: 180 }),
      T(24, { title: 'Quiz 3 review: open channels', subject_id: s2, category_id: cSchool, priority: 2, due_date: addDays(d0, 3), estimate_min: 120 }),
      T(25, { title: 'Plot field notes', subject_id: s3, category_id: cSchool, priority: 1, due_date: addDays(d0, 3), estimate_min: 90 }),
      ...finished.map(([title, est, , ago], i) => T(30 + i, { title, subject_id: i % 2 ? s2 : s1, category_id: cSchool, estimate_min: est, status: 'completed' as const, due_date: addDays(d0, -ago), completed_at: past(ago, '16:00', est)[1] })),
    ],
    goals: [{ ...base, id: gTerm, title: 'Finish the term above 85%', why: 'Keeps the scholarship.', area: 'academics', status: 'active', target_date: addDays(d0, 45), metric_unit: null, metric_target: null, metric_current: null, achieved_at: null, sort_order: 1 },
      { ...base, id: id(501), title: 'Read 12 books this year', why: null, area: 'personal', status: 'active', target_date: null, metric_unit: 'books', metric_target: 12, metric_current: 7, achieved_at: null, sort_order: 2 }],
    habits: [{ ...base, id: hRun, name: 'Run', goal_id: null, weekdays: [], times_per_week: 3, unit: 'km', color: 'orange', start_date: addDays(d0, -40), archived: false, sort_order: 1 },
      { ...base, id: hRead, name: 'Read 20 pages', goal_id: id(501), weekdays: [0, 1, 2, 3, 4, 5, 6], times_per_week: 7, unit: null, color: 'purple', start_date: addDays(d0, -40), archived: false, sort_order: 2 }],
    habit_logs: [1, 3, 6, 8, 11, 13].map((n, i) => ({ ...base, id: id(520 + i), habit_id: hRun, log_date: addDays(d0, -n), amount: 5 + (i % 3) }))
      .concat([1, 2, 4, 5, 6, 8, 9, 10].map((n, i) => ({ ...base, id: id(540 + i), habit_id: hRead, log_date: addDays(d0, -n), amount: null as unknown as number }))),
    focus_sessions: finished.map(([, , real, ago], i) => { const [started_at, ended_at] = past(ago, '14:00', real); return { ...base, id: id(560 + i), task_id: id(30 + i), subject_id: i % 2 ? s2 : s1, started_at, ended_at } }),
    academic_requirements: [
      { ...base, task_id: id(14), requirement_type: 'assignment', submission_state: 'not_submitted', submitted_at: null, submission_url: null },
      { ...base, task_id: id(15), requirement_type: 'exam', submission_state: 'not_submitted', submitted_at: null, submission_url: null },
      { ...base, task_id: id(16), requirement_type: 'lab', submission_state: 'not_submitted', submitted_at: null, submission_url: null },
      { ...base, task_id: id(17), requirement_type: 'assignment', submission_state: 'submitted', submitted_at: ts, submission_url: null },
    ],
    events: [
      E(300, { kind: 'class', title: 'DEMO 101 lecture', subject_id: s1, location: 'Room 101', start_at: zoned(addDays(mon, -56), '08:00', TZ),
        end_at: zoned(addDays(mon, -56), '09:30', TZ), recurrence: { freq: 'weekly', interval: 1, byWeekday: [1, 3], until: addDays(mon, 60) } }),
      E(301, { kind: 'class', title: 'DEMO 102 lecture', subject_id: s2, location: 'Room 204', start_at: zoned(addDays(mon, -55), '10:00', TZ),
        end_at: zoned(addDays(mon, -55), '11:30', TZ), recurrence: { freq: 'weekly', interval: 1, byWeekday: [2, 4], until: addDays(mon, 60) } }),
      E(302, { kind: 'class', title: 'DEMO 103 field work', subject_id: s3, start_at: zoned(addDays(mon, -52), '13:00', TZ),
        end_at: zoned(addDays(mon, -52), '16:00', TZ), recurrence: { freq: 'weekly', interval: 1, byWeekday: [5], until: addDays(mon, 60) } }),
      E(303, { title: 'Org meeting', category_id: cPersonal, start_at: zoned(d0, '15:00', TZ), end_at: zoned(d0, '16:00', TZ) }),
      E(304, { title: 'Semester break', all_day: true, start_date: addDays(d0, 20), end_date: addDays(d0, 26) }),
    ],
    notes: [
      { ...base, id: id(600), title: 'Sign convention for moments', body: 'Counterclockwise on the member end is positive.\nCheck the joint: the two member ends must sum to zero.', subject_id: s1, project_id: null, pinned: true },
      { ...base, id: id(601), title: 'Balsa supplier comparison', body: '3 mm sheets are consistent. 5 mm varies by batch, weigh each one.', subject_id: null, project_id: pBridge, pinned: false },
    ],
    money_budgets: [
      { ...base, id: id(610), category: 'Food', monthly_limit: 4500 },
      { ...base, id: id(611), category: 'Transport', monthly_limit: 1200 },
    ],
    money_entries: [
      { ...base, id: id(620), entry_date: d0, kind: 'expense', amount: 135, category: 'Food', note: 'lunch' },
      { ...base, id: id(621), entry_date: addDays(d0, -1), kind: 'expense', amount: 56, category: 'Transport', note: 'jeep and tricycle' },
      { ...base, id: id(622), entry_date: addDays(d0, -2), kind: 'expense', amount: 420, category: 'School', note: 'plate paper and balsa' },
      { ...base, id: id(623), entry_date: addDays(d0, -4), kind: 'income', amount: 6000, category: 'Allowance', note: null },
    ],
    inbox_items: [
      { ...base, id: id(400), kind: 'idea', content: 'Use a spreadsheet template for truss member forces', url: null, processed_at: null, outcome: null },
      { ...base, id: id(401), kind: 'url', content: 'Reference on moment distribution', url: 'https://example.com/moment-distribution', processed_at: null, outcome: null },
    ],
  }
}
