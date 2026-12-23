// What Claude changed, from the artifact and from chats, newest first. Each entry can be taken back.
import { Undo2 } from 'lucide-react'
import { useSettings, useTables } from '../data/store'
import { ACTION_LABEL, undoOps } from '../domain/assistant'
import { formatDateTime } from '../domain/dates'
import { Card } from '../ui/ui'
import { toast } from '../ui/toast'
import { useApply } from './apply'

export function Changes({ hideEmpty }: { hideEmpty?: boolean }) {
  const { data, ready } = useTables('activity', 'tasks', 'events', 'inbox_items')
  const { timezone: tz } = useSettings()
  const { revert } = useApply()
  if (!ready || (hideEmpty && !data.activity.length)) return null
  const recent = [...data.activity].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 8)
  const undo = async (x: (typeof recent)[number]) => { const r = await revert(x); if (r !== 'kept') toast(r ? { message: 'Undone' } : { tone: 'error', message: 'Could not undo: the item was deleted since.' }) }
  return (
    <Card title="Changes Claude made" count={recent.length || undefined}>
      {recent.length ? <ul className="rows">{recent.map(x => (
        <li key={x.id}><span style={{ minWidth: 0 }}><span className={x.undone_at ? 'muted struck' : ''}>{x.summary}</span>
          <span className="small muted" style={{ display: 'block' }}>{ACTION_LABEL[x.action as keyof typeof ACTION_LABEL] ?? x.action}{x.source === 'connector' && ' · from a chat'} · {formatDateTime(x.created_at, tz)}</span></span>
          {x.undone_at ? <span className="small muted">Undone</span> : undoOps(x.undo).length > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => void undo(x)} aria-label={`Undo: ${x.summary}`}><Undo2 size={14} aria-hidden="true" />Undo</button>}</li>))}</ul>
        : <p className="small muted">Everything you approve is listed here and can be undone.</p>}
    </Card>
  )
}
