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

## 3. GitHub Pages

1. Create the repository `lifeos` (public; GitHub Pages on the Free plan requires it). The repository
   contains no personal data: real records only ever live in Supabase.
2. **Settings → Pages → Source**: GitHub Actions.
3. **Settings → Secrets and variables → Actions → Variables**: add `VITE_SUPABASE_URL` and
   `VITE_SUPABASE_PUBLISHABLE_KEY` for the production project.
4. Push to `main`. The workflow runs the tests, builds, checks the bundle for secrets and deploys.

## 4. Backups and restore

**Make a backup** (weekly, and before any import): Settings → Data → **Full backup (JSON)**. The file
holds every record without account identifiers. Keep it private.

**Restore** into an empty or damaged account: Settings → Data → Import mode **Replace** → choose the
file → review the counts → type `REPLACE`. Before replacing, the app downloads an automatic backup of
what is currently there. Replace deletes the current records and inserts the file's records in
dependency order. This procedure is covered by an automated test (export, wipe, restore, compare counts).

**Merge** adds records from a file and skips ones that already exist (same id).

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
