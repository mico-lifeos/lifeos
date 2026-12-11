# Architecture

## Overview

```
Browser (React SPA, PWA)  ──HTTPS──>  Supabase
  TanStack Query cache                 Auth (email + password, PKCE)
  optimistic writes                    PostgREST  ──>  Postgres (RLS on every table)
  service worker (app shell only)      RPC: am_i_owner(), complete_task()
```

There is no application server. All authorization lives in Postgres row-level security (RLS), so the
browser code is untrusted by design: a modified client can do nothing the policies do not allow.

Routing uses the URL hash (`#/tasks`) so GitHub Pages can serve every route from one `index.html`.
Pages other than Today and Tasks are loaded on demand.

## Data model

All tables live in `public`, have `user_id` (defaults to `auth.uid()`), `created_at` and `updated_at`
(set by a trigger, which also pins `user_id` and `created_at`). Cross-table references are composite
foreign keys `(ref_id, user_id)`, so a row can only point at rows of the same account.

| Table | Purpose |
|---|---|
| `user_settings` | One row: time zone, week start, default calendar view, study ladder, reminders. |
| `categories` | User-defined labels with colours. |
| `terms` | Academic terms (start/end dates, current flag). |
| `subjects` | Course code, name, units, grading method (`points` or `average`), target %, official grade. |
| `grading_categories` | Weighted components of a subject (e.g. Exams 40%). |
| `assessments` | Scores within a grading category. |
| `study_topics` | Topics with spaced-repetition state (stage, next review). |
| `projects`, `milestones` | Projects with status, dates and milestone checklist. |
| `tasks` | Tasks, academic requirements and study sessions (`kind`). Deadline is either `due_date` (all-day) or `due_at` (timed), never both. Optional planned block (`scheduled_start/end`), focus date, recurrence rule, `series_id`, subtasks via `parent_id`, links. |
| `academic_requirements` | 1:1 detail for requirement tasks: type, submission state and times. |
| `events` | Fixed calendar items (`event`, `class`, `exam`), all-day or timed, with recurrence and `exdates`. |
| `inbox_items` | Captured notes awaiting processing. |

A requirement's stage is derived, not stored: work progress comes from `tasks.status`, submission from
`academic_requirements.submission_state`, so "work completed" and "submitted" stay separate facts.

Private schema: `private.app_owner` (the single allowed account) and `private.is_owner()`.

## Sync, conflicts and failures

- Supabase is the source of truth. Each table is one cached query, refreshed on window focus, on
  reconnect and every 60 seconds. Reads page through 1,000 rows at a time.
- Writes are optimistic: the UI changes at once, then the server result replaces the cached row. On
  failure the change is rolled back and an error toast offers **Retry**; editors keep the typed input.
- Every update carries the row's `updated_at`. If another device changed the row first, the update
  matches nothing, the app shows the latest version and offers **Apply my edit** (an explicit overwrite).
- Updates to the same row from this device are sent one at a time, each based on the version the
  previous one saved, so quick successive edits are not mistaken for a conflict.
- New rows get their id on the client, so a retried insert cannot create a second copy.
- While a save is in flight, closing the tab asks for confirmation.

## Recurrence

A rule is JSON: `{ freq: daily|weekly|monthly|yearly, interval, byWeekday?, until?, anchor? }`.
Monthly dates past the end of a month clamp to its last day (31 Jan → 28/29 Feb → 31 Mar via the anchor).

- **Tasks** exist one occurrence at a time. Completing one calls `complete_task(id, next)`, which marks
  it done and inserts the next occurrence in one transaction. A second call (another device, a double
  click) finds the task already completed and changes nothing; a unique index on
  `(series_id, occurrence date)` is the final guard. A late completion skips ahead to the first
  occurrence on or after today.
- **Events** are stored once and expanded when read. "This event only" adds the date to `exdates`
  (and, for an edit, creates a standalone copy); "All events" edits the series.

## Offline behaviour

The service worker caches only the app shell (HTML, scripts, styles, icons) so the app opens without a
network. It never caches API responses or personal data. Offline, the app shows a banner and refuses
writes with a visible message rather than queueing them, because a queued change could silently
conflict later.

## Time zones

Dates are computed in the time zone set in Settings (default Asia/Manila), not the device's zone.
Timed values are stored as UTC; all-day values as plain dates.
