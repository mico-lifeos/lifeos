import { href, navigate } from '../app/router'
import { useTables, useWrite } from '../data/store'

/** Notes kept with one subject or project, on its own page. */
export function NotesFor(link: { subject_id: string } | { project_id: string }) {
  const { data } = useTables('notes'), write = useWrite(), [key, id] = Object.entries(link)[0] as ['subject_id' | 'project_id', string]
  const list = data.notes.filter(n => n[key] === id).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at))
  async function add() {
    const fresh = crypto.randomUUID()
    if (await write.insert('notes', [{ id: fresh, title: 'New note', ...link }])) navigate(`/notes/${fresh}`)
  }
  return <section className="notes-for" aria-label="Notes"><div className="also-top"><h2>Notes</h2><button type="button" className="text" onClick={() => void add()}>New note</button></div>
    {list.length > 0 && <ul className="lines">{list.map(n => <li key={n.id}><a href={href(`/notes/${n.id}`)}><b>{n.title}</b></a></li>)}</ul>}</section>
}
