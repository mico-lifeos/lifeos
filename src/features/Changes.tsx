// What Claude changed, from the artifact and from chats, newest first. Each entry can be taken back.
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
    <Card title={recent.length ? 'What Claude changed last.' : 'Claude has changed nothing yet.'}>
      {recent.length ? <ul className="rows">{recent.map(x => (
        <li key={x.id}><span>{x.undone_at ? <s>{x.summary}</s> : x.summary}
          <span className="hint">{ACTION_LABEL[x.action as keyof typeof ACTION_LABEL] ?? x.action}{x.source === 'connector' && ', from a chat'}, {formatDateTime(x.created_at, tz)}</span></span>
          {x.undone_at ? <span className="hint">Undone</span> : undoOps(x.undo).length > 0 && <button type="button" className="text" onClick={() => void undo(x)} aria-label={`Undo: ${x.summary}`}>Undo</button>}</li>))}</ul>
        : <p>Everything you approve is listed here and can be undone.</p>}
    </Card>
  )
}
