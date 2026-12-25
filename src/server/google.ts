// Reads Google Calendar and Google Classroom with a sign-in of the owner. Reading only, and only the fields LifeOS keeps:
// descriptions, guests, files and grades are not asked for, so they never arrive here. Nothing of an answer goes into a log.
import { addDays, zoned } from '../domain/dates'
import { eventSeen, workSeen, type Problem, type Seen } from '../domain/sources'
import type { ISODate } from '../domain/types'
import type { CalendarRead, Service } from '../platform'

/** One sign-in serves one source, so it asks for no more than that source needs. */
const SCOPES: Record<Service, string[]> = { google_calendar: ['calendar.calendarlist.readonly', 'calendar.events.readonly'], google_classroom: ['classroom.courses.readonly', 'classroom.coursework.me.readonly'] }
const CALENDAR = 'https://www.googleapis.com/calendar/v3/', CLASSROOM = 'https://classroom.googleapis.com/v1/', OAUTH = 'https://oauth2.googleapis.com/'
const PAGES = 40, TURNS = 3

/** `code` is Google's own short word for what went wrong, such as “429 rateLimitExceeded”. */
export class GoogleError extends Error { constructor(readonly problem: Problem, readonly code: string) { super(`Google: ${code}`) } }
export interface Listed { id: string; name: string; /** The account's own calendar. */ main: boolean }
interface Options { id: string; secret: string; redirect: string; http?: typeof fetch; wait?: (ms: number) => Promise<unknown>; /** After this no answer is waited for. */ until?: AbortSignal }

export function google({ id, secret, redirect, http = fetch, wait = ms => new Promise(r => setTimeout(r, ms)), until }: Options) {
  /** Asks at most three times, and again only where waiting helps: no answer, too many questions, a fault at Google. */
  async function ask(url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
    for (let turn = 1; ; turn++) {
      const answer = await http(url, { ...init, ...(until && { signal: until }) }).catch(() => null), body: any = await answer?.json().catch(() => null)
      if (answer?.ok && body && typeof body === 'object') return body
      const status = answer?.status ?? 0, why = String(body?.error?.errors?.[0]?.reason ?? body?.error?.status ?? body?.error ?? 'no answer').replace(/\W+/g, ' ').slice(0, 60)
      const busy = !answer || answer.ok || status === 429 || status >= 500 || (status === 403 && /rateLimit|quota|EXHAUSTED/i.test(why))
      if (busy && turn < TURNS && !until?.aborted) await wait(Math.min((Number(answer?.headers.get('retry-after')) || 2 ** (turn - 1)) * 1000, 15_000) + Math.random() * 400)
      else throw new GoogleError(why === 'invalid_grant' ? 'signed_out' : status === 403 && !busy ? 'refused' : 'failed', `${status} ${why}`)
    }
  }
  const form = (path: string, fields: Record<string, string>) => ask(OAUTH + path, { method: 'POST', body: new URLSearchParams(fields) })
  /** Hands over every row, page by page. Rejects when a page is missing, so “all of it” is never claimed wrongly. */
  async function each(url: string, key: string, token: string, take: (row: any) => void) {
    for (let page = 0, next = ''; page < PAGES; page++) {
      const r = await ask(url + (next && `&pageToken=${encodeURIComponent(next)}`), { headers: { Authorization: `Bearer ${token}` } }), rows = r[key] ?? [] // Google leaves an empty list out
      if (!Array.isArray(rows)) throw new GoogleError('failed', 'unreadable')
      rows.forEach(take)
      if (!r.nextPageToken) return
      next = String(r.nextPageToken)
    }
    throw new GoogleError('failed', 'too many pages')
  }
  const text = (v: unknown) => { if (typeof v !== 'string' || !v) throw new GoogleError('failed', 'unreadable'); return v }

  return {
    /** Google's own page, where the owner says yes or no. */
    page: (service: Service, state: string) => `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: id, redirect_uri: redirect, response_type: 'code', scope: SCOPES[service].map(s => `https://www.googleapis.com/auth/${s}`).join(' '), access_type: 'offline', prompt: 'consent select_account', state })}`,
    /** The lasting sign-in for the code Google sent back, and a first pass that is good for an hour. */
    async exchange(code: string) { const r = await form('token', { code, client_id: id, client_secret: secret, redirect_uri: redirect, grant_type: 'authorization_code' }); return { key: text(r.refresh_token), token: text(r.access_token) } },
    async token(key: string) { return text((await form('token', { refresh_token: key, client_id: id, client_secret: secret, grant_type: 'refresh_token' })).access_token) },
    /** Ends the access at Google. False when Google did not confirm it. */
    revoke: (key: string) => form('revoke', { token: key }).then(() => true, e => /invalid_token|invalid_grant/.test(e.code)), // both: it had ended before

    async list(service: Service, token: string): Promise<Listed[]> {
      const out: Listed[] = [], add = (x: any, main: boolean, name: unknown) => { if (typeof x?.id === 'string' && x.id && x.id.length <= 500) out.push({ id: main ? 'primary' : x.id, main, name: String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Without a name' }) }
      // The id and usually the name of the account's own calendar are its address. LifeOS does not need the address, so it does not keep it.
      if (service === 'google_calendar') await each(`${CALENDAR}users/me/calendarList?minAccessRole=reader&maxResults=250&fields=nextPageToken,items(id,summary,summaryOverride,primary)`, 'items', token, c => add(c, c?.primary === true, c?.primary ? 'Main calendar' : c?.summaryOverride ?? c?.summary))
      else await each(`${CLASSROOM}courses?studentId=me&courseStates=ACTIVE&pageSize=100&fields=nextPageToken,courses(id,name)`, 'courses', token, c => add(c, false, c?.name))
      return out
    },
    /** Events of these days, or all coursework with the owner's own submission. Never rejects: what could not be read to its last page is missing in `complete`. */
    async read(service: Service, token: string, account: string, which: { id: string; name: string }[], from: ISODate, to: ISODate, tz: string): Promise<Omit<CalendarRead, 'at'>> {
      const seen: Seen[] = [], complete: string[] = [], problems: Problem[] = [], add = (s: Seen | null) => { if (s) seen.push(s) }
      await Promise.all(which.map(async c => {
        const of = { source: service, account, ...c }
        try {
          if (service === 'google_calendar') await each(`${CALENDAR}calendars/${encodeURIComponent(c.id)}/events?${new URLSearchParams({ singleEvents: 'true', showDeleted: 'true', orderBy: 'startTime', maxResults: '250', maxAttendees: '1', timeMin: zoned(from, '00:00', tz), timeMax: zoned(addDays(to, 1), '00:00', tz) })}&fields=nextPageToken,items(id,status,summary,location,start,end,transparency,htmlLink,etag,created,updated,attendees(self,responseStatus))`, 'items', token, e => add(eventSeen(e, of, tz)))
          else { // without the submissions a finished assignment would look unfinished: both or nothing
            const course = `${CLASSROOM}courses/${encodeURIComponent(c.id)}/courseWork`, works: any[] = [], mine = new Map<string, unknown>()
            await Promise.all([each(`${course}?pageSize=100&fields=nextPageToken,courseWork(id,title,state,alternateLink,updateTime,dueDate,dueTime)`, 'courseWork', token, w => works.push(w)),
              each(`${course}/-/studentSubmissions?userId=me&pageSize=100&fields=nextPageToken,studentSubmissions(courseWorkId,state,late)`, 'studentSubmissions', token, s => mine.set(s?.courseWorkId, s))])
            for (const w of works) add(workSeen(w, mine.get(w?.id), of))
          }
          complete.push(c.id)
        } catch (e) { problems.push(e instanceof GoogleError ? e.problem : 'failed') }
      }))
      return { seen, complete, ...(problems.length > 0 && { problem: problems.includes('failed') ? 'failed' : problems[0] }) }
    },
  }
}
export type Google = ReturnType<typeof google>
