// The only boundary between the app and storage. Views never call Supabase directly.
import type { TableName, Tables } from '../domain/types'
import type { GoogleServer } from '../platform'

export class ConflictError extends Error {
  constructor(public current: unknown) { super('This item was changed on another device.') }
}
export class AuthError extends Error {}

export type Row<T extends TableName> = Tables[T]
export interface CompleteResult { task: Tables['tasks']; next: Tables['tasks'] | null; changed: boolean; next_skipped?: boolean }

export interface Session { userId: string; email: string | null }

export interface Damaged { table: TableName; key: string; problem: string; /** As stored, so a backup can still carry it. */ row: Record<string, unknown> }

/** Another app (Claude) asking to act for this account through Supabase's OAuth server. */
export interface ConsentRequest { client: string; redirectUri: string }

export interface Backend {
  /** supabase = website; memory = synthetic demo; claude = the artifact's own database; linked = the artifact reading and writing Supabase through the connector. */
  readonly kind: 'supabase' | 'memory' | 'claude' | 'linked'
  /** False where the host already knows who the viewer is (Claude artifact): no sign-in, sign-out or password screens. */
  readonly accounts: boolean
  // auth
  getSession(): Promise<Session | null>
  onAuthChange(cb: (event: string, s: Session | null) => void): () => void
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  sendPasswordReset(email: string, redirectTo: string): Promise<void>
  updatePassword(password: string): Promise<void>
  isOwner(): Promise<boolean>
  // data
  list<T extends TableName>(table: T): Promise<Row<T>[]>
  insert<T extends TableName>(table: T, rows: Partial<Row<T>>[]): Promise<Row<T>[]>
  /** Optimistic concurrency: when expectedUpdatedAt is given and the row changed since, throws ConflictError. */
  update<T extends TableName>(table: T, key: string, patch: Partial<Row<T>>, expectedUpdatedAt?: string): Promise<Row<T>>
  remove<T extends TableName>(table: T, keys: string[]): Promise<void>
  completeTask(id: string, next: object | null): Promise<CompleteResult>
  /** Calls back when a table changed outside this page. Backends without it are polled. */
  onChange?(cb: (table: TableName) => void): () => void
  /** Rows that could not be read and are left out of every list. */
  damaged?(): Damaged[]
  /** Why these rows could not all be stored right now, asked before anything is deleted to make room for them; null when they can. */
  refuses?(rows: Partial<Record<TableName, Record<string, unknown>[]>>): Promise<string | null>
  /** Website only: the code that lets the LifeOS artifact write through the connector. */
  appCode?: { /** False until the connector is set up. */ available(): Promise<boolean>; create(): Promise<string> }
  /** Website only: the server part that reads Google while LifeOS is closed. */
  google?: GoogleServer & { /** False until it is set up. */ ready(): Promise<boolean> }
  /** `redirect` when this app was already approved. `decide` answers with the address to return to. */
  consent?: { details(id: string): Promise<ConsentRequest | { redirect: string }>; decide(id: string, approve: boolean): Promise<string> }
}
