// The lines of an answer or of a briefing: what, when, why, and the original where there is one.
import type { Line } from '../domain/ask'
import { glue } from '../domain/dates'
import { safeUrl } from '../domain/tasks'

export function Lines({ lines, onGo }: { lines: Line[]; onGo: (path: string) => void }) {
  return <ul className="lines">{lines.map((l, i) => { const original = safeUrl(l.url)
    return <li key={i}>{l.path ? <button type="button" className="linkish" onClick={() => onGo(l.path!)}><b>{l.title}</b></button> : <b>{l.title}</b>}<span className={`num${l.late ? ' late' : ''}`}>{glue(l.when)}</span>
      {(l.why || original) && <p>{l.why && <span>{l.why}</span>}{original && <a className="original" href={original} target="_blank" rel="noopener noreferrer">Open in {(l.from ?? 'Google').replace('Google ', '')}<span className="vh"> {l.title}</span></a>}</p>}</li> })}</ul>
}
