import { handler } from './http'

// `Deno` exists in Supabase Edge Functions only.
;(globalThis as unknown as { Deno: { serve(h: (r: Request) => Promise<Response>): void } }).Deno.serve(r => handler(r))
