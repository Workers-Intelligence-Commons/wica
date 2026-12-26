// The person's account in the public API (ADR 0008), mounted under `/api/me`: each route reaches
// the service that does what it asks (ADR 0056) and adds no rule.

import { GUEST_HEADER } from '@workers-intelligence-commons/wica-client/api'
import { Hono } from 'hono'
import type { Authenticator } from '../auth/port.ts'
import { authenticated, type AuthorizedEnv } from '../authz/port.ts'
import { Refusal, type ServiceEntry } from '../services/port.ts'
import type { ExportedFile } from './services.ts'

export function accountRoutes(options: {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
}): Hono<AuthorizedEnv> {
  const { serve, reach } = options.entry
  const app = new Hono<AuthorizedEnv>()
  app.use(authenticated(options.authenticator))
  app.get('/', serve('read_account'))
  app.delete('/', serve('delete_my_account'))
  app.put('/theme', serve('set_theme'))
  app.post('/setup', serve('finish_setup'))
  app.post(
    '/guest-conversations',
    serve('take_guest_conversations', 200, (_sent, c) => ({ key: c.req.header(GUEST_HEADER) })),
  )
  app.get('/consents', serve('list_accepted_texts'))
  app.get('/contributions', serve('list_contributions'))
  app.get(
    '/export',
    reach('export_my_data', (c, result) => {
      if (result instanceof Refusal) return null
      const { name, body } = result as ExportedFile
      c.header('content-disposition', `attachment; filename="${name}"`)
      c.header('content-type', 'application/zip')
      c.header('cache-control', 'private, no-store')
      return c.body(body)
    }),
  )
  return app
}
