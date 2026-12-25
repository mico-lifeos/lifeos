// A made-up Google for the tests and for the local proof of the morning run: Google's addresses, pages and faults with invented people and classes.
// It sends more than LifeOS asks for (notes, guests, grades), so the tests can show that none of it is kept.
type Fault = number | 'silent' | { status: number; body?: object; after?: number }
type Who = 'home' | 'school'
export const PRIVATE = ['Private note', 'guest@example.test', 'me.home@example.test', 'me.school@example.test', 'assignedGrade', 'Read chapter 4'] // must never be kept, logged or answered

export function fakeGoogle() {
  const keys = new Map<string, { who: Who; alive: boolean }>(), codes = new Map<string, Who>(), faults: { when: RegExp; answers: Fault[] }[] = [], calls: { method: string; url: URL; body: URLSearchParams }[] = []
  const event = (id: string, summary: string, start: object, end: object, more = {}) => ({ id, status: 'confirmed', summary, start, end, htmlLink: `https://www.google.com/calendar/event?eid=${id}`, etag: `"${id}1"`, created: '2026-11-02T01:00:00Z', updated: '2026-11-02T01:00:00Z',
    description: 'Private note', organizer: { email: 'guest@example.test' }, attendees: [{ email: 'guest@example.test', responseStatus: 'accepted' }, { email: 'me.home@example.test', self: true, responseStatus: 'accepted' }], ...more })
  const at = (t: string) => ({ dateTime: `${t}:00+08:00` })
  const g = {
    calls, keys, size: 2, // rows on a page, small so that every list has several
    calendars: { home: [{ id: 'me.home@example.test', summary: 'me.home@example.test', primary: true }, { id: 'fam1', summary: 'Family', summaryOverride: 'Home and family' }], school: [{ id: 'me.school@example.test', summary: 'me.school@example.test', primary: true }] } as Record<Who, any[]>,
    events: { home: { primary: [event('e1', 'Dentist', at('2026-12-28T09:30'), at('2026-12-28T10:15')), event('e2', 'Gym', at('2026-12-28T17:00'), at('2026-12-28T18:00')), event('e3', 'Year-end holiday', { date: '2026-12-31' }, { date: '2027-01-01' })], fam1: [event('e9', 'Dinner', at('2026-12-28T19:00'), at('2026-12-28T20:30'))] }, school: { primary: [event('s1', 'Org meeting', at('2026-12-28T15:00'), at('2026-12-28T16:00'))] } } as Record<Who, Record<string, any[]>>,
    courses: [{ id: '501', name: 'Hydraulics (demo)' }, { id: '502', name: 'Steel Design (demo)' }] as any[],
    works: { 501: [{ id: 'w1', title: 'Problem set 4', state: 'PUBLISHED', alternateLink: 'https://classroom.google.com/c/501/a/w1', updateTime: '2026-12-20T01:00:00Z', dueDate: { year: 2026, month: 12, day: 28 }, dueTime: { hours: 15, minutes: 59 }, description: 'Read chapter 4' },
      { id: 'w2', title: 'Lab report', state: 'PUBLISHED', alternateLink: 'https://classroom.google.com/c/501/a/w2', updateTime: '2026-12-19T01:00:00Z', dueDate: { year: 2026, month: 12, day: 30 } }, { id: 'w3', title: 'Reading', state: 'PUBLISHED', alternateLink: 'https://classroom.google.com/c/501/a/w3', updateTime: '2026-12-18T01:00:00Z' }], 502: [] } as Record<string, any[]>,
    done: { 501: [{ courseWorkId: 'w1', state: 'CREATED' }, { courseWorkId: 'w2', state: 'TURNED_IN', assignedGrade: 91 }, { courseWorkId: 'w3', state: 'CREATED' }], 502: [] } as Record<string, any[]>,
    /** The owner says yes on Google's page: the code Google sends back. */
    agree: (who: Who) => { const code = `code-${codes.size + 1}`; codes.set(code, who); return code },
    /** The next questions that fit get these answers instead. */
    fail: (when: RegExp, ...answers: Fault[]) => { faults.push({ when, answers }) },
    calm: () => { faults.length = 0; calls.length = 0 },
    http: (async (input: string, init: RequestInit = {}) => {
      const url = new URL(input), body = new URLSearchParams(init.body as URLSearchParams ?? ''), method = init.method ?? 'GET'
      calls.push({ method, url, body })
      if (init.signal?.aborted) throw new DOMException('late', 'AbortError')
      const f = faults.find(x => x.answers.length && x.when.test(input)), fault = f?.answers.shift()
      if (fault === 'silent') throw new TypeError('fetch failed')
      if (fault) { const { status, body: b, after } = typeof fault === 'number' ? { status: fault, body: undefined, after: undefined } : fault; return Response.json(b ?? { error: { code: status, status: status === 429 ? 'RESOURCE_EXHAUSTED' : status === 403 ? 'PERMISSION_DENIED' : 'UNAVAILABLE' } }, { status, headers: after ? { 'retry-after': String(after) } : {} }) }
      if (url.host === 'oauth2.googleapis.com') {
        if (url.pathname === '/revoke') { const k = keys.get(body.get('token')!); if (!k?.alive) return Response.json({ error: 'invalid_token' }, { status: 400 }); for (const x of keys.values()) if (x.who === k.who) x.alive = false; return Response.json({}) }
        if (body.get('client_secret') !== 'made-up-client') return Response.json({ error: 'invalid_client' }, { status: 401 })
        if (body.get('grant_type') === 'authorization_code') { const who = codes.get(body.get('code')!); codes.delete(body.get('code')!); if (!who) return Response.json({ error: 'invalid_grant' }, { status: 400 }); const key = `made-up-key-${keys.size + 1}`; keys.set(key, { who, alive: true }); return Response.json({ access_token: `pass:${key}`, refresh_token: key, expires_in: 3599, token_type: 'Bearer' }) }
        const key = body.get('refresh_token')!
        return keys.get(key)?.alive ? Response.json({ access_token: `pass:${key}`, expires_in: 3599, token_type: 'Bearer' }) : Response.json({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, { status: 400 })
      }
      const k = keys.get(String((init.headers as Record<string, string>)?.Authorization).replace('Bearer pass:', ''))
      if (!k?.alive) return Response.json({ error: { code: 401, errors: [{ reason: 'authError' }] } }, { status: 401 })
      const page = (key: string, rows: any[]) => { const i = Number(url.searchParams.get('pageToken') ?? 0), part = rows.slice(i, i + g.size); return Response.json({ ...(part.length && { [key]: part }), ...(i + g.size < rows.length && { nextPageToken: String(i + g.size) }) }) }
      const p = url.pathname, course = p.match(/courses\/(\d+)\/courseWork/)?.[1], cal = p.match(/calendars\/([^/]+)\/events/)?.[1]
      if (p.endsWith('/calendarList')) return page('items', g.calendars[k.who])
      if (cal) {
        const rows = g.events[k.who][decodeURIComponent(cal)], ms = (x: any) => Date.parse(x.dateTime ?? `${x.date}T00:00:00+08:00`), [a, b] = ['timeMin', 'timeMax'].map(q => Date.parse(url.searchParams.get(q)!))
        return rows ? page('items', rows.filter(e => ms(e.end) > a && ms(e.start) < b)) : Response.json({ error: { code: 404, errors: [{ reason: 'notFound' }] } }, { status: 404 })
      }
      if (course) return p.endsWith('/studentSubmissions') ? page('studentSubmissions', g.done[course]) : page('courseWork', g.works[course])
      if (p.endsWith('/courses')) return page('courses', g.courses)
      return Response.json({ error: { code: 404 } }, { status: 404 })
    }) as unknown as typeof fetch,
  }
  return g
}
