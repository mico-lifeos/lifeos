# Connecting Claude to the website's database

Optional. Without it the artifact keeps its own records. With it the website, the artifact, the installed app and ordinary Claude
chats (phone apps included) use the same records. Cost: none on the Free plans; Supabase's OAuth server is in beta.

Do this on `lifeos-dev` first with the synthetic accounts, then on production.

1. **Database.** Apply the migrations (docs/operations.md, 2c). `20261223010000_connector.sql` creates the client list.
2. **Function.** `npm run build:connector`, then `npx supabase functions deploy lifeos --project-ref <ref> --use-api`. `verify_jwt` is off on purpose: the function
   checks tokens itself, because Claude's first request must be answered without one.
3. **Website.** Deploy a version that contains the consent page (`/oauth/consent/`).
4. **OAuth server.** Dashboard, Authentication, OAuth Server: enable it, path `/oauth/consent`, dynamic registration **off**.
5. **Register Claude.** Authentication, OAuth Apps, add a client: name `LifeOS connector`, redirect URI `https://claude.ai/api/mcp/auth_callback`, public. Copy its client id.
6. **Allow that client.** SQL editor: `insert into private.oauth_client (client_id, label) values ('<client id>', 'LifeOS connector');`
7. **Claude.** Connectors, Add, Add custom connector: URL `https://<ref>.supabase.co/functions/v1/lifeos`, name exactly `LifeOS`, sign-in with your own OAuth client, paste the client id. Sign in, read the consent page, allow.
8. **Artifact.** Add `{ "server": "LifeOS", "tools": ["read_tables", "insert_rows", "update_row", "complete_task", "delete_rows"] }` to its `mcp.servers`. Then Settings, Same records as the website, Compare, Connect.

Check: change a task on the website; it shows in the artifact within a minute, and the other way round.

Undo: Settings, Go back to Claude storage; disconnect in Claude; `delete from private.oauth_client;`.

| Tool | Does | Marked |
|---|---|---|
| `lifeos_overview` | Today and the coming days in words | read-only |
| `read_tables` | Rows of named tables, in pages | read-only |
| `insert_rows`, `update_row`, `complete_task` | Add, change, complete | write |
| `delete_rows` | Permanent delete, with children | destructive |
