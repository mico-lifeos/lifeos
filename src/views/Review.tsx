// Review: what lies ahead against the room for it, then how the work really goes. Each part says what it found in its first line.
import { usePart } from '../app/motion'
import { useRoute } from '../app/router'
import { Goals, Habits } from '../features/Goals'
import { Estimates, Measures } from '../features/Measures'
import { Register } from '../features/Register'
import { TwoWeeks } from '../features/TwoWeeks'
import { WeekReview } from '../features/WeekReview'

export default function Review() {
  usePart(useRoute().query.get('part'))
  return (
    <div className="page wide review">
      <TwoWeeks />
      <Estimates />
      <Measures />
      <div className="cols"><Habits /><Goals /></div>
      <Register />
      <WeekReview />
    </div>
  )
}
