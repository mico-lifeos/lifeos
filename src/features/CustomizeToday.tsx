import { useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useSaveSettings, useSettings } from '../data/store'
import { TODAY_CARDS, column, moveCard, resolveLayout, type CardId } from '../domain/layout'
import { Dialog } from '../ui/ui'

/** Show, hide and reorder the Today cards. Buttons instead of dragging, so it works the same by touch, mouse and keyboard. */
export function CustomizeToday({ onClose }: { onClose: () => void }) {
  const { today_layout } = useSettings()
  const save = useSaveSettings()
  const [l, setL] = useState(() => resolveLayout(today_layout))
  const [busy, setBusy] = useState(false)
  async function commit(value: { order: CardId[]; hidden: Set<CardId> } | null) {
    setBusy(true)
    const ok = await save({ today_layout: value && { order: value.order, hidden: [...value.hidden] } })
    setBusy(false)
    if (ok) onClose()
  }
  const toggle = (id: CardId) => setL(s => { const hidden = new Set(s.hidden); if (!hidden.delete(id)) hidden.add(id); return { ...s, hidden } })
  return (
    <Dialog open onClose={onClose} title="Customize Today" footer={<>
      <div className="left"><button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void commit(null)}>Reset to default</button></div>
      <button type="button" className="btn" onClick={onClose}>Cancel</button>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void commit(l)}>Save</button>
    </>}>
      <p className="small muted">Cards with nothing to show (overdue, habits, reviews, exams) stay hidden on their own.</p>
      {(['main', 'side'] as const).map(c => {
        const ids = l.order.filter(id => column(id) === c)
        return (
          <section key={c} aria-label={c === 'main' ? 'Main column' : 'Side column'}>
            <h3 className="small strong">{c === 'main' ? 'Main column' : 'Side column'}</h3>
            <ul className="order-list">
              {ids.map((id, i) => (
                <li key={id}>
                  <label className="check"><input type="checkbox" checked={!l.hidden.has(id)} onChange={() => toggle(id)} />{TODAY_CARDS[id][0]}</label>
                  <span className="row" style={{ gap: 2 }}>
                    <button type="button" className="icon-btn sm" disabled={i === 0} aria-label={`Move ${TODAY_CARDS[id][0]} up`} onClick={() => setL(s => ({ ...s, order: moveCard(s.order, id, -1) }))}><ArrowUp size={15} /></button>
                    <button type="button" className="icon-btn sm" disabled={i === ids.length - 1} aria-label={`Move ${TODAY_CARDS[id][0]} down`} onClick={() => setL(s => ({ ...s, order: moveCard(s.order, id, 1) }))}><ArrowDown size={15} /></button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </Dialog>
  )
}
