-- Notes, manual money tracking, and two preferences (currency, daily limit).
-- Additive only: the previous app version keeps working against this schema, so it is applied before the new app is released.

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  body text check (char_length(body) <= 20000),
  subject_id uuid,
  project_id uuid,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (subject_id, user_id) references public.subjects (id, user_id) on delete set null (subject_id),
  foreign key (project_id, user_id) references public.projects (id, user_id) on delete set null (project_id)
);

-- What was spent or received, typed in by the owner. No accounts, balances or transactions from a bank.
create table public.money_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  entry_date date not null,
  kind text not null default 'expense' check (kind in ('expense', 'income')),
  amount numeric(12, 2) not null check (amount > 0),
  category text not null check (char_length(category) between 1 and 60),
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index money_entries_by_date on public.money_entries (user_id, entry_date);

create table public.money_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  category text not null check (char_length(category) between 1 and 60),
  monthly_limit numeric(12, 2) not null check (monthly_limit > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, category)
);

alter table public.user_settings
  add column currency text not null default 'PHP' check (currency ~ '^[A-Z]{3}$'),
  add column daily_limit smallint not null default 300 check (daily_limit between 30 and 960);

-- An inbox line can also become a note or a money entry.
alter table public.inbox_items drop constraint inbox_items_outcome_check,
  add constraint inbox_items_outcome_check check (outcome in ('task', 'event', 'project', 'requirement', 'note', 'money', 'archived'));

-- Same guard as every other personal table: owner only, through RLS, with no privileges for anon.
do $$
declare t text;
begin
  foreach t in array array['notes', 'money_entries', 'money_budgets']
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
