// Find anything or jump anywhere ("/" or Ctrl/⌘+Shift+K). Combobox pattern: focus stays in the field, arrows move the active result.
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { BookOpen, CalendarDays, Command, FolderKanban, GraduationCap, Inbox, ListTodo, Search as SearchIcon, Target } from 'lucide-react'
import { navigate } from '../app/router'
import { useSettings, useTables } from '../data/store'
import { search, type Hit, type HitKind } from '../domain/search'
import { today } from '../domain/dates'
import { Dialog, Empty } from '../ui/ui'
import { openEvent, openTask } from './editors'

const ICON: Record<HitKind, typeof Command> = { command: Command, page: Command, task: ListTodo, event: CalendarDays, project: FolderKanban, subject: GraduationCap, goal: Target, topic: BookOpen, inbox: Inbox }
export interface PaletteEntry { kind: 'command' | 'page'; id: string; title: string; words?: string; run: () => void }

export function SearchPalette({ open, onClose, entries }: { open: boolean; onClose: () => void; entries: PaletteEntry[] }) {
  const { data } = useTables('tasks', 'events', 'projects', 'subjects', 'goals', 'study_topics', 'inbox_items')
  const { timezone: tz } = useSettings()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const list = useRef<HTMLUListElement>(null)
  const id = useId()
  useEffect(() => { if (open) { setQ(''); setActive(0) } }, [open])

  const hits = useMemo<Hit[]>(() => (q.trim() ? search(q, data, entries, tz, today(tz)) : entries.map(e => ({ kind: e.kind, id: e.id, title: e.title, score: 0 }))), [q, data, entries, tz])
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }) }, [active, hits])

  function go(h: Hit | undefined) {
    if (!h) return
    onClose()
    switch (h.kind) {
      case 'command': case 'page': return entries.find(e => e.id === h.id)?.run()
      case 'task': return openTask(h.id)
      case 'event': return openEvent(h.id)
      case 'project': return navigate(`/projects/${h.id}`)
      case 'subject': case 'topic': return navigate(`/academics/subjects/${h.id}`)
      case 'goal': return navigate('/goals')
      case 'inbox': return navigate('/inbox')
    }
  }
  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setActive(a => (hits.length ? (a + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length : 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); go(hits[active]) }
  }

  return (
    <Dialog open={open} onClose={onClose} title="Search LifeOS">
      <div className="palette">
        <label className="palette-field"><SearchIcon size={17} aria-hidden="true" />
          <input className="input" data-focus value={q} onChange={e => { setQ(e.target.value); setActive(0) }} onKeyDown={onKey} placeholder="Tasks, events, subjects, pages…" aria-label="Search"
            role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={hits[active] ? `${id}-${active}` : undefined} aria-autocomplete="list" /></label>
        {hits.length ? (
          <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Results" className="palette-list">
            {hits.map((h, i) => {
              const Icon = ICON[h.kind]
              return (
                <li key={`${h.kind}${h.id}${i}`} id={`${id}-${i}`} role="option" aria-selected={i === active} className={h.faded ? 'faded' : ''}
                  onPointerMove={() => i !== active && setActive(i)} onClick={() => go(h)}>
                  <Icon size={16} aria-hidden="true" /><span className="palette-title">{h.title}</span>{h.sub && <span className="small muted">{h.sub}</span>}
                </li>
              )
            })}
          </ul>
        ) : <Empty title="Nothing found">Try fewer or different words.</Empty>}
      </div>
    </Dialog>
  )
}
