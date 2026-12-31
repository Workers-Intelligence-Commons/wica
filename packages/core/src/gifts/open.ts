// Reading what the link of a copy gives (ADR 0109), for whoever has it, with an account or not. It
// lets nobody in and makes no guest: a copy belongs to someone, so it is made once they signed in.

import { Hono } from 'hono'
import type { Authenticator, AuthStores, Guests, Rate } from '../auth/port.ts'
import { refuse } from '../authz/port.ts'
import { Refusal } from '../services/port.ts'
import { offer, type OfferOptions } from './offer.ts'

/** Addresses that open nothing, from one place on the network. */
const WRONG: Rate = { atOnce: 30, everyMs: 2 * 60_000 }

export type OpenCopiesOptions = OfferOptions & {
  readonly tries: AuthStores['tries']
  readonly authenticator: Authenticator
  readonly guests: Pick<Guests, 'placeOf'>
  readonly now: () => Date
}

export function copyRoutes(options: OpenCopiesOptions): Hono {
  const app = new Hono()
  app.post('/', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null
    const who = await options.authenticator.authenticate(c.req.raw)
    if (!who.ok) return refuse(c, 'StorageUnavailable')
    const token = typeof body?.token === 'string' ? body.token : ''
    const found = await offer(options, token, who.value)
    if (!(found instanceof Refusal)) return c.json(found)
    if (found.error === 'LinkEnded') {
      const place = options.guests.placeOf(c.req.raw)
      const wait = await options.tries.take(
        `links-from:${place ?? 'somewhere'}`,
        WRONG,
        options.now(),
      )
      if (!wait.ok) return refuse(c, 'StorageUnavailable')
      if (wait.value !== null) return refuse(c, 'TooManyTries')
    }
    return refuse(c, found.error, found.reason)
  })
  return app
}
