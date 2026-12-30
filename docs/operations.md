# Operations

Dashboard labels below were current when written; Supabase and GitHub rename things from time to time.

## 1. Supabase projects (Free plan)

Use two projects: **lifeos-dev** (synthetic test data only) and **lifeos** (real data).

For each project:

1. Link and push the schema from this repository:
   ```sh
   npx supabase login                      # opens the browser; run in your own terminal
   npx supabase link --project-ref <ref>   # asks for the database password
   npx supabase db push                    # applies supabase/migrations
   ```
2. **Authentication → URL Configuration**: Site URL = the app's address
   (`https://<user>.github.io/lifeos/`, or `http://localhost:5176/lifeos/` for dev). Add the same
   address to Redirect URLs (password-reset links return there).
3. **Authentication → Users → Add user**: create your account (choose "auto confirm").
4. **SQL Editor**: allow that account and no other:
   ```sql
   insert into private.app_owner (user_id) select id from auth.users where email = '<your email>';
   ```
5. **Authentication → Sign In / Providers**: turn off "Allow new users to sign up" (both projects; the
   dashboard's "Add user" still works with sign-up off).
6. **Project Settings → API Keys**: copy the project URL and the **publishable** key. Never copy the
   secret key anywhere in this project.

Free-plan limits to keep in mind: a project with no activity for about a week is paused (restore it
from the dashboard); the database is limited to 500 MB; there are no downloadable automatic backups,
so use the export below.

## 2. Local development

```sh
cp .env.example .env.local   # fill in the lifeos-dev URL and publishable key
npm install
npm run dev
```

## 2b. The Claude artifact

```sh
npm run test:artifact     # builds it and runs it in a sandboxed frame against a stand-in runtime
npm run build:artifact    # dist-artifact/: artifact.html (publish it as index.html) and assets/
```

Publish the files to the existing artifact, replacing the old ones, with this declaration. The database rule keeps every
record readable and writable by the owner only, even if the page is shared by mistake:

```json
{ "db": { "rules": [{ "path": "", "read": "owner", "write": "owner" }] }, "user": {}, "sample": {}, "downloads": true, "desktop": {},
  "ui": { "claims": "all" }, "mcp": { "servers": [{ "server": "Google Calendar", "tools": ["list_calendars", "list_events"] }] } }
```

After changing `claudeStore.ts` or `docBackend.ts`, run the store contract in the real runtime:
`npx vite build -c tests/contract/vite.selftest.ts`, publish `dist-selftest/` to a separate throwaway artifact (never to LifeOS), open
it, and read the documents `probe/contract-…` (one per open view).

Install as an app: open the artifact in Claude Desktop, use its title menu, **Install as app**. After an update, turn the
tray icon, shortcut and notifications on again in Settings; Claude ties each permission to one version.

## 2c. Releasing 0.3.0 to the website

0.2.0 never reached the website, so 0.3.0 brings both sets of changes. The order matters: database, connector (if used), website, artifact.
The migrations only add, so the old app keeps working against them.

1. Settings → Full backup (JSON) in the live app.
2. `npx supabase db push --remote=<prod ref> --dry-run`, check that it lists only `20261223000000_evolution`, `20261223010000_connector` and `20261224000000_renaissance`, then run it without `--dry-run`.
3. `npx supabase db query --remote=<prod ref> --read-only -f supabase/checks/verify-security.sql`; every row must be `true`.
4. Merge `renaissance` into `main` with `--no-ff` and push. The workflow tests, builds and deploys.
5. `node scripts/prod-check.mjs`, then sign in and look at Now.

Roll back the app with `git revert -m 1 <merge>` and a push. Leave the new tables in place: the old app ignores them. If the app is
deployed before the migration, everything that worked before keeps working; goals, habits, focus, notes and money stay empty, and saving something the old
database cannot hold says that it still needs its latest update. A Replace import that would not fit is refused before anything is deleted.

## 2d. Releasing 4.0 to the website

The same order: database, website, artifact. The migrations only add, so 0.3.0 and the version before it keep working against them.

1. Settings → Full backup (JSON) in the live app.
2. `npx supabase db push --remote=<prod ref> --dry-run`, check that it lists only `20261225000000_intelligence` and `20261225010000_sources` (and the three of 2c if they were never applied), then run it without `--dry-run`.
   The second one needs Supabase Vault (Database, Extensions, `supabase_vault`; on by default) and stops with that sentence if it is off.
3. `npx supabase db query --remote=<prod ref> --read-only -f supabase/checks/verify-security.sql`; every row must be `true`.
4. Merge `lifeos-4` into `main` with `--no-ff` and push. The workflow tests, builds and deploys.
5. `node scripts/prod-check.mjs`, then sign in and look at Today.

Roll back the app with `git revert -m 1 <merge>` and a push. The new tables may stay. Google and the morning run are separate and stay off until docs/morning-run.md is followed.

## 3. GitHub Pages

1. Create the repository `lifeos` (public; GitHub Pages on the Free plan requires it). The repository
   contains no personal data: real records only ever live in Supabase.
2. **Settings → Pages → Source**: GitHub Actions.
3. **Settings → Secrets and variables → Actions → Variables**: add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY` for the production project.
4. Push to `main`. The workflow runs the tests, builds, checks the bundle for secrets and deploys.

## 4. Backups and restore

**Make a backup** (weekly, and before any import): Settings → Your data → **Save a full backup**. The file
holds every record without account identifiers. Keep it private.

**Restore** into an empty or damaged account: Settings → Your data → How to bring it back: **Replace everything** → choose the
file → review the counts → type `REPLACE`. Before replacing, the app downloads an automatic backup of
what is currently there. Replace deletes the current records and inserts the file's records in
dependency order. This procedure is covered by an automated test (export, wipe, restore, compare counts).

If the connection breaks while records are being replaced, repeat it with the backup file that was saved first.

**Add what is missing** adds records from a file and skips ones that already exist (same id).

## 5. Verifying a hosted project

- Security setup (RLS, policies, grants, functions): `npx supabase db query --remote=<ref> --read-only -f supabase/checks/verify-security.sql`; every row must be `true`.
- Supabase's own linter: `npx supabase db advisors --remote=<ref>`; expect no findings.
- Auth settings live in `supabase/config.jsonc`; the `remotes.production` block holds the production site URL. Preview with
  `npx supabase config diff --remote=<ref>`, apply with `npx supabase config push --remote=<ref>`.
- Always pass an explicit `--remote=<ref>` for hosted commands. The linked project is the development one.
- On Windows PowerShell with a restricted execution policy, use `npx.cmd` instead of `npx`.

## 6. Live checks against lifeos-dev

`scripts/setup-dev-accounts.mjs` creates the two synthetic test accounts in lifeos-dev and writes `.env.local` and
`.env.live` (both git-ignored). It needs the development secret key in an environment variable for the duration of
the run only; it refuses any other project. Then allow-list the test owner with SQL, load `.env.live` into the shell
and run `npm run test:live` and `npm run test:live:ui`. Set `LIFEOS_LIVE_SERVER=preview` to run the UI suite against a
production build instead of the dev server. Never run these against the production project.
