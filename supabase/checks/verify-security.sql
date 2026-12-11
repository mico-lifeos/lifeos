-- Read-only verification of the security setup on a hosted project. Run with:
--   supabase db query --remote=<ref> -f supabase/checks/verify-security.sql
-- Every row should show ok = true.
with t(name) as (values ('user_settings'), ('categories'), ('terms'), ('subjects'), ('grading_categories'), ('study_topics'),
  ('projects'), ('milestones'), ('tasks'), ('academic_requirements'), ('assessments'), ('events'), ('inbox_items'))
select 'rls enabled+forced: ' || t.name as check, (c.relrowsecurity and c.relforcerowsecurity) as ok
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
select 'app_owner: no API table rights', not has_table_privilege('anon', 'private.app_owner', 'select,insert,update,delete,truncate')
  and not has_table_privilege('authenticated', 'private.app_owner', 'select,insert,update,delete,truncate')
union all
select 'app_owner: RLS enabled', (select relrowsecurity from pg_class where oid = 'private.app_owner'::regclass)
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
select 'complete_task is security invoker', (select not prosecdef from pg_proc where oid = 'public.complete_task(uuid, jsonb)'::regprocedure)
union all
select 'allow-list rows (expect 0 or 1): ' || (select count(*) from private.app_owner), (select count(*) <= 1 from private.app_owner);
