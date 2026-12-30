// The connector as an HTTP handler: OAuth discovery, token check, then the MCP server with an owner-scoped client.
// Supabase Edge Functions run this file bundled (scripts/build-connector.mjs); the tests run it in Node.
import { pipeline } from '@supabase/middleware'
import { withOAuthProtectedResource, withSupabase } from '@supabase/server'
import { serve, type Db } from './server'

// Order matters: the discovery document must be reachable without a token, everything after it needs a valid user token.
export const handler = pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })], async (req: Request, ctx: object) => serve(req, (ctx as { supabase: Db }).supabase))
