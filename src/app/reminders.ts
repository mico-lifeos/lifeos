import { useEffect, useRef } from 'react'
import { useSettings, useTable } from '../data/store'
import { isQuiet } from '../domain/briefing'
import { addDays, formatTime, localMinutes, today } from '../domain/dates'
import { itemsInRange } from '../domain/calendar'
import { platform } from '../platform'
import { toast } from '../ui/toast'

/** Reminder (in the app, and as a system notification when allowed) 15 minutes before timed deadlines, events and planned blocks, while LifeOS is open. */
export function useReminders() {
  const { reminders_enabled, timezone: tz, brief } = useSettings()
  const tasks = useTable('tasks').data
  const events = useTable('events').data
  const shown = useRef(new Set<string>())
  useEffect(() => {
    if (!reminders_enabled || !tasks || !events) return
    const check = () => {
      const now = Date.now()
      const d0 = today(tz)
      for (const i of itemsInRange(events, tasks, d0, addDays(d0, 1), tz)) {
        if (i.allDay || i.done || !i.start) continue
        const ms = new Date(i.start).getTime() - now
        const key = `${i.key}@${i.start}`
        if (ms > 0 && ms <= 15 * 60_000 && !shown.current.has(key)) {
          shown.current.add(key)
          const text = `${i.kind === 'deadline' ? 'Due' : 'Starts'} at ${formatTime(i.start, tz)}: ${i.title}`
          toast({ message: text, duration: 12000 })
          if (!isQuiet(brief, localMinutes(new Date(), tz))) void platform().notify(text)
        }
      }
    }
    check()
    const id = setInterval(check, 60_000)
    return () => clearInterval(id)
  }, [reminders_enabled, tasks, events, tz, brief])
}
