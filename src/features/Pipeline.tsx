import { STAGES, STAGE_LABEL, stageOf } from '../domain/academics'
import type { AcademicRequirement, Task } from '../domain/types'
import { useTaskActions } from './actions'

/** Work and submission as one line of steps. `brief`: where it stands and the next step, for lists; every step is in the task itself. */
export function Pipeline({ task, req, brief }: { task: Task; req?: AcademicRequirement; brief?: boolean }) {
  const actions = useTaskActions()
  const stage = stageOf(task, req)
  const idx = STAGES.indexOf(stage), next = Math.max(idx + 1, STAGES.indexOf('completed')) // starting the timer already marks work as in progress
  return (
    <div className="pipeline" role="group" aria-label={`Stage of ${task.title}: ${STAGE_LABEL[stage]}`}>
      {STAGES.map((s, i) => (!brief || i === idx || i === next) && (
        <button key={s} type="button" aria-pressed={s === stage} className={i < idx ? 'past' : ''} onClick={() => s !== stage && void actions.stage(task, req, s)}>{STAGE_LABEL[s]}</button>
      ))}
    </div>
  )
}
