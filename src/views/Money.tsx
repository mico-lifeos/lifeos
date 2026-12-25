// Money: what you typed in, against limits you set. No accounts, no bank data, no advice; every figure is a sum you can check below it.
import { useMemo, useState, type CSSProperties, type FormEvent } from 'react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, addMonths, formatDate, isISODate, parts, relativeDay, startOfMonth, today } from '../domain/dates'
import { categories, formatMoney, monthSummary, parseMoney, sameCategory } from '../domain/money'
import type { MoneyBudget, MoneyEntry } from '../domain/types'
import { ErrorState, Loading } from '../ui/ui'
import { toast } from '../ui/toast'
import { useNow } from './useNow'

export default function Money() {
  const { data, ready, error, refetch } = useTables('money_entries', 'money_budgets')
  const { timezone: tz, currency } = useSettings()
  const write = useWrite()
  const now = useNow()
  const d0 = today(tz, now)
  const [anchor, setAnchor] = useState(() => startOfMonth(d0))
  const [line, setLine] = useState(''), [day, setDay] = useState(''), [err, setErr] = useState('')
  const [cat, setCat] = useState(''), [limit, setLimit] = useState('')
  const [over, setOver] = useState<string | null>(null)
  const month = anchor.slice(0, 7), current = d0.startsWith(month)
  const m = useMemo(() => monthSummary(data.money_entries, data.money_budgets, month, d0), [data.money_entries, data.money_budgets, month, d0])
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <div className="page"><Loading label="Loading money" /></div>

  const f = (n: number) => formatMoney(n, currency), monthName = formatDate(anchor, { month: 'long', year: 'numeric' })
  const names = categories(data.money_entries, data.money_budgets)
  const read = (s: string) => parseMoney(s, data.money_entries, data.money_budgets, currency) ?? parseMoney(`spent ${s}`, data.money_entries, data.money_budgets, currency)
  const seen = line.trim() ? read(line) : null
  const entries = data.money_entries.filter(e => e.entry_date.startsWith(month)).sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at))
  const days = [...new Set(entries.map(e => e.entry_date))]
  const last = addDays(addMonths(anchor, 1), -1)

  const spentOn = (d: string) => Math.round(entries.filter(e => e.entry_date === d && e.kind === 'expense').reduce((n, e) => n + e.amount * 100, 0)) / 100
  // The month as windows: what a day has cost is shut, what each day left can still cost is light.
  const room = m.perDay !== null && m.perDay > 0 ? m.perDay : 0, strip = Array.from({ length: parts(last).day }, (_, i) => addDays(anchor, i)).map(d => ({ d, spent: spentOn(d), open: current && d >= d0 ? room : 0 })), top = Math.max(1, ...strip.map(x => x.spent + x.open))
  const shown = strip.find(x => x.d === (over ?? (current ? d0 : '')))

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!seen) return setErr('Start with the amount, for example “150 lunch” or “received 5000 allowance”.')
    if (day && !isISODate(day)) return setErr('Choose a valid day.')
    if (await write.insert('money_entries', [{ entry_date: day || (current ? d0 : last), ...seen }])) { setLine(l => (l === line ? '' : l)); setErr('') }
  }
  async function addLimit(e: FormEvent) {
    e.preventDefault()
    const n = Math.round(Number(limit.replaceAll(',', '')) * 100) / 100, name = sameCategory(cat.trim().slice(0, 60), names)
    if (!name || !(n > 0) || n > 9_999_999_999) return toast({ tone: 'error', message: 'A limit needs a category and an amount above 0.' })
    const old = data.money_budgets.find(b => b.category.toLowerCase() === name.toLowerCase())
    if (old ? await write.update('money_budgets', old.id, { monthly_limit: n }) : await write.insert('money_budgets', [{ category: name, monthly_limit: n }])) { setCat(''); setLimit('') }
  }
  async function remove(e: MoneyEntry) {
    const { user_id: _u, created_at: _c, updated_at: _m, ...snap } = e
    if (await write.remove('money_entries', [e.id])) toast({ message: `Deleted ${f(e.amount)}, ${e.note ?? e.category}`, action: { label: 'Undo', run: () => void write.insert('money_entries', [snap]) } })
  }

  async function removeLimit(b: MoneyBudget) {
    const { user_id: _u, created_at: _c, updated_at: _m, ...snap } = b
    if (await write.remove('money_budgets', [b.id])) toast({ message: `Removed the limit of ${f(b.monthly_limit)} for ${b.category}`, action: { label: 'Undo', run: () => void write.insert('money_budgets', [snap]) } })
  }

  const inMonth = formatDate(anchor, { month: 'long' }), pct = (n: number, of: number) => ({ '--w': `${Math.min(100, Math.max(0, (n / of) * 100))}%` }) as CSSProperties
  return (
    <div className="page wide money">
      <section>
        <h1 className="mid">{!m.limit ? <><b>{f(m.spent)}</b> spent in {inMonth}.</> : m.left < 0 ? <><b>{f(-m.left)}</b> over your limits in {inMonth}.</>
          : m.perDay !== null ? <><b>{f(m.perDay)}</b> a day until {formatDate(last, { month: 'long', day: 'numeric' })}.</> : <><b>{f(m.left)}</b> was left of your limits.</>}</h1>
        <p className="lead">{m.limit ? <>Limits add up to {f(m.limit)}. {f(m.limited)} of that is spent{m.perDay !== null && m.left > 0 && <>, which leaves {f(m.left)} for {m.daysLeft} day{m.daysLeft === 1 ? '' : 's'}</>}.{m.spent > m.limited && <> Another {f(Math.round((m.spent - m.limited) * 100) / 100)} went to categories without a limit.</>}</> : 'Set a monthly limit below to see what is left per day.'}{m.income > 0 && <> Received this month: {f(m.income)}.</>}</p>
        <div className="spent" role="img" aria-label={`Spent on each day of ${monthName}. The same figures are in the list below.`} onPointerLeave={() => setOver(null)}>{strip.map(x => <i key={x.d} className={x.d === d0 ? 'now' : undefined} onPointerEnter={() => setOver(x.d)}>
          {x.open > 0 && <u style={pct(x.open, top)} />}{x.spent > 0 && <s style={pct(x.spent, top)} />}<span>{parts(x.d).day}</span></i>)}</div>
        <div className="under-chart"><p className="readout" aria-hidden="true">{shown ? `${formatDate(shown.d, { weekday: 'long', month: 'long', day: 'numeric' })}: ${f(shown.spent)} spent${shown.open ? `, ${f(shown.open)} still open` : ''}.` : `${f(m.spent)} spent in ${monthName}.`}</p>
          <div className="pager"><button type="button" className="text" onClick={() => setAnchor(a => addMonths(a, -1))}>The month before</button><span aria-live="polite">{monthName}</span>
            <button type="button" className="text" aria-disabled={current} onClick={() => !current && setAnchor(a => addMonths(a, 1))}>The month after</button></div></div>
      </section>
      <div className="cols">
        <section aria-labelledby="entries">
          <h2 id="entries">{entries.length ? 'What you wrote down' : `Nothing entered for ${monthName}.`}</h2>
          <form className="add-line" onSubmit={add}>
            <input className="input" aria-label="Amount and what it was for" placeholder="like 150 lunch" inputMode="text" value={line} onChange={e => { setLine(e.target.value); setErr('') }} />
            <input className="input narrow" type="date" aria-label="Day" value={day || (current ? d0 : last)} max={d0} onChange={e => setDay(e.target.value)} />
            <button className="btn btn-primary" disabled={!line.trim()}>Add</button>
          </form>
          {err ? <p className="form-error" role="alert">{err}</p> : <p className="hint" aria-live="polite">{seen ? `${f(seen.amount)}, ${seen.category}${seen.note ? `, ${seen.note}` : ''}` : 'The first word can name the category: “150 food lunch”. Add or find takes it too, as “spent 150 lunch”.'}</p>}
          {days.map(d => <div key={d} className="ledger"><h3>{relativeDay(d, d0)}{spentOn(d) > 0 && <span className="num">{f(spentOn(d))}</span>}</h3>
            <ul>{entries.filter(e => e.entry_date === d).map(e => <li key={e.id}><b>{e.note ?? e.category}</b>{e.note && <span className="hint">{e.category}</span>}<button type="button" className="text" onClick={() => void remove(e)}>Delete<span className="vh"> {f(e.amount)}, {e.note ?? e.category}</span></button><span className="num">{e.kind === 'income' ? '+' : ''}{f(e.amount)}</span></li>)}</ul></div>)}
        </section>
        <section aria-labelledby="limits">
          <h2 id="limits">{!m.rows.length ? 'No categories yet.' : m.rows.some(r => r.left !== null && r.left < 0) ? `${m.rows.filter(r => r.left !== null && r.left < 0).map(r => r.category).join(' and ')} went over.` : m.limit ? 'Every limit holds.' : 'No limits yet.'}</h2>
          {m.rows.length > 0 && <ul className="limits">{m.rows.map(r => { const of = Math.max(r.limit ?? 0, r.spent) || 1, past = r.left !== null && r.left < 0; return <li key={r.category}>
            <b>{r.category}</b><span className="num">{r.limit !== null ? past ? <span className="late">{f(-r.left!)} over</span> : `${f(r.left!)} left` : f(r.spent)}</span>
            {r.limit !== null && <span className="track" role="img" aria-label={`${r.category}: ${f(r.spent)} of ${f(r.limit)}`}><i className="planned" style={pct(Math.min(r.spent, r.limit), of)} />{past ? <i className="past" style={pct(-r.left!, of)} /> : <i className="extra" style={pct(r.left!, of)} />}</span>}
            <span className="hint">{r.limit !== null ? `${f(r.spent)} of ${f(r.limit)}` : 'No limit set'}</span>{r.budget && <button type="button" className="text" onClick={() => void removeLimit(r.budget!)}>Remove<span className="vh"> the limit for {r.category}</span></button>}</li> })}</ul>}
          <form className="add-line" onSubmit={addLimit}>
            <input className="input" list="money-categories" aria-label="Category" placeholder="Category" value={cat} onChange={e => setCat(e.target.value)} /><datalist id="money-categories">{names.map(n => <option key={n} value={n} />)}</datalist>
            <input className="input narrow" inputMode="decimal" aria-label="Monthly limit" placeholder="Monthly limit" value={limit} onChange={e => setLimit(e.target.value)} />
            <button className="btn">Set limit</button>
          </form>
          <details className="how"><summary>How this is counted</summary><p>Left per day = limits minus what you spent in categories that have a limit, divided by the days left in the month including today ({current ? `${m.daysLeft}` : parts(last).day}). Spending without a limit is listed but not subtracted. Only what you type in is counted.</p></details>
        </section>
      </div>
    </div>
  )
}
