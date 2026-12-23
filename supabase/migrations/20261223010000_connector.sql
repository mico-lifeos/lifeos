-- Lets one approved OAuth client (the LifeOS connector in Claude) act for the owner, and no other client.
-- Tokens issued through Supabase's OAuth server carry a client_id claim and the role "authenticated", so without this
-- check any client the owner ever approved could read every table through the REST API.
-- Every policy already calls private.is_owner(), so the rule lives there once and covers all tables and functions.

create table private.oauth_client (
  client_id text primary key,
  label text not null,
  added_at timestamptz not null default now()
);
revoke all on private.oauth_client from public, anon, authenticated;
alter table private.oauth_client enable row level security; -- no policies: only the SQL editor can change it

create or replace function private.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from private.app_owner where user_id = auth.uid())
    and ((auth.jwt() ->> 'client_id') is null -- the website's own sign-in
      or exists (select 1 from private.oauth_client c where c.client_id = auth.jwt() ->> 'client_id'))
$$;
