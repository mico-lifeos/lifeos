// The daily briefing: a quiet line on Today until it was opened, and the panel with all of it. It shows the saved briefing, so it says what was true when it was made, and when that was.
import { useEffect } from 'react'
import { hasContent } from '../app/brief'
import { href, navigate, setQuery, stepBack, withQuery } from '../app/router'
import { useWorld } from '../app/world'
import { useSettings, useWrite } from '../data/store'
import type { Line } from '../domain/ask'
import { clock, formatDate, formatTime, glue, isISODate } from '../domain/dates'
import type { Briefing } from '../domain/types'
import { words } from '../domain/words'
import { Lines } from '../ui/Lines'
import { Dialog, Loading } from '../ui/ui'
import { plain } from './Day'

const BY: Record<Briefing['made_by'], string> = { schedule: 'by the server, on time', open: 'when LifeOS was opened', you: 'when you asked for it' }
const FEW = 5 // read at a glance; the rest opens on demand
/** “at 7:01 AM, when LifeOS was opened” */
export const madeAt = (b: Pick<Briefing, 'made_at' | 'made_by'>, tz: string) => `at ${formatTime(b.made_at!, tz)}, ${BY[b.made_by]}`

export function BriefLine() {
  const { v: { tz }, brief: { today, loose, coming } } = useWorld()
  if (coming) return <p className="brief-line">Today’s briefing is being made.</p>
  if (!loose && (!hasContent(today) || today.seen_at)) return null
  return <p className="brief-line"><a className="live" href={withQuery({ brief: '1' })} onClick={plain(() => setQuery({ brief: '1' }, true))}><span>Today’s briefing</span></a>{today?.made_at ? <> was made at <span className="num">{formatTime(today.made_at, tz)}</span>.</> : ' is ready.'}</p>
}

/** `day`: '1' for today, or an earlier day. */
export function BriefPanel({ day }: { day: string }) {
  const { v, brief } = useWorld(), { brief: S, display_name } = useSettings(), write = useWrite(), { tz, now, D0 } = v
  const iso = isISODate(day) ? day : D0, today = iso === D0, row = brief.rows.find(b => b.day === iso) ?? null, loose = today ? brief.loose : null, saved = hasContent(row) ? row : null, c = loose ?? saved?.content ?? null
  const close = () => stepBack({ brief: null }), hour = Math.floor(v.minute / 60), unseen = saved && !saved.seen_at ? saved.id : null
  useEffect(() => { if (unseen) void write.update('briefings', unseen, { seen_at: new Date().toISOString() }, { quiet: true, force: true }) }, [unseen, write])
  const part = (title: string, lines: Line[], after?: string) => lines.length > 0 && <section><h3>{title}</h3><Lines lines={lines.slice(0, FEW)} onGo={navigate} />{lines.length > FEW && <details><summary>{words(lines.length - FEW)} more</summary><Lines lines={lines.slice(FEW)} onGo={navigate} /></details>}{after && <p className="hint">{after}</p>}</section>
  const long = formatDate(iso, { weekday: 'long', month: 'long', day: 'numeric' }), title = today ? `Good ${hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${display_name ? `, ${display_name}` : ''}` : `Briefing of ${long}`
  return (
    <Dialog open onClose={close} title={title} footer={<>{today && <button type="button" className={`btn${c ? ' btn-ghost left' : ' btn-primary'}`} disabled={brief.making} onClick={() => void brief.make()}>{brief.making ? 'Making it' : c ? 'Make it again' : 'Make it now'}</button>}<button type="button" className="btn" onClick={close}>Close</button></>}>
      <div className="brief" aria-busy={brief.making}>
        <header>{today && <p className="quiet">{long}</p>}
          {c ? c.say.map((s, i) => <p key={i} className={i ? 'brief-more' : 'brief-say'}>{glue(s)}</p>)
            : brief.making ? <Loading label="Making today’s briefing" />
            : row?.state === 'failed' ? <p className="note warn" role="status">Today’s run did not work{row.error ? `: ${row.error.replace(/\.$/, '')}` : ''}. {S.on ? 'It is tried again by itself, or make it now.' : 'You can make it now.'}</p>
            : !today ? <p className="lead">There is no briefing of that day.</p>
            : !S.on ? <p className="lead">The daily briefing is switched off. You can make one now, or switch it on in <a href={href('/settings?part=connections')}>Settings</a>.</p>
            : <p className="lead">{v.minute < S.at ? `Today’s briefing is made from ${clock(S.at)} on.` : 'Today’s briefing is not made yet.'}</p>}
          {loose && <p className="note warn" role="status">This briefing could not be saved, so it is only shown here. LifeOS tries again in a few minutes.</p>}
          {saved && !loose && today && +now - Date.parse(saved.made_at) > 3 * 3_600_000 && <p className="hint">This is how the day looked at {formatTime(saved.made_at, tz)}.</p>}
        </header>
        {c && <>
          {part('Today', [...c.allDay, ...c.agenda])}
          {part('Due in 24 hours', c.due)}
          {part('Late', c.late)}
          {part('New and changed deadlines', c.news, c.later ? `${words(c.later)} more after the next seven days.` : undefined)}
          {part('Changes in the calendar', c.changes)}
          {part('Start here', c.first)}
          {part('Prepare for', c.prepare)}
          {c.room.length > 0 && <section><h3>Room for it</h3>{c.room.map((s, i) => <p key={i}>{glue(s)}</p>)}{today && c.first.length > 0 && <button type="button" className="btn" onClick={() => navigate('/today?plan=1')}>See it in the free time</button>}</section>}
          <section><h3>The next seven days</h3><p>{c.week.say}</p>
            <ol className="brief-week">{c.week.days.map(d => <li key={d.day}><a href={href(`/calendar?view=day${d.day === D0 ? '' : `&on=${d.day}`}`)} className={d.over ? 'over' : undefined}><span>{formatDate(d.day, { weekday: 'short' })}</span><b className="num">{Number(d.day.slice(8))}</b><i className="num">{d.exams.length ? 'exam' : d.due ? `${d.due} due` : ''}{d.over && <span className="vh">, more work than fits</span>}</i></a></li>)}</ol></section>
          <section><h3>Where this comes from</h3>
            <ul className="brief-from">{c.sources.map(s => <li key={s.id}>{s.text}{s.act && <> <a href={href('/settings?part=connections')}>{s.act === 'sign in' ? 'Connect it again' : 'See the connection'}</a></>}</li>)}
              <li>Tasks, classes and events from LifeOS.{!c.sources.length && ' No outside calendar or Classroom is connected.'}</li>
              {saved && !loose && <li>Made {madeAt(saved, tz)}. <a href={href('/settings?part=connections')}>Change the time or switch it off</a></li>}</ul></section>
        </>}
      </div>
    </Dialog>
  )
}
