# Security

## What is protected, and from whom

LifeOS holds one person's schedule, tasks and grades. The threats considered:

1. Anyone on the internet reading or changing the data through the public API.
2. Someone who manages to create or hold a different Supabase account on the same project.
3. A stolen or leaked browser bundle, repository or backup file.
4. Data left behind on a shared or lost device.

## Controls

| Control | Where |
|---|---|
| Every table has RLS enabled **and forced**; policies require `user_id = auth.uid()` **and** that the caller is the single account in `private.app_owner`. A second signed-in account reads nothing and can write nothing. | Migration; tested in `tests/db/rls.test.ts` |
| The `anon` role has no table privileges at all; `authenticated` has only select/insert/update/delete (Supabase's default TRUNCATE grant is revoked, because TRUNCATE ignores RLS). | Migration; tested with Supabase's default grants mirrored |
| Public sign-up is disabled in the production project's Auth settings. | Supabase dashboard (manual step) |
| The allow-list can only be changed with database-owner access (SQL editor); no API role can write it. | Migration; tested |
| Composite foreign keys stop a row from referencing another account's rows. | Migration; tested |
| `complete_task` runs as the caller (`security invoker`), so RLS still applies inside it. | Migration |
| The browser only ever has the **publishable** key. Secret / service-role keys are never used by the app, and the build fails if one appears in the bundle. | `.env.example`, CI workflow |
| Content-Security-Policy: scripts only from the app's origin; network only to the app's Supabase project. | `vite.config.ts` |
| `rel="noreferrer"` on outbound links; only `http`, `https` and `mailto` links are rendered. | `src/domain/tasks.ts` |
| CSV export neutralises spreadsheet formulas (`=`, `+`, `-`, `@` prefixes). | `src/data/portability.ts` |
| Import validates every record against a strict schema, ignores unknown fields and never imports `user_id`. | `src/data/portability.ts` |
| Sign-out clears the session, the query cache, toasts and any unsaved capture draft. A change of account clears the cache before showing data. | `src/app/Auth.tsx` |
| Personal data is never written to localStorage or the service-worker cache. Only appearance preferences are stored locally. The capture draft lives in sessionStorage (cleared when the tab closes or on sign-out). | `src/app/prefs.ts`, `public/sw.js` |
| Passwords: minimum 12 characters for a new password; reset by email link (PKCE). | `src/app/Auth.tsx` |

## Residual risks

- The Supabase session token is stored in the browser's localStorage by supabase-js, as in any SPA.
  A cross-site-scripting bug could read it; the CSP above is the main mitigation.
- GitHub Pages cannot set HTTP security headers, so the CSP is a `<meta>` tag (which cannot express
  `frame-ancestors`). The app refuses to run inside a frame instead.
- Every GitHub Pages site of one GitHub account or organization shares one origin
  (`https://<name>.github.io`), and with it localStorage. Publish LifeOS from an account or organization that
  hosts no other Pages sites.
- Replace-mode import is not a single transaction. Records are validated against every database rule first,
  and a backup is downloaded before anything is deleted, but a network failure mid-import leaves a partial
  restore; re-run the import (or restore the downloaded backup).
- Deletes do not check for edits made on another device first.
- Backups downloaded from Settings are plain JSON. Store them somewhere private.

## Reporting

This is a personal project. If you find a problem, open a GitHub issue without including any data.

## The Claude artifact

| Risk | Control |
|---|---|
| Someone else opens the artifact | It is private. If it were shared by mistake, the database rule (`read` and `write` at `owner`) hides every record from everyone else, and the app shows "belongs to someone else". |
| Markup in records or calendar events | React renders text only. Event links are used only when they start with `https://`. |
| Network exfiltration | Claude's page policy blocks requests to other hosts. The page declares only the capabilities it uses, and no file or command access. |
| Damaged rows | Every row is validated when written and again when read; one that fails is left out and reported in Settings. |
| Deleting the artifact deletes its records | Said in Settings. Weekly backup in the review. |

### What Claude may do

| Level | Actions | Rule |
|---|---|---|
| Read | Questions, summaries | Only when the user asks. Titles, dates and schedule go into the request; notes only when Claude looks up one task. |
| Suggest | Every change | Shown with its effect and any warning. Nothing is saved until approved. |
| Allowed in advance | Save a note, add a task, add subtasks, put a task on the calendar | Off by default, switched on one by one in Settings. Additive, logged, undoable. A suggestion with a warning still asks. |
| Always asks | Change or complete a task, add an event | |
| Not possible | Delete, submit coursework, message anyone, grades, money, settings, permissions | No such action exists. An unknown action is rejected. |

Text inside records may try to instruct Claude. The prompt says it is data, but the control does not rely on that: whatever
Claude answers is parsed against fixed schemas, checked against the real records (`checkActions`), limited to the table above and
checked again at the moment of saving. The worst an injected text can do with everything allowed is add an undoable task.

## The LifeOS connector

Off until set up (docs/connector.md). It lets Claude use the website's database as the signed-in owner.

- It holds no secret and never uses the service role. Requests carry the owner's own token, checked against the project's signing keys.
- RLS applies to every call. `private.is_owner()` additionally accepts a token with a `client_id` only when that client is listed in
  `private.oauth_client`, which only the SQL editor can change. Without this, any OAuth client the owner ever approved could read
  everything through the REST API.
- The consent page approves only requests that return to `https://claude.ai` or `https://claude.com`.
- Six fixed tools, a fixed table list, no free SQL. Deleting is marked destructive, so Claude asks. Changes made from a chat are written to `activity`.
- To cut access at once: `delete from private.oauth_client;` or disconnect it in Claude.
- Residual risk: while connected, Claude's connector service holds a token that can read and change LifeOS records. That is what connecting means; the website shows it before asking.

