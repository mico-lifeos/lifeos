# Google sources and the morning run

Optional. With it the website reads Google Calendar and Google Classroom, and the morning briefing is made while LifeOS is closed. Without it everything else works:
the briefing is made when LifeOS is first opened after its time, a Classroom list can be pasted, and inside Claude the calendar is read through your own connection.

Nothing here is switched on by a release. Every step below is a decision of the owner. Cost: none on the Free plans.

## How it works

`supabase/functions/google` (source: `src/server`) does all of it. A small job in the database starts it every five minutes; it looks whether today's briefing is due and otherwise
answers at once. When it is due, it claims the day's row in `briefings`, reads the sources, writes what changed and makes the briefing. The row is the lock: a second run or the open app
finds it claimed and leaves it alone. A source that does not answer is asked three times. The briefing then says what is missing, and the run repeats after 5, 10, 20 and 40 minutes, five
times a day at most. A run that broke off is taken over after three minutes. A missed morning is made up for at the next start and shows the time it was really made.

LifeOS asks Google for reading only: `calendar.calendarlist.readonly`, `calendar.events.readonly`, `classroom.courses.readonly`, `classroom.coursework.me.readonly`. It leaves descriptions,
guests, files and grades out of its questions, so they never arrive. The sign-in stands encrypted in Supabase Vault, and only the function can ask for it.

## Before you start

- Which accounts? A school account may only be used if the school allows other apps. If it does not, Google says so on its own page and LifeOS keeps nothing.
- A Google project in "Testing" ends every sign-in after seven days. That is good for a trial and useless for a daily run. Publish the project, or use Google's mode for personal use, before relying on it.
- Try it on `lifeos-dev` with an account of your own first, then on production.

## Switching it on

1. **Backup.** Settings, Your data, Save a full backup.
2. **Database.** Apply the migrations up to `20261225010000_sources` (docs/operations.md, 2d), then run `supabase/checks/verify-security.sql`: every row must be true.
3. **Google.** In the Google Cloud console create a project, switch on the Google Calendar API and the Google Classroom API, fill in the consent screen with the four permissions above, and create an OAuth client of the
   type Web application. Its only redirect address: `https://<ref>.supabase.co/functions/v1/google/callback`.
4. **Secrets.** Type them yourself, in the dashboard (Edge Functions, Secrets) and nowhere else: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `LIFEOS_URL` with the address of the website, ending in `/`.
5. **Function.** `npm run build:connector`, then `npx supabase functions deploy google --project-ref <ref> --use-api`.
6. **Connect.** Website, Settings, Connections: Connect Google Calendar, Connect Google Classroom. Give each account a short name. Check the classes and calendars that are read, and which subject each class belongs to.
7. **Schedule.** Put the project's reference into `supabase/schedule/morning-run.sql` and run it in the SQL editor. The queries at its end show the starts, the answers and the briefings.
8. **The first morning.** Until a run was seen at the set time with LifeOS closed, the daily run counts as not proven. It shows as "made by the server" in Settings, The last runs.

## Taking it back

- One source: Settings, Connections, Remove. This ends the access at Google, forgets the sign-in and deletes what was kept. If two sources use the same Google account, the access ends with the last one, because Google ends all of them together.
- Taking a source out inside Claude forgets the sign-in too, but does not end the access at Google. Google lists it under your account's connections.
- The schedule: pause or remove it with the last lines of `supabase/schedule/morning-run.sql`. The briefing is then made when LifeOS is opened.
- Everything: remove the schedule, `npx supabase functions delete google --project-ref <ref>`, delete the three secrets, delete the OAuth client at Google. The tables may stay; without the function nothing fills them.

## Good to know

- Briefings are kept for 30 days, items from outside for 60 days after their date. A backup holds neither sign-ins nor keys; after a Replace import you sign in to Google again.
- A free Supabase project is paused after about a week without use. The job itself does not run then. LifeOS makes the briefing when it is opened, and Settings shows that the server has stopped.
- The key of the schedule can start the run and do nothing else. It is made inside the database. While a start is waiting to be sent, it stands readable in `net.http_request_queue`; that is why it is a key of its own and not a key of the project.
- Logs hold the kind of outcome, the number of tries and milliseconds, never titles, names or answers of Google.

## Checks

`npx vitest run tests/server` runs the function against the real migrations and a made-up Google. `PROVE_RUN=1 npx vitest run tests/server/clock` lets the real clock start it over HTTP and takes up to 80 seconds.
