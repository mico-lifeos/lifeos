// One search over everything, plus pages and commands. Every word must match; matches at the start of the title, then of a word, rank first.
import { formatDate, relativeDay } from './dates'
import { dueDay, isOpen } from './tasks'
import type { CalendarEvent, Goal, InboxItem, ISODate, Note, Project, StudyTopic, Subject, Task } from './types'

export type HitKind = 'command' | 'page' | 'task' | 'event' | 'project' | 'subject' | 'goal' | 'topic' | 'inbox' | 'note'
export interface Hit { kind: HitKind; id: string; title: string; sub?: string; faded?: boolean; score: number }
export interface SearchData {
  tasks: Task[]; events: CalendarEvent[]; projects: Project[]; subjects: Subject[]; goals: Goal[]; study_topics: StudyTopic[]; inbox_items: InboxItem[]; notes: Note[]
}
const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

/** 0 = no match. `extra` is searched too (notes, codes) but counts less. */
export function matchScore(query: string, title: string, extra = ''): number {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (!words.length) return 0
  const t = plain(title), x = plain(extra)
  let score = t.startsWith(words.join(' ')) ? 6 : 0
  for (const w of words) {
    const at = t.indexOf(w)
    if (at === 0 || (at > 0 && /[^a-z0-9]/.test(t[at - 1]))) score += 4
    else if (at > 0) score += 2
    else if (x.includes(w)) score += 1
    else return 0
  }
  return score + Math.max(0, 1 - t.length / 200)
}

export function search(query: string, d: SearchData, fixed: { kind: 'command' | 'page'; id: string; title: string; words?: string }[], tz: string, today: ISODate, limit = 30): Hit[] {
  const out: Hit[] = []
  const add = (kind: HitKind, id: string, title: string, sub: string | undefined, extra: string, faded = false, boost = 0) => {
    const s = matchScore(query, title, extra)
    if (s) out.push({ kind, id, title, sub, faded, score: s + boost - (faded ? 12 : 0) })
  }
  for (const f of fixed) add(f.kind, f.id, f.title, f.kind === 'page' ? 'Page' : 'Command', f.words ?? '', false, 0.5)
  const code = (id: string | null) => { const s = d.subjects.find(x => x.id === id); return s ? s.code ?? s.name : '' }
  for (const t of d.tasks) {
    if (t.parent_id) continue
    const due = dueDay(t, tz)
    add('task', t.id, t.title, [t.status === 'completed' ? 'Done' : t.status === 'archived' ? 'Archived' : due ? `Due ${relativeDay(due, today)}` : 'Task', code(t.subject_id)].filter(Boolean).join(' · '), `${t.notes ?? ''} ${code(t.subject_id)}`, !isOpen(t), 0.4)
  }
  for (const e of d.events) add('event', e.id, e.title, [e.recurrence ? 'Repeats' : formatDate(e.start_date ?? e.start_at!.slice(0, 10)), code(e.subject_id)].filter(Boolean).join(' · '), `${e.location ?? ''} ${code(e.subject_id)}`)
  for (const p of d.projects) add('project', p.id, p.name, 'Project', p.objective ?? '', p.status === 'archived' || p.status === 'completed')
  for (const s of d.subjects) add('subject', s.id, s.code ? `${s.code} ${s.name}` : s.name, 'Subject', s.professor ?? '', s.archived)
  for (const g of d.goals) add('goal', g.id, g.title, 'Goal', g.why ?? '', g.status !== 'active')
  for (const t of d.study_topics) add('topic', t.subject_id, t.title, `Study topic · ${code(t.subject_id)}`, '')
  for (const i of d.inbox_items) add('inbox', i.id, i.content.split('\n')[0].slice(0, 120), 'Inbox', i.content, !!i.processed_at)
  for (const n of d.notes) add('note', n.id, n.title, ['Note', code(n.subject_id) || d.projects.find(p => p.id === n.project_id)?.name].filter(Boolean).join(' · '), n.body ?? '')
  return out.sort((a, b) => b.score - a.score).slice(0, limit)
}
