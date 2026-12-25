-- Subjects with their syllabus, read-only copies of outside calendars and courses, and the morning briefing.
-- Additive only: the previous app version keeps working against this schema, so it is applied before the new app is released.

alter table public.subjects add column objectives text check (char_length(objectives) <= 5000);
alter table public.subjects add column sort_order numeric not null default 0;
alter table public.study_topics add column sort_order numeric not null default 0;
-- on: paused or not; at: minutes after midnight in the owner's time zone; notify: a note on a device where LifeOS is open; quiet: no notes between these minutes.
alter table public.user_settings add column brief jsonb not null default '{"on":true,"at":420,"notify":false,"quiet":null}' check (jsonb_typeof(brief) = 'object');

-- What a syllabus says. The file itself stays on the owner's device; its text is kept so every fact can be checked against it.
create table public.syllabi (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subject_id uuid not null,
  file_name text not null check (char_length(file_name) between 1 and 255),
  file_type text not null check (file_type in ('pdf', 'docx', 'text')),
  file_size integer not null check (file_size >= 0),
  file_hash text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  pages integer check (pages between 1 and 5000),
  content text check (char_length(content) <= 100000),
  facts jsonb not null default '[]' check (jsonb_typeof(facts) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete cascade,
  unique (user_id, subject_id, file_hash)
);

-- One row per event or piece of coursework as its source last showed it. The source decides what these say; LifeOS only links to them.
create table public.source_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null check (source in ('google_calendar', 'google_classroom', 'classroom_list')),
  account text not null check (char_length(account) between 1 and 60),       -- a name the owner chose, never the address
  container_id text not null check (char_length(container_id) between 1 and 500), -- calendar or course
  container_name text check (char_length(container_name) <= 200),
  external_id text not null check (char_length(external_id) between 1 and 1100),
  kind text not null check (kind in ('event', 'work')),
  title text not null check (char_length(title) between 1 and 500),
  start_at timestamptz,
  end_at timestamptz,
  start_date date,
  end_date date,                 -- inclusive
  due_at timestamptz,
  due_date date,                 -- a day without a time; with neither, the source gives no deadline
  free boolean not null default false, -- shown as available in the calendar
  status text not null check (status in ('confirmed', 'tentative', 'cancelled', 'assigned', 'missing', 'handed_in', 'returned', 'unknown')),
  location text check (char_length(location) <= 500),
  url text check (url ~ '^https://' and char_length(url) <= 2000),
  version text check (char_length(version) <= 500),
  source_updated_at timestamptz,
  seen_at timestamptz not null,  -- the last time the source returned it
  baseline boolean not null default false, -- there at the first reading, so it is not news
  changed_at timestamptz,        -- the last change that was seen, with the values before it
  was jsonb check (was is null or jsonb_typeof(was) = 'object'),
  gone_at timestamptz,           -- the source stopped returning it
  hidden boolean not null default false,
  task_id uuid,
  event_id uuid,
  subject_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, source, account, container_id, external_id),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete set null (task_id),
  foreign key (event_id, user_id) references public.events (id, user_id) on delete set null (event_id),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete set null (subject_id),
  check (case kind
    when 'event' then due_at is null and due_date is null and (
      (start_at is not null and end_at is not null and end_at >= start_at and start_date is null and end_date is null)
      or (start_at is null and end_at is null and start_date is not null and end_date is not null and end_date >= start_date))
    else start_at is null and end_at is null and start_date is null and end_date is null and (due_at is null or due_date is null) end)
);

-- How the last reading of each source went. `error` is a general sentence, never the answer of the source.
create table public.source_state (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null check (source in ('google_calendar', 'google_classroom', 'classroom_list')),
  account text not null check (char_length(account) between 1 and 60),
  enabled boolean not null default true,
  status text not null default 'never' check (status in ('never', 'ok', 'partial', 'failed', 'signed_out', 'refused')),
  ok_at timestamptz,             -- the last complete reading
  tried_at timestamptz,
  error text check (char_length(error) <= 300),
  baseline_at timestamptz,
  containers jsonb not null default '[]' check (jsonb_typeof(containers) = 'array'), -- calendars or courses: id, name, on, subject_id
  cursors jsonb not null default '{}' check (jsonb_typeof(cursors) = 'object'),      -- the source's own marks for "changes since"
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, source, account)
);

-- One briefing per day of the owner's calendar. The row is also the lock: whoever writes the day first makes it.
create table public.briefings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  state text not null check (state in ('making', 'ready', 'partial', 'failed')),
  made_by text not null check (made_by in ('schedule', 'open', 'you')),
  tries smallint not null default 1 check (tries between 1 and 100),
  tried_at timestamptz not null,
  made_at timestamptz,
  error text check (char_length(error) <= 300),
  content jsonb check (content is null or jsonb_typeof(content) = 'object'),
  seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, day),
  check ((state in ('ready', 'partial')) = (made_at is not null and content is not null) or state = 'making')
);

-- ---------------------------------------------------------------- triggers, RLS and grants, identical for every table
do $$
declare t text;
begin
  foreach t in array array['syllabi', 'source_items', 'source_state', 'briefings']
  loop
    execute format('create trigger touch before update on public.%I for each row execute function private.touch()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from anon, authenticated, public', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format($p$create policy owner_select on public.%I for select to authenticated
      using (user_id = (select auth.uid()) and (select private.is_owner()))$p$, t);
    execute format($p$create policy owner_insert on public.%I for insert to authenticated
      with check (user_id = (select auth.uid()) and (select private.is_owner()))$p$, t);
    execute format($p$create policy owner_update on public.%I for update to authenticated
      using (user_id = (select auth.uid()) and (select private.is_owner()))
      with check (user_id = (select auth.uid()) and (select private.is_owner()))$p$, t);
    execute format($p$create policy owner_delete on public.%I for delete to authenticated
      using (user_id = (select auth.uid()) and (select private.is_owner()))$p$, t);
  end loop;
end $$;
