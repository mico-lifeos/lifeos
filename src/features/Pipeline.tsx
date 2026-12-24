import { useWrite } from '../data/store'
import { STAGES, STAGE_LABEL, stageOf, toStage } from '../domain/academics'
import type { AcademicRequirement, Task } from '../domain/types'

/** Work and submission as one line of steps. `brief`: where it stands and the next step, for lists; every step is in the task itself. */
export function Pipeline({ task, req, brief }: { task: Task; req?: AcademicRequirement; brief?: boolean }) {
  const write = useWrite()
  const stage = stageOf(task, req)
  const idx = STAGES.indexOf(stage), next = Math.max(idx + 1, STAGES.indexOf('completed')) // starting the timer already marks work as in progress
  async function go(s: (typeof STAGES)[number]) {
    const ch = toStage(s, task, req, new Date().toISOString())
    if (!(await write.update('tasks', task.id, ch.task))) return
    if (req) await write.update('academic_requirements', task.id, ch.req)
    else await write.insert('academic_requirements', [{ task_id: task.id, ...ch.req }])
  }
  return (
    <div className="pipeline" role="group" aria-label={`Stage of ${task.title}: ${STAGE_LABEL[stage]}`}>
      {STAGES.map((s, i) => (!brief || i === idx || i === next) && (
        <button key={s} type="button" aria-pressed={s === stage} className={i < idx ? 'past' : ''} onClick={() => s !== stage && go(s)}>{STAGE_LABEL[s]}</button>
      ))}
    </div>
  )
}
