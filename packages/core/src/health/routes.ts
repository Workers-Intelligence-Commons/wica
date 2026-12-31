import { Hono } from 'hono'
import { WICA_VERSION } from '../version.ts'
import type { HealthStore } from './port.ts'

/**
 * `GET /` records a probe: 200 when the storage answered, 503 when it did not, each with the
 * version of Wica.
 */
export function healthRoutes(store: HealthStore, now: () => Date): Hono {
  return new Hono().get('/', async (c) => {
    const result = await store.probe(now())
    if (!result.ok) return c.json({ status: 'unavailable', version: WICA_VERSION }, 503)
    return c.json({
      status: 'ok',
      checkedAt: result.value.checkedAt.toISOString(),
      count: result.value.count,
      version: WICA_VERSION,
    })
  })
}
