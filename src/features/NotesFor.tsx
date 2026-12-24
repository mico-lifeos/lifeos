import { href, navigate } from '../app/router'
import { useTables, useWrite } from '../data/store'
import { Card } from '../ui/ui'

/** Notes kept with one subject or project, on its own page. */
export function NotesFor(link: { subject_id: string } | { project_id: string }) {
  const { data } = useTables('notes')
  const write = useWrite()
  const [key, id] = Object.entries(link)[0] as ['subject_id' | 'project_id', string]
  const list = data.notes.filter(n => n[key] === id).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at))
  async function add() {
    const fresh = crypto.randomUUID()
    if (await write.insert('notes', [{ id: fresh, title: 'New note', ...link }])) navigate(`/notes/${fresh}`)
  }
  return (
    <Card title="Notes" count={list.length || undefined} actions={<button type="button" className="btn btn-sm" onClick={() => void add()}>New note</button>}>
      {list.length ? <ul className="rows">{list.map(n => <li key={n.id}><a href={href(`/notes/${n.id}`)}>{n.title}</a></li>)}</ul> : <p className="small muted">None yet.</p>}
    </Card>
  )
}
