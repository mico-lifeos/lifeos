// Runs the real migrations inside PGlite (Postgres 17 compiled to WASM) with a minimal stand-in for
// Supabase's auth schema and roles, so RLS and SQL functions can be tested without Docker or a network.
// This proves the SQL logic; the same suite's assumptions are re-checked against the hosted dev project
// by tests/live (API level) once credentials exist.
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS = join(import.meta.dirname, '../../supabase/migrations')

const AUTH_STUB = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls; -- the server's own key: not bound by row-level security
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable
    as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.jwt() to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  grant usage on schema public to anon, authenticated, service_role;
  -- Supabase grants everything on new public objects to the API roles by default; mirror that so revokes are really tested.
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  -- Supabase Vault as far as LifeOS uses it. Here the secret stands in the clear; on Supabase it is encrypted.
  create schema vault;
  create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, description text not null default '', secret text not null);
  create view vault.decrypted_secrets as select *, secret as decrypted_secret from vault.secrets;
  create function vault.create_secret(new_secret text, new_name text default null, new_description text default '', new_key_id uuid default null) returns uuid language sql
    as $$ insert into vault.secrets (secret, name, description) values (new_secret, new_name, new_description) returning id $$;
  create function vault.update_secret(secret_id uuid, new_secret text default null, new_name text default null, new_description text default null, new_key_id uuid default null) returns void language sql
    as $$ update vault.secrets set secret = coalesce(new_secret, secret), name = coalesce(new_name, name), description = coalesce(new_description, description) where id = secret_id $$;
  alter default privileges in schema public grant all on sequences to anon, authenticated;
`

export const OWNER = '00000000-0000-4000-8000-00000000000a'
export const INTRUDER = '00000000-0000-4000-8000-00000000000b'

export async function createDb() {
  const db = await PGlite.create()
  await db.exec(AUTH_STUB)
  for (const f of readdirSync(MIGRATIONS).filter(f => f.endsWith('.sql')).sort()) {
    await db.exec(readFileSync(join(MIGRATIONS, f), 'utf8'))
  }
  await db.exec(`insert into auth.users values ('${OWNER}', 'owner@example.test'), ('${INTRUDER}', 'intruder@example.test');
    insert into private.app_owner (user_id) values ('${OWNER}');`)
  return db
}

type Db = Awaited<ReturnType<typeof createDb>>

/** Run statements as a given role/user inside one transaction, like a PostgREST request. `client` adds the OAuth client_id claim. `server`: with the server's own key and no user. */
export async function as<T = Record<string, unknown>>(db: Db, who: string | 'anon' | 'server', sql: string, params: unknown[] = [], client?: string) {
  return db.transaction(async tx => {
    if (who === 'anon') await tx.exec(`set local role anon`)
    else if (who === 'server') await tx.exec(`set local role service_role`)
    else {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who])
      if (client) await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: who, client_id: client })])
      await tx.exec(`set local role authenticated`)
    }
    return (await tx.query<T>(sql, params)).rows
  })
}
