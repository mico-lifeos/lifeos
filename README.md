# LifeOS

A private, single-user planner for a university student. **Today** shows the free time of the day as light and names the next
piece of work. **Tasks**, **Calendar** and **Study** (subjects, requirements, grades, spaced review, syllabus) hold the rest, and **Review**
compares two weeks of work with the time each day has, evens it out and closes the week.
One codebase, two builds: a website that installs as a PWA on desktop and phone, and a private Claude
artifact that installs as a Windows or Mac app.

- **Frontend:** React 19, TypeScript, Vite, TanStack Query, plain CSS (no UI library).
- **Backend:** Supabase (Postgres with row-level security, Auth). No server code of its own.
- **Hosting:** GitHub Pages, built and deployed by GitHub Actions.

Live: https://mico-lifeos.github.io/lifeos/ (sign-in required; registration is closed).

The app only works for the one account listed in the database's allow-list. Public registration is
closed on the server. See [docs/security.md](docs/security.md).

## Run it locally

Requirements: Node 20.19 or later, npm.

```sh
npm install
# Demo mode: synthetic data in the browser tab, no Supabase account needed.
VITE_DATA_BACKEND=memory npm run dev        # http://localhost:5176/lifeos/  (demo@example.test / demo-password)
```

To run against a real Supabase project, copy `.env.example` to `.env.local` and fill in the project
URL and **publishable** key, then `npm run dev`.

## Tests

| Command | What it covers |
|---|---|
| `npm test` | Domain logic (recurrence, ranking, grades, study plan, export) and database tests: the real migration runs in an in-process Postgres (PGlite) and every row-level-security rule is checked for the owner, a second signed-in account and anonymous access. |
| `npm run test:artifact` | The artifact build in a sandboxed frame with a stand-in for Claude's runtime: storage, live changes, permissions, Claude's suggestions, prompt injection, calendar, backups, linking to the website's database. |
| `npm run test:e2e` | Playwright (Chromium and WebKit, desktop and phone profiles) against a production-mode build with the demo backend: every workflow, failed writes, edit conflicts, offline, export/import/restore, accessibility (axe) and layout overflow. |
| `npm run test:live` | Real Supabase development project, API level: anonymous and second-account access on every table, allow-list not exposed, conflicts, concurrent recurring completion, constraint failures, sign-up disabled. Skipped unless `LIFEOS_LIVE=dev`. |
| `npm run test:live:ui` | The real app against the development project with two browser sessions: refusal screen for a second account, cross-device sync, conflict detection and "Apply my edit", simultaneous completion, offline and rejected writes with Retry, sign-out clearing. |

## Deploy

See [docs/operations.md](docs/operations.md): Supabase setup, GitHub Pages, backups and restore.

## Documentation

- [docs/design.md](docs/design.md): the design system and how things behave.
- [docs/architecture.md](docs/architecture.md): data model, sync and conflicts, recurrence, offline behaviour.
- [docs/security.md](docs/security.md): threat model and controls, what Claude may do.
- [docs/connector.md](docs/connector.md): sharing one database between the website and Claude.
- [docs/operations.md](docs/operations.md): setup, deployment, backup and restore.
- [docs/morning-run.md](docs/morning-run.md): Google Calendar, Classroom and the briefing at 7:00 AM.
- [CHANGELOG.md](CHANGELOG.md)

## License

MIT. See [LICENSE](LICENSE).
