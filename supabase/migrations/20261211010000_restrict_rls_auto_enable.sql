-- Projects created with Supabase's "automatically enable RLS" option get public.rls_auto_enable(), a SECURITY DEFINER
-- event-trigger function that the API roles may execute. Event triggers do not need EXECUTE to fire, so remove it from
-- every API role (Supabase security advisor lints 0028 / 0029). No-op where the function does not exist.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke all on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
