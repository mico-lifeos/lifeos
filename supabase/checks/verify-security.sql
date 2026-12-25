-- Read-only verification of the security setup on a hosted project. Run with:
--   supabase db query --remote=<ref> -f supabase/checks/verify-security.sql
-- Every row should show ok = true. A missing table or function makes the whole script fail, which is also a "no".
-- The parts marked connector exist after 20261223010000_connector.sql, even when the connector is never switched on.
with t(name) as (values ('user_settings'), ('categories'), ('terms'), ('subjects'), ('grading_categories'), ('study_topics'),
  ('projects'), ('milestones'), ('tasks'), ('academic_requirements'), ('assessments'), ('events'), ('inbox_items'),
  ('goals'), ('habits'), ('habit_logs'), ('focus_sessions'), ('activity'),
  ('notes'), ('money_entries'), ('money_budgets'),
  ('syllabi'), ('source_items'), ('source_state'), ('briefings')),
h(name) as (values ('app_owner'), ('oauth_client'), ('app_code'), ('source_key'), ('source_signin')),
s(name) as (values ('source_signin_start(uuid, text, text, text)'), ('source_signin_finish(text)'), ('source_key_keep(uuid, text, text, text)'), ('source_key_read(uuid, text, text)'),
  ('source_key_drop(uuid, text, text)'), ('run_owner(text)'))
select 'no table is missing from this list' as check, (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')) = (select count(*) from t) as ok
union all
select 'rls enabled+forced: ' || t.name, (c.relrowsecurity and c.relforcerowsecurity)
from t join pg_class c on c.relname = t.name and c.relnamespace = 'public'::regnamespace
union all
select 'policies (4): ' || t.name, (select count(*) = 4 from pg_policies p where p.schemaname = 'public' and p.tablename = t.name
  and p.roles = '{authenticated}' and coalesce(p.qual, p.with_check) like '%is_owner%') from t
union all
select 'anon has no table rights: ' || t.name, not (has_table_privilege('anon', 'public.' || t.name, 'select,insert,update,delete,truncate,references,trigger')) from t
union all
select 'authenticated has only select/insert/update/delete: ' || t.name,
  has_table_privilege('authenticated', 'public.' || t.name, 'select') and has_table_privilege('authenticated', 'public.' || t.name, 'insert')
  and has_table_privilege('authenticated', 'public.' || t.name, 'update') and has_table_privilege('authenticated', 'public.' || t.name, 'delete')
  and not has_table_privilege('authenticated', 'public.' || t.name, 'truncate,references,trigger') from t
union all
select 'no API rights, RLS on, no policies: private.' || h.name, not has_table_privilege('anon', 'private.' || h.name, 'select,insert,update,delete,truncate')
  and not has_table_privilege('authenticated', 'private.' || h.name, 'select,insert,update,delete,truncate')
  and (select relrowsecurity from pg_class where oid = ('private.' || h.name)::regclass) and not exists (select 1 from pg_policies p where p.schemaname = 'private' and p.tablename = h.name) from h
union all
select 'anon cannot execute complete_task', not has_function_privilege('anon', 'public.complete_task(uuid, jsonb)', 'execute')
union all
select 'anon cannot execute am_i_owner', not has_function_privilege('anon', 'public.am_i_owner()', 'execute')
union all
select 'authenticated can execute complete_task', has_function_privilege('authenticated', 'public.complete_task(uuid, jsonb)', 'execute')
union all
select 'is_owner is security definer with empty search_path',
  (select prosecdef and array_to_string(proconfig, ',') in ('search_path=""', 'search_path=') from pg_proc where oid = 'private.is_owner()'::regprocedure)
union all
select 'connector: is_owner refuses clients that are not listed', (select prosrc like '%client_id%' and prosrc like '%private.oauth_client%' from pg_proc where oid = 'private.is_owner()'::regprocedure)
union all
select 'connector: anon cannot create or test an app code', not has_function_privilege('anon', 'public.new_app_code()', 'execute') and not has_function_privilege('anon', 'public.check_app_code(text)', 'execute')
union all
select 'connector: a code cannot be created with a connector token', (select prosecdef and prosrc like '%client_id%' and array_to_string(proconfig, ',') in ('search_path=""', 'search_path=') from pg_proc where oid = 'public.new_app_code()'::regprocedure)
union all
select 'connector: approved clients (expect 0 or 1): ' || (select count(*) from private.oauth_client), (select count(*) <= 1 from private.oauth_client)
union all
select 'Google sign-ins: only the server part can call ' || s.name, has_function_privilege('service_role', 'public.' || s.name, 'execute')
  and not has_function_privilege('anon', 'public.' || s.name, 'execute') and not has_function_privilege('authenticated', 'public.' || s.name, 'execute')
  and (select prosecdef and array_to_string(proconfig, ',') in ('search_path=""', 'search_path=') from pg_proc where oid = ('public.' || s.name)::regprocedure) from s
union all
select 'Google sign-ins: every stored one belongs to a source that is still in LifeOS', not exists (select 1 from private.source_key k
  where not exists (select 1 from public.source_state x where x.user_id = k.user_id and x.source = k.source and x.account = k.account))
union all
select 'no other function in public can be called by anon', not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute'))
union all
select 'complete_task is security invoker', (select not prosecdef from pg_proc where oid = 'public.complete_task(uuid, jsonb)'::regprocedure)
union all
select 'allow-list rows (expect 0 or 1): ' || (select count(*) from private.app_owner), (select count(*) <= 1 from private.app_owner);
