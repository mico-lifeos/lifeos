-- Switches the morning run on. Not a migration on purpose: it runs only when the owner decides to, in the SQL editor, after docs/morning-run.md steps 1 to 5.
-- Replace <ref> by the project's reference. Running it again is safe: the key is kept, and a job of the same name is replaced.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- The key that may start the run and nothing else. It is made here and never leaves the project.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'lifeos_run_key', 'LifeOS: starts the morning run')
where not exists (select 1 from vault.secrets where name = 'lifeos_run_key');

-- Every five minutes the function looks whether the briefing is due. If not, it answers at once. About 8,900 calls a month of the 500,000 that are free.
select cron.schedule('lifeos-morning', '*/5 * * * *', $job$
  select net.http_post(
    url := 'https://<ref>.supabase.co/functions/v1/google/run',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-lifeos-run', (select decrypted_secret from vault.decrypted_secrets where name = 'lifeos_run_key')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000)
$job$);

-- The history of the jobs grows without end otherwise.
select cron.schedule('lifeos-tidy', '17 3 * * *', $job$ delete from cron.job_run_details where end_time < now() - interval '14 days' $job$);

-- Look: the last starts, and what the function answered (kept for a few hours).
--   select start_time, status, return_message from cron.job_run_details order by start_time desc limit 12;
--   select created, status_code, content from net._http_response order by created desc limit 12;
--   select day, state, made_by, tries, made_at from public.briefings order by day desc limit 7;
-- Pause and go on:
--   select cron.alter_job((select jobid from cron.job where jobname = 'lifeos-morning'), active := false);
--   select cron.alter_job((select jobid from cron.job where jobname = 'lifeos-morning'), active := true);
-- Take it back for good:
--   select cron.unschedule('lifeos-morning'); select cron.unschedule('lifeos-tidy');
--   delete from vault.secrets where name = 'lifeos_run_key';
