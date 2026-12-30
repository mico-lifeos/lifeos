# Architecture

## Overview

One React codebase, three ways in. Views, domain rules, validation and styling are shared; only the storage and the
features of the surrounding platform differ, behind two small interfaces.

```
 Website / PWA (GitHub Pages)     Claude artifact (web, Claude Desktop)     Installed Windows or Mac app
        src/main.tsx                      src/main.artifact.tsx               (the same artifact)
             └───────────── src/app, src/views, src/features, src/domain ─────────────┘
                         Backend (src/data/backend.ts)      Platform (src/platform.ts)
                    ┌───────────────┬──────────────────┬───────────────────┐
             supabaseBackend   docBackend          docBackend         linkedBackend
             (website)         + claudeStore       + sessionStorage   (artifact, through
                               (artifact)          (demo, tests)       the LifeOS connector)
                    │                                                        │
                    └──────────────>  Supabase: Auth, Postgres with RLS  <───┘
```

| | Website / PWA | Claude artifact | Installed app |
|---|---|---|---|
| Records live in | Supabase | The artifact's private database, or Supabase once linked | Same as the artifact |
| Sign-in | Email and password | Claude account (owner only) | Claude account |
| Tasks, timetable, load, study, projects, goals, habits, money, notes, focus, review | Yes | Yes | Yes |
| Changes from another device | Checked every 60 s and on focus | Live | Live |
| Ask Claude, summary, reading an unusual schedule | No (no model on the website) | Yes, except in the Claude phone apps | Yes |
| Google Calendar shown and planned around | No | Optional, read-only | Optional, read-only |
| Opens without a network | Shell only; records need the network | No | No |
| System notifications | Browser notifications while open | No | Yes, plus tray icon and Alt+Shift+L |
| Phone | Yes, installable | In a mobile browser; Anthropic does not state storage support in its phone apps | No |

**Which copy is the truth.** Exactly one store is written at a time. On its own the artifact uses its own database and the
website uses Supabase; they are separate until linked. Linking (Settings) compares both by content, copies what exists only in the
artifact with the same ids, asks which version to keep where both have the same record with different contents, verifies the result,
then switches. The switch is one document (`meta/source`) that every open window watches: the others stop writing and ask for a
reload. There is no background two-way sync, so there is nothing to diverge. A JSON backup moves records between any two surfaces, and importing twice adds nothing.

**Shared contract.** `tests/contract/contract.ts` states what every store must do (defaults, constraints, conflicts, cascades,
one next occurrence, restore). The same checks run on the demo store, a stand-in for Claude's database, SQL through the
connector with RLS on, and, through `tests/contract/selftest.ts`, inside a real artifact.

The website has no application server. All authorization lives in Postgres row-level security (RLS), so the
browser code is untrusted by design: a modified client can do nothing the policies do not allow.

Routing uses the URL hash (`#/tasks`) so GitHub Pages can serve every route from one `index.html`.
Pages other than Today and Tasks are loaded on demand, and fetched a few seconds after the first page is idle, so they open at
once, work offline and survive a release. A page that cannot be fetched says so and offers a reload.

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
| `goals` | An outcome with an area, target date and optional number to track. Projects and habits can point to one. |
| `habits`, `habit_logs` | Set weekdays or "N days a week"; at most one log per day. |
| `notes` | Plain text with a title, optionally with a subject and a project. |
| `money_entries`, `money_budgets` | Spending and income as typed in; one monthly limit per category. |
| `syllabi` | What a syllabus says and what became of each fact. The file itself stays on the device. |
| `source_items`, `source_state` | Read-only copies of outside calendars and courses with their links to LifeOS records, and how the last reading went. |
| `briefings` | One morning briefing per day, kept as it was made. The row is also the lock. |
| `focus_sessions` | Tracked work. `ended_at` null means running; at most one runs at a time. |
| `activity` | What Claude changed, with what is needed to undo it. |

A requirement's stage is derived, not stored: work progress comes from `tasks.status`, submission from
`academic_requirements.submission_state`, so "work completed" and "submitted" stay separate facts.

Private schema: `private.app_owner` (the single allowed account), `private.is_owner()`, and for the connector `private.oauth_client` (approved clients)
and `private.app_code` (hash of the artifact's code).

## Sync, conflicts and failures

- Supabase is the source of truth. Each table is one cached query, refreshed on window focus, on
  reconnect and every 60 seconds. Reads page through 1,000 rows at a time.
- Writes are optimistic: the UI changes at once, then the server result replaces the cached row. On
  failure the change is rolled back and an error toast offers **Retry**; editors keep the typed input.
- Every update carries the row's `updated_at`. If another device changed the row first, the update
  matches nothing, the app shows the latest version and offers **Apply my edit** (an explicit overwrite).
- In the artifact the live copy can be old (a laptop that slept). So `docBackend` asks storage for the row itself before each change,
  compares versions, and sends only the changed fields. Deletes remove the row first and what belongs to it after, so a dropped
  connection can leave unreachable leftovers (Settings lists them) but never a parent without its children.
- Updates to the same row from this device are sent one at a time, each based on the version the
  previous one saved, so quick successive edits are not mistaken for a conflict.
- New rows get their id on the client, so a retried insert cannot create a second copy.
- While a save is in flight, closing the tab asks for confirmation.

## Planning and measurements

Everything here is ordinary arithmetic (`src/domain`), with no model involved.

- **Capture** (`capture.ts`) reads days, times, ranges, effort, priority, repeats, `#subject` and `#project` from one line. What
  it recognised is shown before saving and can be turned back into text. Unrecognised words always stay in the title.
- **Capacity** (`plan.ts`): the whole day (`WHOLE_DAY`, midnight to midnight) minus merged commitments and planned blocks. Work without an estimate uses the
  default length and is labelled as an assumption.
- **Suggested times** (`plan.ts`) place today's unscheduled work in the earliest gap that fits, within the planning hours, most pressing first, never over a commitment
  and never after a timed deadline. A task due at a set time later today goes first only when it would otherwise be late or cut short.
  Work already planned for a later day is left alone. It only proposes; accepting is one step and undoing is one step.
- **The headline** (`moment()` in `view.ts`) is chosen from the same facts the page shows: what is running, what comes next and whether the first task fits before it.
- **Load** (`level.ts`): a task counts on the day you chose for it, else on its deadline. A day can take its full day of work (Settings), or
  the free time that classes leave if that is less. **Level the load** moves whole tasks, latest deadline first, to the nearest day with
  room, never past a deadline, never into the past and never a task that already has a time. It changes the day you work on something (`focus_date`), not the deadline.
- **Money** (`money.ts`) adds up what was typed in. Left per day = limits minus what was spent in limited categories, divided by the days left in the month including today.
- **Measures** (`insights.ts`): every figure states its population, unit and missing-data rule in `METRICS`, which is also the text
  shown in the app. Ratios need a minimum sample. There is no overall score.

## Claude

Claude is used only where wording has to be interpreted: questions about plans, a weekly summary, an unusual schedule. It gets
facts LifeOS computed, never raw tables, and can only return proposals. `src/domain/assistant.ts` checks them, says what they write and how to take
them back; the artifact and the connector both use it. See docs/security.md.

## Recurrence

A rule is JSON: `{ freq: daily|weekly|monthly|yearly, interval, byWeekday?, until?, anchor? }`.
Monthly dates past the end of a month clamp to its last day (31 Jan → 28/29 Feb → 31 Mar via the anchor).

- **Tasks** exist one occurrence at a time. Completing one calls `complete_task(id, next)`, which marks
  it done and inserts the next occurrence in one transaction (in the artifact's database, which has no
  transactions, the next occurrence is written first and its id is derived from the series and date, so repeating the call cannot add a second one). A second call (another device, a double
  click) finds the task already completed and changes nothing; a unique index on
  `(series_id, occurrence date)` is the final guard. A late completion skips ahead to the first
  occurrence on or after today. Dates whose occurrence is finished are passed over, and so is the original date of a copy
  that was moved earlier: Friday's copy done on Wednesday continues next Friday.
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
