// Someone who left loses their access on Cloudflare as soon as on the other servers (ADR 0081): the
// trigger that asks the SSO comes often, since each person is asked about once an hour.

import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { ACCESS_CRON } from '../../src/worker/crons.ts'

test('the Worker asks who has access every five minutes, and does the rest each hour', async () => {
  const path = fileURLToPath(
    new URL('../../../../packaging/cloudflare/wrangler.jsonc', import.meta.url),
  )
  const { triggers } = Bun.JSONC.parse(await Bun.file(path).text()) as {
    triggers: { crons: string[] }
  }
  expect(triggers.crons).toHaveLength(2)
  expect(triggers.crons).toContain(ACCESS_CRON)
  expect(ACCESS_CRON).toBe('*/5 * * * *')
})
