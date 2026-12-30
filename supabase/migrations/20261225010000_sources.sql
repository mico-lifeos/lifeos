-- The sign-ins with which the server part reads Google Calendar and Classroom, and the key that may start the morning run.
-- A sign-in is a secret. It stands encrypted in Supabase Vault and only the server part can ask for it; neither the website nor Claude can.
-- This file holds no secret and switches nothing on. Additive only. How to switch it on and take it back: docs/morning-run.md.

do $$ begin
  if to_regclass('vault.decrypted_secrets') is null then raise exception 'Switch on Supabase Vault first: Database, Extensions, supabase_vault.'; end if;
end $$;

create table private.source_key (
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('google_calendar', 'google_classroom')),
  account text not null check (char_length(account) between 1 and 60 and account !~ '@'), -- a name the owner chose, never the address
  secret_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, source, account)
);
-- A sign-in that was started and has not come back from Google yet. Google hands the mark back unchanged. Only its hash is kept, for ten minutes and one use.
create table private.source_signin (
  hash bytea primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  source text not null check (source in ('google_calendar', 'google_classroom')),
  account text not null check (char_length(account) between 1 and 60 and account !~ '@'),
  expires_at timestamptz not null default now() + interval '10 minutes'
);
revoke all on private.source_key, private.source_signin from public, anon, authenticated;
alter table private.source_key enable row level security; -- no policies: only the functions below reach them
alter table private.source_signin enable row level security;

-- Whatever removes the row removes the secret with it.
create function private.forget_secret() returns trigger
language plpgsql security definer set search_path = ''
as $$ begin delete from vault.secrets where id = old.secret_id; return null; end $$;
revoke all on function private.forget_secret() from public;
create trigger forget_secret after delete on private.source_key for each row execute function private.forget_secret();

-- Taking a source out of LifeOS, on whatever device, takes its sign-in along.
create function private.forget_key() returns trigger
language plpgsql security definer set search_path = ''
as $$ begin delete from private.source_key k where k.user_id = old.user_id and k.source = old.source and k.account = old.account; return null; end $$;
revoke all on function private.forget_key() from public;
create trigger forget_key after delete on public.source_state for each row execute function private.forget_key();

create function public.source_signin_start(p_owner uuid, p_source text, p_account text, p_state text) returns void
language plpgsql volatile security definer set search_path = ''
as $$ begin
  delete from private.source_signin s where s.expires_at < now() or (s.user_id = p_owner and s.source = p_source and s.account = p_account);
  insert into private.source_signin (hash, user_id, source, account) values (sha256(convert_to(p_state, 'UTF8')), p_owner, p_source, p_account);
end $$;

create function public.source_signin_finish(p_state text) returns jsonb
language sql volatile security definer set search_path = ''
as $$
  with done as (delete from private.source_signin s where s.hash = sha256(convert_to(p_state, 'UTF8')) returning s.*)
  select jsonb_build_object('owner', user_id, 'source', source, 'account', account) from done where expires_at > now()
$$;

create function public.source_key_keep(p_owner uuid, p_source text, p_account text, p_key text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare known uuid;
begin
  select k.secret_id into known from private.source_key k where k.user_id = p_owner and k.source = p_source and k.account = p_account for update;
  if known is null then
    insert into private.source_key (user_id, source, account, secret_id) values (p_owner, p_source, p_account, vault.create_secret(p_key, null, 'LifeOS: ' || p_source));
  else
    perform vault.update_secret(known, p_key);
  end if;
end $$;

create function public.source_key_read(p_owner uuid, p_source text, p_account text) returns text
language sql stable security definer set search_path = ''
as $$
  select s.decrypted_secret from private.source_key k join vault.decrypted_secrets s on s.id = k.secret_id
  where k.user_id = p_owner and k.source = p_source and k.account = p_account
$$;

create function public.source_key_drop(p_owner uuid, p_source text, p_account text) returns void
language sql volatile security definer set search_path = ''
as $$ delete from private.source_key k where k.user_id = p_owner and k.source = p_source and k.account = p_account $$;

-- The key of the schedule starts the morning run and nothing else. It is made inside this database (supabase/schedule/morning-run.sql). Answers whose run it is.
create function public.run_owner(p_key text) returns uuid
language sql stable security definer set search_path = ''
as $$
  select o.user_id from private.app_owner o where exists (
    select 1 from vault.decrypted_secrets s where s.name = 'lifeos_run_key' and char_length(s.decrypted_secret) >= 32
      and sha256(convert_to(s.decrypted_secret, 'UTF8')) = sha256(convert_to(p_key, 'UTF8')))
$$;

do $$
declare f text;
begin
  foreach f in array array['source_signin_start(uuid, text, text, text)', 'source_signin_finish(text)', 'source_key_keep(uuid, text, text, text)',
    'source_key_read(uuid, text, text)', 'source_key_drop(uuid, text, text)', 'run_owner(text)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- What the server part needs of the records: reading what a briefing is made of, writing only what it keeps itself.
grant select on public.tasks, public.events, public.subjects, public.projects, public.categories, public.milestones, public.goals, public.habits, public.habit_logs, public.focus_sessions,
  public.academic_requirements, public.assessments, public.grading_categories, public.study_topics, public.inbox_items, public.terms, public.user_settings to service_role;
grant select, insert, update, delete on public.source_items, public.source_state, public.briefings to service_role;
