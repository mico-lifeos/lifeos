// A dim room with one beam: only the running task, and how much of its time is left.
import { href, navigate } from '../app/router'
import { useWorld } from '../app/world'
import { useTables } from '../data/store'
import { useTaskActions } from '../features/actions'
import { timer, useFocus, useTimer } from '../features/Focus'
import type { FocusSession, Task } from '../domain/types'

export default function Focus() {
  const { v } = useWorld(), focus = useFocus(), { data } = useTables('tasks')
  if (focus.running) return <Running key={focus.running.id} s={focus.running} task={data.tasks.find(t => t.id === focus.running!.task_id)} />
  const next = v.moment().task ?? v.open().find(t => !t.moment)
  return <div className="page"><h1 className="mid" tabIndex={-1}>Nothing is running.</h1><p className="lead" style={{ marginTop: 18 }}>{next ? <>Next would be {next.title}, <span className="num">{next.takes}</span>.</> : 'Nothing is open.'}</p>
    <div className="do" style={{ marginTop: 28 }}>{next && <button type="button" className="slab" onClick={() => void focus.begin(next.raw)}>Start it</button>}<button type="button" className="slab soft" onClick={() => void focus.begin()}>Start without a task</button><a className="slab soft" href={href('/today')}>Back to Today</a></div></div>
}

function Running({ s, task }: { s: FocusSession; task?: Task }) {
  const { v } = useWorld(), focus = useFocus(), actions = useTaskActions(), { target, left, more } = useTimer(s, task), t = task ? v.taskView(task) : null, up = left <= 0
  const go = async (ok: Promise<boolean>) => { if (await ok) navigate('/today') }
  return (
    <div className="page" data-left={Math.max(0, left / (target * 60)).toFixed(3)}>
      <p className="lead">{up ? 'Time is up.' : t?.area.name || 'Focus'}</p>
      <h1 className="mid" tabIndex={-1}>{t?.title ?? 'Focus session'}</h1>
      <p className="clock num" role="timer" aria-label={up ? 'Time over' : 'Time left'}>{timer(left)}</p>
      <div className="do">
        {up && <button type="button" className="slab" onClick={() => more(5)}>5 minutes more</button>}
        {task && <button type="button" className={`slab${up ? ' soft' : ''}`} onClick={() => void go(focus.finish(task))}>Finished</button>}
        <button type="button" className="slab soft" onClick={() => void go(focus.stop())}>Stop here</button>
        <a className="text" href={href('/today')}>Leave it running</a>
      </div>
      {t && t.steps.length > 0 && <ul className="steps" style={{ marginTop: 28 }}>{t.steps.map(x => <li key={x.id}><label className="check"><input type="checkbox" checked={x.done} onChange={() => { const row = v.db.tasks.find(y => y.id === x.id); if (row) void actions.toggle(row) }} /><span className={x.done ? 'struck quiet' : undefined}>{x.title}</span></label></li>)}</ul>}
      {t?.notes && <p className="focus-note">{t.notes}</p>}
    </div>
  )
}
