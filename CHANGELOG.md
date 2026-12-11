# Changelog

## 0.1.0 (unreleased)

First complete version, verified against the demo backend and a local Postgres; not yet run against a
live Supabase project.

- Today, Tasks, Calendar (day, week, month, agenda), Inbox with quick capture (Ctrl/⌘+K), Projects with
  milestones, Academics (terms, subjects, class schedule, requirements, grade calculator, spaced-repetition
  study plan), Weekly review, Settings.
- Recurring tasks and events; completing a recurring task is atomic and creates exactly one next occurrence.
- Edits made on another device are detected and never silently overwritten.
- Export to JSON (full backup), CSV and ICS; validated import with preview, merge or replace.
- Single-account access enforced by the database; installable PWA that never caches personal data.
