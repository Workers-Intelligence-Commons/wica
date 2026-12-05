import type { D1Database, ExecutionContext } from '@cloudflare/workers-types'
import { createHub } from '@workers-intelligence-commons/wica-hub'
import { sqlitePorts } from '@workers-intelligence-commons/wica-hub/platform/sqlite'
import { drizzle } from 'drizzle-orm/d1'

type Env = { readonly DB: D1Database }

// The hub on Cloudflare: storage on D1.
export default {
  fetch(request: Request, env: Env, context: ExecutionContext): Response | Promise<Response> {
    const hub = createHub({
      ports: sqlitePorts(drizzle(env.DB)),
      // The sign-in methods come with the hub's configuration.
      auth: { mode: { kind: 'hub', methods: [] } },
      now: () => new Date(),
    })
    return hub.fetch(request, env, context)
  },
}
