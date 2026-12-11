// The only boundary between the app and storage. Views never call Supabase directly.
import type { TableName, Tables } from '../domain/types'

export class ConflictError extends Error {
  constructor(public current: unknown) { super('This item was changed on another device.') }
}
export class AuthError extends Error {}

export type Row<T extends TableName> = Tables[T]
export interface CompleteResult { task: Tables['tasks']; next: Tables['tasks'] | null; changed: boolean; next_skipped?: boolean }

export interface Session { userId: string; email: string | null }

export interface Backend {
  readonly kind: 'supabase' | 'memory'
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
}
