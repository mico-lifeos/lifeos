# Changelog

## 4.0.0 (release candidate, not released)

A new interface on the same records, and one morning briefing a day.

- Five pages at the top: **Today**, **Tasks**, **Calendar**, **Study**, **Review**. Old addresses still work.
- The free time of the day is light on a material. Eight themes (five dark, three light), each with its own; the background can move, stand still or be plain.
- New type (Inter), and 12-hour times with AM and PM everywhere.
- The calendar and Today cover all 24 hours, midnight to midnight, by scrolling. Free time counts the whole day; the planning hours in Settings only limit what LifeOS suggests by itself.
- **Today** says one thing in a sentence, offers the next piece of work with its reason, and *Plan my day* fits work into free time; nothing is saved until you keep it.
- **Study**: the grade projection is an instrument with a target you can move. *Add subject* stands beside the subjects. A syllabus (PDF, DOCX or text) is read on the device; each fact is shown with its source line and is added only when you approve it.
- **Review** compares two weeks of work with the time each day has and evens it out on request. Deadlines never move.
- **Morning briefing**: once a day, from your own records and the sources you connected, with what is certain, what is not, and what changed since the last one.
- **Google Calendar** and **Classroom**, read-only and off until connected. A pasted list of Classroom work needs no connection. What a source says stays apart from your own records; you decide what becomes a task.
- *Add or find* also answers nine questions (“What should I do now?”, “When am I free?”) without any model.
- Single keys for pages and tasks, which can be switched off.
- Backups are format 4. Older backups still import.
- Fixed: a damaged record could still take down the whole app; reduced movement left some transitions running; a line like “Do the laundry tomorrow” is not taken for a question.

## 0.3.0 (release candidate, not released)

A new generation of the interface on the same records.

- Four places instead of a sidebar of pages: **Now**, **Ahead**, **Areas**, **Review**. One line at the bottom adds or finds anything; on a phone it is the + between them.
- **Now** draws today as a road: fixed, planned, suggested and free time in one picture. Press a suggestion to place it, press free time to choose what goes there at an exact time. Everything can be undone.
- **Ahead** compares two weeks of work with the time each day really has. *Level the load* moves work days, never deadlines, shows every move first and saves only when you keep it.
- A task opens beside the page and saves field by field. The full form is still there for the rarer fields.
- **Areas** puts subjects, projects and goals on one three-week line and names projects without a next step.
- New: **Money** (what you type in, against monthly limits; no accounts, no advice) and **Notes** (plain text with a subject or project).
- New look with three themes (Road, Plain, Guide sign), each light and dark, following the device by default. The seven older themes, the ambient background and the sidebar are gone; what you had chosen for them stays stored, so an older version finds it again.
- Removed as separate things because one of the above does their job: Search, Quick capture, Quick add, Plan my day, the overdue and priorities cards, the workload chart in Insights.
- Typed text is never thrown away: notes, task fields, steps and the add line are kept for the tab when saving fails or the page is left, saved again on their own, and when the same field changed on another device you are asked which text to keep.
- A Claude chat connected to LifeOS cannot read notes or money; only the app can.
- Backups are format 3 and include notes and money. Older backups still import.
- Fixed: a milestone's date could be saved half-typed.

## 0.2.0 (not released to the website yet)

- LifeOS as a private Claude artifact, installable as a Windows or Mac app, from the same code as the website.
- Capture understands plain text ("Quiz 3 #CE411 fri 9am p1 45min"), several lines at once, and points out duplicates.
- Today: next action with its reason, free time left, Plan my day, one-step rescheduling, cards you can arrange.
- Search across everything (`/`). Focus sessions. Goals. Habits. Insights with definitions. Paste a class schedule to set up a term.
- Ask Claude (artifact): answers from your plans; changes only with approval, logged and undoable.
- Optional connector so the website, the artifact and Claude chats share one database. Chats can only make recorded, undoable changes.
- Fixed: opening a dialog put the cursor on Close instead of the first field; the weekly review's figures ran together; one damaged record could blank the app; confirmation boxes are now part of the app; a repeating task whose next copy was moved to an earlier day came back for the same week.
- Backups are format 2 and include the new records. Older backups still import.

## 0.1.0 (2026-12-11)

First complete version, live at https://mico-lifeos.github.io/lifeos/ with the Aurora design and seven themes.

- Today, Tasks, Calendar (day, week, month, agenda), Inbox with quick capture (Ctrl/⌘+K), Projects with
  milestones, Academics (terms, subjects, class schedule, requirements, grade calculator, spaced-repetition
  study plan), Weekly review, Settings.
- Recurring tasks and events; completing a recurring task is atomic and creates exactly one next occurrence.
- Edits made on another device are detected and never silently overwritten.
- Export to JSON (full backup), CSV and ICS; validated import with preview, merge or replace.
- Single-account access enforced by the database; installable PWA that never caches personal data.
