import { handlerFor } from './http'

// `Deno` exists in Supabase Edge Functions only.
const { env, serve } = (globalThis as unknown as { Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void } }).Deno, of = (k: string) => env.get(k) ?? ''
serve(handlerFor({ url: of('SUPABASE_URL'), site: of('LIFEOS_URL'), id: of('GOOGLE_CLIENT_ID'), secret: of('GOOGLE_CLIENT_SECRET') }))
