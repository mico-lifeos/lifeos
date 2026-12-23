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

-- The connector has two kinds of caller. A chat may be reading a page or an e-mail that tells it what to do, so it only gets a few
-- recorded, reversible changes. The LifeOS artifact needs every kind of write, and shows a code to prove that it is the app: only the
-- website can create one, and only the artifact keeps it, in its private storage. The code opens nothing alone; it is checked together
-- with the owner's sign-in. Only its hash is stored here. A new code replaces the old one.
create table private.app_code (
  user_id uuid primary key references auth.users (id) on delete cascade,
  hash bytea not null,
  created_at timestamptz not null default now()
);
revoke all on private.app_code from public, anon, authenticated;
alter table private.app_code enable row level security; -- no policies: only the two functions below reach it

create function public.new_app_code() returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare c text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); -- 244 random bits
begin
  if not private.is_owner() or (auth.jwt() ->> 'client_id') is not null then
    raise exception 'Only LifeOS on the website can create this code.' using errcode = '42501';
  end if;
  insert into private.app_code (user_id, hash) values (auth.uid(), sha256(convert_to(c, 'UTF8')))
    on conflict (user_id) do update set hash = excluded.hash, created_at = now();
  return c;
end $$;

create function public.check_app_code(p_code text) returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_owner() and exists (select 1 from private.app_code a where a.user_id = auth.uid() and a.hash = sha256(convert_to(p_code, 'UTF8')))
$$;
-- Whether the connector is set up, so the website offers the code only then.
create function public.connector_ready() returns boolean
language sql stable security definer set search_path = ''
as $$ select private.is_owner() and exists (select 1 from private.oauth_client) $$;
revoke all on function public.connector_ready() from public, anon;
grant execute on function public.connector_ready() to authenticated;
revoke all on function public.new_app_code() from public, anon;
revoke all on function public.check_app_code(text) from public, anon;
grant execute on function public.new_app_code() to authenticated;
grant execute on function public.check_app_code(text) to authenticated;
