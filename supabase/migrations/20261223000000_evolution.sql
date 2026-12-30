-- Goals, habits, focus sessions, Claude activity log and planning preferences.
-- Additive only: the previous app version keeps working against this schema, so it is applied before the new app is released.

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  why text check (char_length(why) <= 2000),
  area text not null default 'personal' check (area in ('academics', 'career', 'health', 'finance', 'personal', 'skills')),
  status text not null default 'active' check (status in ('active', 'paused', 'achieved', 'dropped')),
  target_date date,
  metric_unit text check (char_length(metric_unit) <= 30),
  metric_target double precision check (metric_target > 0),
  metric_current double precision,
  achieved_at timestamptz,
  sort_order double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

alter table public.projects
  add column goal_id uuid,
  add foreign key (goal_id, user_id) references public.goals (id, user_id) on delete set null (goal_id);

create table public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  goal_id uuid,
  weekdays smallint[] not null default '{}' check (cardinality(weekdays) <= 7 and weekdays <@ '{0,1,2,3,4,5,6}'::smallint[]),
  times_per_week smallint not null default 3 check (times_per_week between 1 and 7),
  unit text check (char_length(unit) <= 30),
  color text not null default 'green' check (color in ('gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'indigo', 'purple', 'pink')),
  start_date date not null,
  archived boolean not null default false,
  sort_order double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (goal_id, user_id) references public.goals (id, user_id) on delete set null (goal_id)
);

create table public.habit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  habit_id uuid not null,
  log_date date not null,
  amount double precision,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (habit_id, log_date),
  foreign key (habit_id, user_id) references public.habits (id, user_id) on delete cascade
);

create table public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid,
  subject_id uuid,
  started_at timestamptz not null,
  ended_at timestamptz,               -- null while running
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at),
  foreign key (task_id, user_id) references public.tasks (id, user_id) on delete set null (task_id),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete set null (subject_id)
);
create unique index focus_sessions_one_running on public.focus_sessions (user_id) where ended_at is null;

create table public.activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source text not null default 'claude' check (source in ('claude', 'connector')),
  action text not null check (char_length(action) <= 60),
  summary text not null check (char_length(summary) <= 2000),
  undo jsonb check (undo is null or jsonb_typeof(undo) = 'object'),
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_settings
  add column plan_start smallint not null default 480 check (plan_start between 0 and 1439),
  add column plan_end smallint not null default 1320 check (plan_end between 1 and 1440),
  add column default_estimate smallint not null default 45 check (default_estimate between 5 and 600),
  add column today_layout jsonb check (today_layout is null or jsonb_typeof(today_layout) = 'object'),
  add column assistant_auto text[] not null default '{}' check (cardinality(assistant_auto) <= 20),
  add constraint user_settings_plan_window check (plan_end > plan_start);

-- Same guard as every other personal table: owner only, through RLS, with no privileges for anon.
do $$
declare t text;
begin
  foreach t in array array['goals', 'habits', 'habit_logs', 'focus_sessions', 'activity']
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
