-- LifeOS initial schema.
-- Security model:
--   * Every personal table has user_id (default auth.uid()) and Row Level Security.
--   * Access additionally requires private.is_owner(): the signed-in account must be the single
--     row in private.app_owner. A second authenticated account sees and writes nothing.
--   * Child rows reference parents through composite (id, user_id) foreign keys, so a row can
--     never point at another account's record.
--   * anon has no table privileges at all.

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------- owner allow-list
create table private.app_owner (
  user_id uuid primary key references auth.users (id) on delete cascade,
  singleton boolean not null default true unique check (singleton),
  created_at timestamptz not null default now()
);
revoke all on private.app_owner from public, anon, authenticated;
alter table private.app_owner enable row level security; -- no policies: unreachable through the API even if granted by mistake

create function private.is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from private.app_owner where user_id = auth.uid()) $$;
revoke all on function private.is_owner() from public;
alter default privileges in schema private revoke execute on functions from public;
grant usage on schema private to authenticated;
grant execute on function private.is_owner() to authenticated;

-- Lets the app tell an unauthorized account apart from a network error.
create function public.am_i_owner() returns boolean
language sql stable security invoker set search_path = ''
as $$ select private.is_owner() $$;
revoke all on function public.am_i_owner() from public, anon;
grant execute on function public.am_i_owner() to authenticated;

create function private.touch() returns trigger
language plpgsql set search_path = ''
as $$ begin new.updated_at := clock_timestamp(); new.user_id := old.user_id; new.created_at := old.created_at; return new; end $$;

-- ---------------------------------------------------------------- settings + categories
create table public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 80),
  timezone text not null default 'Asia/Manila' check (char_length(timezone) <= 64),
  week_start smallint not null default 1 check (week_start in (0, 1, 6)),
  appearance text not null default 'system' check (appearance in ('system', 'light', 'dark')),
  default_calendar_view text not null default 'week' check (default_calendar_view in ('day', 'week', 'month', 'agenda')),
  default_priority smallint not null default 0 check (default_priority between 0 and 4),
  review_ladder int[] not null default '{1,3,7,14,30}' check (cardinality(review_ladder) between 1 and 12),
  reminders_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  color text not null default 'gray' check (color in ('gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink')),
  sort_order double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

-- ---------------------------------------------------------------- academics
create table public.terms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  school_year text check (char_length(school_year) <= 20),
  start_date date,
  end_date date,
  is_current boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.subjects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  term_id uuid,
  code text check (char_length(code) <= 30),
  name text not null check (char_length(name) between 1 and 120),
  professor text check (char_length(professor) <= 120),
  units numeric(4, 1) check (units >= 0 and units <= 30),
  color text not null default 'blue',
  grading_method text not null default 'points' check (grading_method in ('points', 'average')),
  target_percent numeric(5, 2) check (target_percent between 0 and 100),
  official_grade text check (char_length(official_grade) <= 10),
  notes text check (char_length(notes) <= 5000),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (term_id, user_id) references public.terms (id, user_id) on delete set null (term_id)
);

create table public.grading_categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subject_id uuid not null,
  name text not null check (char_length(name) between 1 and 60),
  weight numeric(6, 3) not null check (weight >= 0 and weight <= 100),
  sort_order double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete cascade
);

create table public.study_topics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subject_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  status text not null default 'not_started' check (status in ('not_started', 'learning', 'reviewing', 'mastered')),
  step smallint not null default 0 check (step >= 0),
  last_reviewed_on date,
  next_review_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete cascade
);

-- ---------------------------------------------------------------- projects
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 5000),
  objective text check (char_length(objective) <= 1000),
  category_id uuid,
  subject_id uuid,
  status text not null default 'active' check (status in ('planned', 'active', 'on_hold', 'completed', 'archived')),
  priority smallint not null default 0 check (priority between 0 and 4),
  deadline date,
  links jsonb not null default '[]' check (jsonb_typeof(links) = 'array'),
  notes text check (char_length(notes) <= 20000),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete set null (category_id),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete set null (subject_id)
);

create table public.milestones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id uuid not null,
  title text not null check (char_length(title) between 1 and 200),
  due_date date,
  completed_at timestamptz,
  sort_order double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete cascade
);

-- ---------------------------------------------------------------- tasks (incl. academic requirements, study sessions)
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'task' check (kind in ('task', 'requirement', 'study')),
  title text not null check (char_length(title) between 1 and 300),
  notes text check (char_length(notes) <= 20000),
  status text not null default 'todo' check (status in ('inbox', 'todo', 'in_progress', 'waiting', 'completed', 'archived')),
  priority smallint not null default 0 check (priority between 0 and 4),
  category_id uuid,
  project_id uuid,
  subject_id uuid,
  topic_id uuid,
  parent_id uuid,
  due_date date,                 -- all-day deadline (no time-zone shift)
  due_at timestamptz,            -- timed deadline
  scheduled_start timestamptz,   -- planned execution block
  scheduled_end timestamptz,
  estimate_min integer check (estimate_min between 1 and 10080),
  focus_date date,               -- chosen as a priority for this day
  recurrence jsonb check (recurrence is null or jsonb_typeof(recurrence) = 'object'),
  series_id uuid,
  links jsonb not null default '[]' check (jsonb_typeof(links) = 'array'),
  sort_order double precision not null default 0,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (due_date is null or due_at is null),
  check ((scheduled_start is null) = (scheduled_end is null)),
  check (scheduled_end is null or scheduled_end > scheduled_start),
  check ((status = 'completed') = (completed_at is not null) or status = 'archived'),
  check (parent_id is null or recurrence is null),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete set null (category_id),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete set null (project_id),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete set null (subject_id),
  foreign key (topic_id, user_id) references public.study_topics (id, user_id) on delete set null (topic_id),
  foreign key (parent_id, user_id) references public.tasks (id, user_id) on delete cascade
);
create index tasks_user_status on public.tasks (user_id, status);
create index tasks_parent on public.tasks (parent_id) where parent_id is not null;
-- One occurrence per series per due day: the backstop against duplicate recurring occurrences.
create unique index tasks_series_occurrence on public.tasks
  (series_id, coalesce(due_date, (due_at at time zone 'UTC')::date)) where series_id is not null;

create table public.academic_requirements (
  task_id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  requirement_type text not null default 'assignment'
    check (requirement_type in ('assignment', 'quiz', 'exam', 'project', 'lab', 'report', 'recitation', 'other')),
  submission_state text not null default 'not_submitted'
    check (submission_state in ('not_submitted', 'submitted', 'confirmed', 'graded')),
  submitted_at timestamptz,
  submission_url text check (char_length(submission_url) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete cascade
);

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subject_id uuid not null,
  category_id uuid,
  task_id uuid,
  title text not null check (char_length(title) between 1 and 200),
  score numeric(8, 2) check (score >= 0),
  max_score numeric(8, 2) not null check (max_score > 0),
  graded_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (score is null or score <= max_score * 2),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete cascade,
  foreign key (category_id, user_id) references public.grading_categories (id, user_id) on delete set null (category_id),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete set null (task_id)
);

-- ---------------------------------------------------------------- calendar events
create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'event' check (kind in ('event', 'class', 'exam')),
  title text not null check (char_length(title) between 1 and 300),
  notes text check (char_length(notes) <= 10000),
  location text check (char_length(location) <= 300),
  category_id uuid,
  subject_id uuid,
  all_day boolean not null default false,
  start_at timestamptz,
  end_at timestamptz,
  start_date date,
  end_date date,                 -- inclusive
  recurrence jsonb check (recurrence is null or jsonb_typeof(recurrence) = 'object'),
  exdates date[] not null default '{}',
  external_source text check (external_source in ('google')),
  external_id text,
  external_etag text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  check (case when all_day
    then start_date is not null and end_date is not null and end_date >= start_date and start_at is null and end_at is null
    else start_at is not null and end_at is not null and end_at > start_at and start_date is null and end_date is null end),
  foreign key (category_id, user_id) references public.categories (id, user_id) on delete set null (category_id),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete set null (subject_id)
);

-- ---------------------------------------------------------------- inbox
create table public.inbox_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'task', 'idea', 'url', 'academic', 'project', 'reminder')),
  content text not null check (char_length(content) between 1 and 10000),
  url text check (char_length(url) <= 2000),
  processed_at timestamptz,
  outcome text check (outcome in ('task', 'event', 'project', 'requirement', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- triggers, RLS, grants
do $$
declare t text;
begin
  foreach t in array array['user_settings', 'categories', 'terms', 'subjects', 'grading_categories', 'study_topics',
    'projects', 'milestones', 'tasks', 'academic_requirements', 'assessments', 'events', 'inbox_items']
  loop
    execute format('create trigger touch before update on public.%I for each row execute function private.touch()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    -- Supabase's default privileges grant ALL (incl. TRUNCATE, which ignores RLS) to anon and authenticated: start from nothing.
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

-- ---------------------------------------------------------------- atomic recurring completion
-- Completes a task and, for a recurring task, inserts the next occurrence in one transaction.
-- Idempotent: completing an already-completed task changes nothing and creates nothing.
-- Concurrent calls serialize on the row lock; the unique series index is the second backstop.
create function public.complete_task(p_id uuid, p_next jsonb default null)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  t public.tasks;
  n public.tasks;
begin
  update public.tasks
     set status = 'completed', completed_at = now(), series_id = case when recurrence is not null then coalesce(series_id, id) else series_id end
   where id = p_id and status <> 'completed'
  returning * into t;

  if not found then
    select * into t from public.tasks where id = p_id;
    if not found then raise exception 'task not found' using errcode = 'P0002'; end if;
    return jsonb_build_object('task', to_jsonb(t), 'next', null, 'changed', false);
  end if;

  if t.recurrence is not null and p_next is not null then
    insert into public.tasks (id, kind, title, notes, status, priority, category_id, project_id, subject_id, topic_id,
      due_date, due_at, scheduled_start, scheduled_end, estimate_min, recurrence, series_id, links, sort_order)
    values (coalesce((p_next->>'id')::uuid, gen_random_uuid()), t.kind, t.title, t.notes, 'todo', t.priority, t.category_id,
      t.project_id, t.subject_id, t.topic_id,
      (p_next->>'due_date')::date, (p_next->>'due_at')::timestamptz,
      (p_next->>'scheduled_start')::timestamptz, (p_next->>'scheduled_end')::timestamptz,
      t.estimate_min, t.recurrence, t.series_id, t.links, t.sort_order)
    on conflict do nothing
    returning * into n;
  end if;

  -- next_skipped: a next occurrence was requested but one already exists for that date (the client warns).
  return jsonb_build_object('task', to_jsonb(t), 'next', case when n.id is null then null else to_jsonb(n) end, 'changed', true,
    'next_skipped', t.recurrence is not null and p_next is not null and n.id is null);
end $$;
revoke all on function public.complete_task(uuid, jsonb) from public, anon;
grant execute on function public.complete_task(uuid, jsonb) to authenticated;
