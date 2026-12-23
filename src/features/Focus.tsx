// Focus sessions: explicit start and stop, stored as a row, so a running session survives a reload and shows on every device.
import { useEffect, useMemo, useRef } from 'react'
import { Check, Square } from 'lucide-react'
import { useSettings, useTables, useWrite } from '../data/store'
import { minutesLabel } from '../domain/dates'
import { sessionMinutes } from '../domain/insights'
import type { FocusSession, Task } from '../domain/types'
import { platform } from '../platform'
import { toast } from '../ui/toast'
import { useNow } from '../views/useNow'
import { openTask } from './editors'
import { useTaskActions } from './actions'

export function useFocus() {
  const write = useWrite()
  const { data } = useTables('focus_sessions', 'tasks')
  const actions = useTaskActions()
  const running = data.focus_sessions.find(s => !s.ended_at)
  return useMemo(() => {
    async function stop(s: FocusSession | undefined = running, quiet = false) {
      if (!s) return true
      const now = new Date()
      if (+now - +new Date(s.started_at) < 60_000) { // a mis-tap, not work
        const ok = await write.remove('focus_sessions', [s.id])
        if (ok && !quiet) toast({ message: 'Under a minute, so it was not recorded.' })
        return ok
      }
      const saved = await write.update('focus_sessions', s.id, { ended_at: now.toISOString() })
      if (saved && !quiet) toast({ message: `Recorded ${minutesLabel(sessionMinutes(saved))}`, action: { label: 'Discard', run: () => void write.remove('focus_sessions', [s.id]) } })
      return !!saved
    }
    return {
      running, stop,
      async start(t?: Task) {
        if (running && running.task_id === (t?.id ?? null)) return
        if (running && !await stop(running, true)) return
        if (await write.insert('focus_sessions', [{ task_id: t?.id ?? null, subject_id: t?.subject_id ?? null, started_at: new Date().toISOString() }])) {
          if (t?.status === 'todo' || t?.status === 'inbox') void write.update('tasks', t.id, { status: 'in_progress' })
        }
      },
      async finish(t: Task) { if (await stop(running, true)) await actions.complete(t) },
    }
  }, [running, write, actions])
}

/** Floating bar while a session runs. */
export function FocusBar() {
  const { data } = useTables('focus_sessions', 'tasks')
  const running = data.focus_sessions.find(s => !s.ended_at)
  return running ? <Running key={running.id} session={running} task={data.tasks.find(t => t.id === running.task_id)} /> : null
}

function Running({ session, task }: { session: FocusSession; task?: Task }) {
  const now = useNow(1000)
  const { stop, finish } = useFocus()
  const { default_estimate } = useSettings()
  const secs = Math.max(0, Math.floor((+now - +new Date(session.started_at)) / 1000))
  const target = task?.estimate_min ?? default_estimate
  const told = useRef(secs >= target * 60) // no notice for a target already passed when the page opened
  useEffect(() => {
    if (told.current || secs < target * 60) return
    told.current = true
    const text = `${minutesLabel(target)} on ${task ? `“${task.title}”` : 'this session'}. ${task?.estimate_min ? 'That is your estimate.' : 'A good point for a break.'}`
    toast({ message: text, duration: 15000 })
    void platform().notify(text)
  }, [secs, target, task])
  const clock = `${secs >= 3600 ? `${Math.floor(secs / 3600)}:` : ''}${String(Math.floor(secs / 60) % 60).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`
  return (
    <section className="focusbar" aria-label="Focus session">
      <span className="focus-ring" style={{ ['--p' as string]: `${Math.min(100, (secs / (target * 60)) * 100)}%` }} aria-hidden="true" />
      <div className="focus-main">
        {task ? <button type="button" className="focus-title" onClick={() => openTask(task.id)}>{task.title}</button> : <span className="focus-title">Focus session</span>}
        <span className="small muted num" role="timer" aria-label={`${Math.floor(secs / 60)} of ${target} minutes`}>{clock} <span aria-hidden="true">/ {minutesLabel(target)}</span></span>
      </div>
      <button type="button" className="btn btn-sm" onClick={() => void stop()}><Square size={13} aria-hidden="true" />Stop</button>
      {task && <button type="button" className="btn btn-sm btn-primary" onClick={() => void finish(task)}><Check size={14} aria-hidden="true" />Done</button>}
    </section>
  )
}
