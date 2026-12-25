// Focus sessions: explicit start and stop, stored as a row, so a running session survives a reload and shows on every device.
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { href, navigate, useRoute } from '../app/router'
import { useSettings, useTables, useWrite } from '../data/store'
import { minutesLabel } from '../domain/dates'
import { sessionMinutes } from '../domain/insights'
import type { FocusSession, Task } from '../domain/types'
import { platform, session as kept } from '../platform'
import { Dialog, Field } from '../ui/ui'
import { dismiss, toast } from '../ui/toast'
import { useNow } from '../views/useNow'
import { useTaskActions } from './actions'

// ---- how long was it really? One dialog, opened from anywhere, answered with minutes (0 = discard, null = never mind).
interface Question { title: string; body: string; minutes: number; max: number; answer: (minutes: number | null) => void }
let openQuestion: ((q: Question) => void) | null = null
const askMinutes = (q: Omit<Question, 'answer'>) => new Promise<number | null>(answer => (openQuestion ? openQuestion({ ...q, answer }) : answer(q.minutes)))
function MinutesDialog() {
  const [q, setQ] = useState<Question | null>(null)
  const [value, setValue] = useState('')
  useEffect(() => { openQuestion = x => { setValue(String(x.minutes)); setQ(x) }; return () => { openQuestion = null } }, [])
  if (!q) return null
  const done = (n: number | null) => { setQ(null); q.answer(n) }
  const n = Number(value), ok = Number.isInteger(n) && n >= 1 && n <= q.max
  return (
    <Dialog open small onClose={() => done(null)} title={q.title} footer={<>
      <button type="button" className="btn left" onClick={() => done(0)}>Discard session</button>
      <button type="submit" form="minutes" className="btn btn-primary" disabled={!ok}>Save</button></>}>
      <form id="minutes" style={{ display: 'grid', gap: 16 }} onSubmit={e => { e.preventDefault(); if (ok) done(n) }}>
        <p>{q.body}</p>
        <Field label="Minutes worked" error={value && !ok ? `Enter 1 to ${q.max} minutes.` : undefined}><input className="input" data-focus type="number" inputMode="numeric" min={1} max={q.max} value={value} onChange={e => setValue(e.target.value)} /></Field>
      </form>
    </Dialog>
  )
}
/** Past three hours and three times the target, a session was most likely forgotten. */
const LONG = (target: number) => Math.max(180, target * 3)
const endAt = (s: FocusSession, minutes: number) => new Date(+new Date(s.started_at) + minutes * 60_000).toISOString()

/** Changes the length of a recorded session, or removes it. Its minutes feed the "usual pace" used in planning, so a wrong one matters. */
export function useEditSession() {
  const write = useWrite()
  return async (s: FocusSession, name: string) => {
    const was = sessionMinutes(s), n = await askMinutes({ title: 'Change this session', body: `${name}, recorded as ${minutesLabel(was)}.`, minutes: was, max: 1440 })
    if (n === null || n === was) return
    if (n ? await write.update('focus_sessions', s.id, { ended_at: endAt(s, n) }) : await write.remove('focus_sessions', [s.id])) toast({ message: n ? `Recorded ${minutesLabel(n)}` : 'Session removed' })
  }
}

let notice = 0 // the "that is your estimate" message; it has nothing more to say once the session is being stopped

export function useFocus() {
  const write = useWrite()
  const { data } = useTables('focus_sessions', 'tasks')
  const { default_estimate } = useSettings()
  const actions = useTaskActions()
  const running = data.focus_sessions.find(s => !s.ended_at), tasks = data.tasks
  return useMemo(() => {
    async function stop(s: FocusSession | undefined = running, quiet = false) {
      if (!s) return true
      dismiss(notice)
      const now = new Date()
      if (+now - +new Date(s.started_at) < 60_000) { // a mis-tap, not work
        const ok = await write.remove('focus_sessions', [s.id])
        if (ok && !quiet) toast({ message: 'Under a minute, so it was not recorded.' })
        return ok
      }
      const ran = Math.round((+now - +new Date(s.started_at)) / 60_000), target = tasks.find(t => t.id === s.task_id)?.estimate_min ?? default_estimate
      let end = now.toISOString()
      if (ran > LONG(target)) {
        const n = await askMinutes({ title: 'How long did you work?', body: `This session has been running for ${minutesLabel(ran)}.`, minutes: target, max: ran })
        if (n === null) return false
        if (n === 0) return write.remove('focus_sessions', [s.id])
        end = endAt(s, n)
      }
      const saved = await write.update('focus_sessions', s.id, { ended_at: end })
      if (saved && !quiet) toast({ message: `Recorded ${minutesLabel(sessionMinutes(saved))}`, action: { label: 'Discard', run: () => void write.remove('focus_sessions', [s.id]) } })
      return !!saved
    }
    /** True once a session for this task runs. */
    async function start(t?: Task) {
      if (running && running.task_id === (t?.id ?? null)) return true
      if (running && !await stop(running, true)) return false
      if (!await write.insert('focus_sessions', [{ task_id: t?.id ?? null, subject_id: t?.subject_id ?? null, started_at: new Date().toISOString() }])) return false
      if (t?.status === 'todo' || t?.status === 'inbox') void write.update('tasks', t.id, { status: 'in_progress' })
      return true
    }
    return {
      running, stop, start,
      /** Starts, and goes to the quiet page where only this task stands. */
      async begin(t?: Task) { if (await start(t)) navigate('/focus') },
      async finish(t: Task) { if (!await stop(running, true)) return false; await actions.complete(t); return true },
    }
  }, [running, tasks, default_estimate, write, actions])
}

const moreKey = (id: string) => `lifeos.more.${id}`
/** Where a running session stands. Its aim is the task's estimate, or the usual length, and what was added on this device. */
export function useTimer(s: FocusSession, task?: Task) {
  const now = useNow(1000), { default_estimate } = useSettings(), [, again] = useReducer((n: number) => n + 1, 0)
  const base = task?.estimate_min ?? default_estimate, target = base + (Number(kept.get(moreKey(s.id))) || 0)
  const secs = Math.max(0, Math.floor((+now - +new Date(s.started_at)) / 1000)), left = target * 60 - secs
  return { secs, target, left, more: (n: number) => { kept.set(moreKey(s.id), String(Math.max(target, Math.ceil(secs / 60)) + n - base)); again() } }
}
/** 1:04:09, 24:31, and +2:05 once the time has passed. */
export const timer = (left: number) => { const s = Math.abs(left), h = Math.floor(s / 3600), two = (n: number) => String(n).padStart(2, '0'); return `${left < 0 ? '+' : ''}${h ? `${h}:${two(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${two(s % 60)}` }

/** What runs is always in sight: one line at the edge of every other page. */
export function FocusBar() {
  const { data } = useTables('focus_sessions', 'tasks')
  const running = data.focus_sessions.find(s => !s.ended_at)
  return <>{running && <Running key={running.id} session={running} task={data.tasks.find(t => t.id === running.task_id)} />}<MinutesDialog /></>
}

function Running({ session, task }: { session: FocusSession; task?: Task }) {
  const { stop, finish } = useFocus(), { secs, target, left } = useTimer(session, task), here = useRoute().name === 'focus'
  const told = useRef(left <= 0 ? target : 0) // no notice for an aim already passed when the page opened
  useEffect(() => {
    if (left > 0 || told.current === target) return
    told.current = target
    const text = `${minutesLabel(target)} on ${task ? `“${task.title}”` : 'this session'}. ${task?.estimate_min === target ? 'That is your estimate.' : 'A good point for a break.'}`
    if (!here) notice = toast({ message: text, duration: 15000 })
    void platform().notify(text)
  }, [left, target, task, here])
  if (here) return null
  return (
    <section className="focusbar" aria-label="Focus session">
      <a href={href('/focus')}><b>{task?.title ?? 'Focus session'}</b><span className="num" role="timer" aria-label={`${Math.floor(secs / 60)} of ${target} minutes`}>{left > 0 ? `${timer(left)} left` : `${timer(left)} over`}</span></a>
      <button type="button" className="text" onClick={() => void stop()}>Stop</button>
      {task && <button type="button" className="text" onClick={() => void finish(task)}>Finished</button>}
    </section>
  )
}
