// Money: what you typed in, against limits you set. No accounts, no bank data, no advice; every figure is a sum you can check below it.
import { useMemo, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, Trash2 } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { addDays, addMonths, formatDate, isISODate, parts, relativeDay, startOfMonth, today } from '../domain/dates'
import { categories, formatMoney, monthSummary, parseMoney, sameCategory } from '../domain/money'
import type { MoneyBudget, MoneyEntry } from '../domain/types'
import { Card, Empty, ErrorState, Loading, Progress } from '../ui/ui'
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
  const month = anchor.slice(0, 7), current = d0.startsWith(month)
  const m = useMemo(() => monthSummary(data.money_entries, data.money_budgets, month, d0), [data.money_entries, data.money_budgets, month, d0])
  if (error) return <ErrorState error={error} onRetry={refetch} />
  if (!ready) return <Loading label="Loading money" />

  const f = (n: number) => formatMoney(n, currency), monthName = formatDate(anchor, { month: 'long', year: 'numeric' })
  const names = categories(data.money_entries, data.money_budgets)
  const read = (s: string) => parseMoney(s, data.money_entries, data.money_budgets, currency) ?? parseMoney(`spent ${s}`, data.money_entries, data.money_budgets, currency)
  const seen = line.trim() ? read(line) : null
  const entries = data.money_entries.filter(e => e.entry_date.startsWith(month)).sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.created_at.localeCompare(a.created_at))
  const days = [...new Set(entries.map(e => e.entry_date))]
  const last = addDays(addMonths(anchor, 1), -1)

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

  return (
    <div className="money">
      <header className="say">
        <h1>{!m.limit ? <><mark>{f(m.spent)}</mark> spent in {formatDate(anchor, { month: 'long' })}.</> : m.left < 0 ? <><mark>{f(-m.left)}</mark> over your limits in {formatDate(anchor, { month: 'long' })}.</>
          : m.perDay !== null ? <><mark>{f(m.perDay)}</mark> a day until {formatDate(last)}.</> : <><mark>{f(m.left)}</mark> was left of your limits.</>}</h1>
        <p className="say-line">{m.limit ? <>Limits add up to {f(m.limit)}. {f(m.limited)} of that is spent{m.perDay !== null && m.left > 0 && <>, which leaves {f(m.left)} for {m.daysLeft} day{m.daysLeft === 1 ? '' : 's'}</>}.{m.spent > m.limited && <> Another {f(Math.round((m.spent - m.limited) * 100) / 100)} went to categories without a limit.</>}</> : 'Set a monthly limit below to see what is left per day.'}{m.income > 0 && <> Received this month: {f(m.income)}.</>}</p>
        <div className="row"><button type="button" className="icon-btn" aria-label="Previous month" onClick={() => setAnchor(a => addMonths(a, -1))}><ChevronLeft size={18} /></button><span className="fig" aria-live="polite">{monthName}</span>
          <button type="button" className="icon-btn" aria-label="Next month" disabled={current} onClick={() => setAnchor(a => addMonths(a, 1))}><ChevronRight size={18} /></button></div>
      </header>
      <div className="now-grid">
        <Card title="Entries" count={entries.length || undefined}>
          <form className="quick-add" onSubmit={add}>
            <input className="input" aria-label="Amount and what it was for" placeholder="150 lunch" inputMode="text" value={line} onChange={e => { setLine(e.target.value); setErr('') }} />
            <input className="input narrow" type="date" aria-label="Day" value={day || (current ? d0 : last)} max={d0} onChange={e => setDay(e.target.value)} />
            <button className="btn btn-primary" disabled={!line.trim()}>Add</button>
          </form>
          {err ? <p className="form-error" role="alert">{err}</p> : <p className="small muted" aria-live="polite">{seen ? `${f(seen.amount)}, ${seen.category}${seen.note ? `, ${seen.note}` : ''}` : 'The first word can name the category: “150 food lunch”. It works in the add bar too, as “spent 150 lunch”.'}</p>}
          {days.length ? days.map(d => <div key={d}><h3 className="group-title">{relativeDay(d, d0)}{entries.some(e => e.entry_date === d && e.kind === 'expense') && <span className="fig">{f(Math.round(entries.filter(e => e.entry_date === d && e.kind === 'expense').reduce((n, e) => n + e.amount * 100, 0)) / 100)}</span>}</h3>
            <ul className="rows">{entries.filter(e => e.entry_date === d).map(e => <li key={e.id} className="entry"><span>{e.note ?? e.category}{e.note && <small className="muted">{e.category}</small>}</span><span className={`fig ${e.kind === 'income' ? 'text-green' : ''}`}>{e.kind === 'income' ? '+' : ''}{f(e.amount)}</span>
              <button type="button" className="icon-btn sm" aria-label={`Delete ${f(e.amount)}, ${e.note ?? e.category}`} onClick={() => void remove(e)}><Trash2 size={15} /></button></li>)}</ul></div>)
            : <Empty title={`Nothing entered for ${monthName}`} />}
        </Card>
        <Card title="Categories">
          {m.rows.length ? <ul className="limits">{m.rows.map(r => <li key={r.category} className={r.left !== null && r.left < 0 ? 'is-over' : ''}>
            <div className="row"><b>{r.category}</b><span className="spacer" /><span className="fig">{f(r.spent)}{r.limit !== null && <span className="muted"> of {f(r.limit)}</span>}</span>
              {r.budget && <button type="button" className="icon-btn sm" aria-label={`Remove the limit for ${r.category}`} onClick={() => void removeLimit(r.budget!)}><Trash2 size={15} /></button>}</div>
            {r.limit !== null ? <><Progress value={(r.spent / r.limit) * 100} label={`${r.category}: ${f(r.spent)} of ${f(r.limit)}`} /><span className={`small ${r.left! < 0 ? 'text-red' : 'muted'}`}>{r.left! < 0 ? `${f(-r.left!)} over` : `${f(r.left!)} left`}</span></> : <span className="small muted">No limit set</span>}</li>)}</ul>
            : <p className="muted">Categories appear with your first entry or limit.</p>}
          <form className="quick-add limit-form" onSubmit={addLimit}>
            <input className="input" list="money-categories" aria-label="Category" placeholder="Category" value={cat} onChange={e => setCat(e.target.value)} /><datalist id="money-categories">{names.map(n => <option key={n} value={n} />)}</datalist>
            <input className="input narrow" inputMode="decimal" aria-label="Monthly limit" placeholder="Monthly limit" value={limit} onChange={e => setLimit(e.target.value)} />
            <button className="btn">Set limit</button>
          </form>
          <details className="how"><summary>How this is counted</summary><p>Left per day = limits minus what you spent in categories that have a limit, divided by the days left in the month including today ({current ? `${m.daysLeft}` : parts(last).day}). Spending without a limit is listed but not subtracted. Only what you type in is counted.</p></details>
        </Card>
      </div>
    </div>
  )
}
