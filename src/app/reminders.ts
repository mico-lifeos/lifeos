import { useEffect, useRef } from 'react'
import { useSettings } from '../data/store'
import { isQuiet } from '../domain/briefing'
import { nameOf } from '../domain/calendar'
import { addDays, formatTime, localMinutes } from '../domain/dates'
import { platform } from '../platform'
import { toast } from '../ui/toast'
import { useWorld } from './world'

/** Reminder (in the app, and as a system notification when allowed) 15 minutes before timed deadlines, events, exams and planned blocks, while LifeOS is open. */
export function useReminders() {
  const { reminders_enabled, brief } = useSettings(), { v } = useWorld(), shown = useRef(new Set<string>())
  useEffect(() => {
    if (!reminders_enabled) return
    const check = () => {
      const now = Date.now(), days = [v.D0, addDays(v.D0, 1)] as const
      // Google reminds of its own events. Only an exam that is also school work here is kept, since that one line then stands for both.
      const both = new Set(v.exams(...days).flatMap(x => (x.task && x.item ? [x.item.key] : [])))
      for (const i of v.items(...days)) {
        if (i.allDay || i.done || !i.start || (i.source === 'external' && !both.has(i.key))) continue
        const ms = new Date(i.start).getTime() - now
        const key = `${i.key}@${i.start}`
        if (ms > 0 && ms <= 15 * 60_000 && !shown.current.has(key)) {
          shown.current.add(key)
          const text = `${i.kind === 'deadline' ? 'Due' : 'Starts'} at ${formatTime(i.start, v.tz)}: ${nameOf(i)}`
          toast({ message: text, duration: 12000 })
          if (!isQuiet(brief, localMinutes(new Date(), v.tz))) void platform().notify(text)
        }
      }
    }
    check()
    const id = setInterval(check, 60_000)
    return () => clearInterval(id)
  }, [reminders_enabled, v, brief])
}
