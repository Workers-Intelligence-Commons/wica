import { Hono } from 'hono'
import type { HealthStore } from './port.ts'

/** `GET /` records a probe: 200 when the storage answered, 503 when it did not. */
export function healthRoutes(store: HealthStore, now: () => Date): Hono {
  return new Hono().get('/', async (c) => {
    const result = await store.probe(now())
    if (!result.ok) return c.json({ status: 'unavailable' }, 503)
    return c.json({
      status: 'ok',
      checkedAt: result.value.checkedAt.toISOString(),
      count: result.value.count,
    })
  })
}
