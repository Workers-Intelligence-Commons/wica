// The person's account in the public API (ADR 0008), mounted under `/api/me`: each route reaches
// the service that does what it asks (ADR 0056) and adds no rule.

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
  app.get('/files', serve('read_file_space'))
  app.put('/theme', serve('set_theme'))
  app.put('/language', serve('set_language'))
  app.put('/text-size', serve('set_text_size'))
  app.get('/buttons', serve('list_buttons'))
  app.patch('/buttons/:button', serve('change_button'))
  app.delete('/buttons/:button', serve('remove_button'))
  app.post('/setup', serve('finish_setup'))
  app.put('/username', serve('change_username'))
  app.get('/account-request', serve('read_my_account_request'))
  app.put('/account-request', serve('ask_for_account'))
  app.get('/consents', serve('list_accepted_texts'))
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
