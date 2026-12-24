# Connecting Claude to the website's database

Optional. Without it the artifact keeps its own records. With it the website, the artifact, the installed app and ordinary Claude
chats (phone apps included) use the same records. Cost: none on the Free plans; Supabase's OAuth server is in beta.

Do this on `lifeos-dev` first with the synthetic accounts, then on production. Take a JSON backup on both sides before step 9.

1. **Database.** Apply the migrations (docs/operations.md, 2c), then run `supabase/checks/verify-security.sql`: every row must be true.
2. **Function.** `npm run build:connector`, then `npx supabase functions deploy lifeos --project-ref <ref> --use-api`. `verify_jwt` is off on purpose: the function
   checks tokens itself, because Claude's first request must be answered without one.
3. **Website.** Deploy a version that contains the consent page (`/oauth/consent/`).
4. **OAuth server.** Dashboard, Authentication, OAuth Server: enable it, path `/oauth/consent`, dynamic registration **off**. Set `auth.oauth_server.enabled`
   to `true` in `supabase/config.jsonc` too, or the next `config push` switches it off again.
5. **Register Claude.** Authentication, OAuth Apps, add a client: name `LifeOS connector`, redirect URI `https://claude.ai/api/mcp/auth_callback`, public. Copy its client id.
6. **Allow that client.** SQL editor: `insert into private.oauth_client (client_id, label) values ('<client id>', 'LifeOS connector');`
7. **Claude.** Connectors, Add, Add custom connector: URL `https://<ref>.supabase.co/functions/v1/lifeos`, name exactly `LifeOS`, sign-in with your own OAuth client, paste the client id. Sign in, read the consent page, allow.
8. **Artifact.** Add `{ "server": "LifeOS", "tools": ["read_tables", "app_check", "app_insert", "app_update", "app_complete", "app_delete"] }` to its `mcp.servers`.
9. **Connect.** Website, Settings, LifeOS in Claude: Create a code. Artifact, Settings, Same records as the website: enter the code, Compare, decide where both sides differ, Connect.

Check on `lifeos-dev`: change a task on the website, it shows in the artifact within a minute, and the other way round. Ask a chat to add a task: it appears under
Changes Claude made and can be undone. Ask a chat to delete one: it cannot. Then test one more thing that is not documented by Supabase: with a connector token,
`PUT /auth/v1/user` must not change the password. If it does, do not go further, and report it to Supabase.

Undo: Settings, Go back to Claude storage; disconnect in Claude; `delete from private.oauth_client;`. To stop only the artifact's writes, create a new code and do not use it.

## Who may do what

The server cannot see whether a program or a chat is calling. A chat may be reading a web page that tells it what to do, so it gets the short list. The artifact shows a code that
only the website can create; the database keeps its hash, the artifact keeps it in its private storage. The code alone opens nothing: it is checked together with your sign-in.

| Tool | For | Does | Marked |
|---|---|---|---|
| `lifeos_overview` | chats | Today and the coming days in words | read-only |
| `read_tables` | both | Rows of named tables, in pages. Notes and money only with the code of the app | read-only |
| `add_items` | chats | Adds tasks, subtasks, events and inbox entries, but no notes or money. Recorded, can be undone | write |
| `change_tasks` | chats | Changes, plans, completes tasks. Recorded, can be undone | destructive |
| `app_check`, `app_insert`, `app_update`, `app_complete`, `app_delete` | the artifact, with its code | Every other write | destructive |

Suggestions that look wrong (an overlap, a duplicate, a past date) come back to the chat with the reason and are not saved until the owner agrees.
