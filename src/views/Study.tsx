import Academics, { SubjectDetail } from './Academics'
export default function Study({ id }: { id?: string }) { return id ? <SubjectDetail id={id} /> : <Academics /> }
