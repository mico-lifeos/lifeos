// The marks of a course under what they count for. A score is typed where it stands; an empty one is still to come.
import { useState, type FormEvent } from 'react'
import { setQuery } from '../app/router'
import { useWrite } from '../data/store'
import { formatDate, isISODate, yearIf } from '../domain/dates'
import { shares } from '../domain/grades'
import type { Assessment, ISODate } from '../domain/types'
import type { SubjectView } from '../domain/view'
import { pc } from '../domain/words'
import { useWorld } from '../app/world'
import { Cell, Dialog, Field } from '../ui/ui'
import { quoted, useTaskActions } from './actions'

/** Points as typed: '' is none yet, a word is no number. */
const points = (s: string) => (s.trim() ? Number(s.replace(',', '.')) : null)
const wrong = (score: number | null, max: number) => (score !== null && !(score >= 0 && score <= max * 2) ? `Write points from 0 to ${max}, or leave it empty.` : undefined)

export function Marks({ s }: { s: SubjectView }) {
  const { v } = useWorld(), actions = useTaskActions(), [form, setForm] = useState<Assessment | 'new' | null>(null)
  const parts = shares(s.cats, s.marks, s.raw.grading_method).parts, tidy = (list: Assessment[]) => [...list].sort((a, b) => (a.graded_on ?? '9').localeCompare(b.graded_on ?? '9') || a.created_at.localeCompare(b.created_at))
  const over = s.cats.filter((c, i) => c.marks.length > 0 && parts[i].open < .05).map(c => c.name)
  const lines = (list: Assessment[]) => <ul className="lines scores">{tidy(list).map(a => { const max = Number(a.max_score); return <li key={a.id}>
    <button type="button" className="line-main" onClick={() => setForm(a)}><b>{a.title}</b><span className="vh">, change this mark</span></button>
    <span className="num"><Cell className="input" inputMode="decimal" value={a.score == null ? '' : String(Number(a.score))} label={`Points for ${a.title}, out of ${max}`} onSave={t => { const n = points(t), no = wrong(n, max); if (!no) void actions.score(a, n); return no }} /> of {max}</span>
    <p>{a.score == null ? 'Still to come' : `${pc(Number(a.score) / max * 100)}%${a.graded_on ? `, ${formatDate(a.graded_on, { month: 'short', day: 'numeric', ...yearIf(a.graded_on, v.D0) })}` : ''}`}</p></li> })}</ul>
  return <section aria-labelledby="st-m"><div className="also-top"><h2 id="st-m">Marks</h2><button type="button" className="text" onClick={() => setForm('new')}>Add a mark</button></div>
    <p className="hint">{s.grade.current === null ? 'Nothing is graded yet.' : `Average so far ${pc(s.grade.current)}%, by category weight.`} <button type="button" className="linkish" onClick={() => setQuery({ edit: 'grading' })}>Change the weights</button></p>
    {over.length > 0 && <p className="hint">Taken as finished, because every mark there has points: {new Intl.ListFormat('en-GB').format(over)}. If more is to come, add it without points.</p>}
    {!s.grade.weightsValid && <p className="note warn">The weights add up to {pc(s.grade.weightTotal)}%, not 100%. Until that is changed, everything here is scaled to 100.</p>}
    {s.cats.map((c, i) => <div key={c.id} role="group" aria-labelledby={`mk-${c.id}`} className="kind"><h3 id={`mk-${c.id}`}>{c.name}<span className="num">{pc(parts[i].got)} of {pc(parts[i].weight)} points{parts[i].open >= .05 && c.marks.length > 0 && `, ${pc(parts[i].open)} open`}</span></h3>
      {c.marks.length ? lines(c.marks) : <p className="hint">Nothing here yet.</p>}</div>)}
    {s.loose.length > 0 && <div role="group" aria-labelledby="mk-0" className="kind"><h3 id="mk-0">Not counted</h3><p className="hint">These belong to no category, so the average leaves them out.</p>{lines(s.loose)}</div>}
    <p className="hint fine">An estimate from the weights and marks you entered, not an official grade.</p>
    {form && <MarkForm s={s} a={form === 'new' ? null : form} onClose={() => setForm(null)} />}
  </section>
}

function MarkForm({ s, a, onClose }: { s: SubjectView; a: Assessment | null; onClose: () => void }) {
  const { v } = useWorld(), write = useWrite(), actions = useTaskActions(), last = [...s.marks].sort((x, y) => y.created_at.localeCompare(x.created_at))[0]
  const [first] = useState(() => ({ title: a?.title ?? '', cat: a ? a.category_id ?? '' : last?.category_id ?? s.cats[0]?.id ?? '', score: a?.score == null ? '' : String(Number(a.score)), max: a ? String(Number(a.max_score)) : '100', on: a?.graded_on ?? '' }))
  const [f, setF] = useState(first), [error, setError] = useState(''), [busy, setBusy] = useState(false), up = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setError('') }
  async function save(e: FormEvent) {
    e.preventDefault()
    const max = points(f.max), score = points(f.score)
    if (!f.title.trim()) return setError('Give the mark a name, like Quiz 3.')
    if (max === null || !(max > 0)) return setError('Say how many points it is out of.')
    const no = wrong(score, max); if (no) return setError(no)
    if (f.on && !isISODate(f.on)) return setError('Choose a full date, or leave it empty.')
    setBusy(true)
    const row = { title: f.title.trim(), category_id: f.cat || null, score, max_score: max, graded_on: (f.on || (score === null ? null : v.D0)) as ISODate | null }
    const ok = a ? await write.update('assessments', a.id, row) : await write.insert('assessments', [{ subject_id: s.id, ...row }])
    setBusy(false)
    if (ok) onClose(); else setError('Not saved. What you typed is still here.')
  }
  return <Dialog open small onClose={onClose} title={a ? 'Change this mark' : 'Add a mark'} dirty={JSON.stringify(f) !== JSON.stringify(first)} footer={<>
    {a && <button type="button" className="btn btn-danger left" onClick={() => { onClose(); void actions.drop('assessments', [a], `Removed ${quoted(a.title)}`) }}>Remove</button>}
    <button type="button" className="btn" onClick={onClose}>Cancel</button><button type="submit" form="mark" className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></>}>
    <form id="mark" className="form-grid" onSubmit={save} noValidate>
      {error && <p className="form-error full" role="alert">{error}</p>}
      <Field label="What was graded" className="full"><input className="input" data-focus={a ? undefined : true} value={f.title} maxLength={200} placeholder="like Quiz 3" onChange={e => up({ title: e.target.value })} /></Field>
      <Field label="Points" hint="Empty while it is still to come"><input className="input" data-focus={a ? true : undefined} inputMode="decimal" value={f.score} onChange={e => up({ score: e.target.value })} /></Field>
      <Field label="Out of"><input className="input" inputMode="decimal" value={f.max} onChange={e => up({ max: e.target.value })} /></Field>
      <Field label="Counts for"><select className="select" value={f.cat} onChange={e => up({ cat: e.target.value })}>{s.cats.map(c => <option key={c.id} value={c.id}>{c.name}, {pc(Number(c.weight))}%</option>)}<option value="">Nothing yet</option></select></Field>
      <Field label="Given on"><input className="input" type="date" value={f.on} max={v.D0} onChange={e => up({ on: e.target.value })} /></Field>
    </form>
  </Dialog>
}
