import { useWrite } from '../data/store'
import { STAGES, STAGE_LABEL, stageOf, toStage } from '../domain/academics'
import type { AcademicRequirement, Task } from '../domain/types'

/** Work and submission as one line of steps. */
export function Pipeline({ task, req }: { task: Task; req?: AcademicRequirement }) {
  const write = useWrite()
  const stage = stageOf(task, req)
  const idx = STAGES.indexOf(stage)
  async function go(s: (typeof STAGES)[number]) {
    const ch = toStage(s, task, req, new Date().toISOString())
    if (!(await write.update('tasks', task.id, ch.task))) return
    if (req) await write.update('academic_requirements', task.id, ch.req)
    else await write.insert('academic_requirements', [{ task_id: task.id, ...ch.req }])
  }
  return (
    <div className="pipeline" role="group" aria-label={`Stage of ${task.title}: ${STAGE_LABEL[stage]}`}>
      {STAGES.map((s, i) => (
        <button key={s} type="button" aria-pressed={s === stage} className={i < idx ? 'past' : ''} onClick={() => s !== stage && go(s)}>{STAGE_LABEL[s]}</button>
      ))}
    </div>
  )
}
