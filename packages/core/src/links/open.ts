// Opening a link (ADR 0087): whoever has its address comes in at once. Someone signed in gets the
// room beside what they have, and anyone else becomes a guest of it, who is a person without an
// account. Nobody is a guest otherwise.

import type { LinkOpenedView } from '@workers-intelligence-commons/wica-client/api'
import { Hono } from 'hono'
import type { Authenticator, AuthStores, Guests, Rate, StorageFailure } from '../auth/port.ts'
import type { AccessStore } from '../authz/port.ts'
import { endWhatNoLongerHolds, refuse } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { ok, type Result } from '../result.ts'
import type { LinkStore } from './port.ts'

const MINUTE = 60_000
/** Addresses that open nothing, from one place on the network. */
const WRONG: Rate = { atOnce: 30, everyMs: 2 * MINUTE }
/** Guests who arrive from one place, such as everyone in a room with one connection. */
const FROM_PLACE: Rate = { atOnce: 40, everyMs: 10 * MINUTE }
/** Guests who arrive by one link, whose owner pays for what they ask. */
const BY_LINK: Rate = { atOnce: 200, everyMs: 5 * MINUTE }

export type OpenLinksOptions = {
  readonly stores: Pick<AuthStores, 'tries'>
  readonly authenticator: Authenticator
  readonly guests: Guests
  readonly links: LinkStore
  readonly access: AccessStore
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly now: () => Date
}

const ENDED = 'This link is closed. Ask whoever sent it for a new one.'

export function linkRoutes(options: OpenLinksOptions): Hono {
  const { stores, links, access, now } = options

  /** Whether one more goes under the key; the moment to come back at is never told. */
  const takes = async (key: string, rate: Rate): Promise<Result<boolean, StorageFailure>> => {
    const wait = await stores.tries.take(key, rate, now())
    return wait.ok ? ok(wait.value === null) : wait
  }

  /** Why one more guest may not come by the link now; `null` when they may. */
  async function crowded(request: Request, link: string) {
    const place = options.guests.placeOf(request)
    const keys: (readonly [string, Rate])[] = [[`guests-by:${link}`, BY_LINK]]
    if (place !== null) keys.push([`guests-from:${place}`, FROM_PLACE])
    for (const [key, rate] of keys) {
      const may = await takes(key, rate)
      if (!may.ok) return 'StorageUnavailable'
      if (!may.value) return 'TooManyTries'
    }
    return null
  }

  const app = new Hono()
  app.post('/', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { token?: unknown } | null
    const token = typeof body?.token === 'string' ? body.token : ''
    const found = await links.byToken(token)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    const link = found.value
    if (link === null) {
      const place = options.guests.placeOf(c.req.raw)
      const may = await takes(`links-from:${place ?? 'somewhere'}`, WRONG)
      if (!may.ok) return refuse(c, 'StorageUnavailable')
      return may.value ? refuse(c, 'LinkEnded', ENDED) : refuse(c, 'TooManyTries')
    }
    const who = await options.authenticator.authenticate(c.req.raw)
    if (!who.ok) return refuse(c, 'StorageUnavailable')
    let personId = who.value?.personId ?? null
    const opened = { kind: link.kind, id: link.roomId } satisfies LinkOpenedView
    if (personId === link.madeBy) return c.json(opened)
    // Nothing is written for someone it does not open to.
    const opens = await links.opensTo(link.id, personId)
    if (!opens.ok) return refuse(c, 'StorageUnavailable')
    if (!opens.value) return refuse(c, 'LinkEnded', ENDED)
    let cookie: string | null = null
    if (personId === null) {
      const refused = await crowded(c.req.raw, link.id)
      if (refused) return refuse(c, refused)
      const guest = await options.guests.make(c.req.raw)
      if (!guest.ok) return refuse(c, 'StorageUnavailable')
      personId = guest.value.personId
      cookie = guest.value.cookie
    }
    const to = { kind: 'person', personId } as const
    const given = await access.give(link.kind, link.roomId, {
      to,
      level: link.level,
      givenBy: link.madeBy,
      givenAt: now(),
      link: link.id,
      ...(link.fromAccess ? { fromAccess: true as const } : {}),
      ...(link.paidBy === undefined ? {} : { paidBy: link.paidBy }),
    })
    // A link closed meanwhile is gone, so nothing can name it.
    if (!given.ok)
      return given.failure._tag === 'NotFound'
        ? refuse(c, 'LinkEnded', ENDED)
        : refuse(c, 'StorageUnavailable')
    // One made from an access holds only while whoever made it may still share the room.
    const settled = link.fromAccess
      ? await endWhatNoLongerHolds({ access, links, orgs: options.orgs }, link.kind, link.roomId)
      : ok(undefined)
    // Someone blocked or taken out meanwhile did not see this access, so it ends here.
    const still = await links.opensTo(link.id, personId)
    if (!settled.ok || !still.ok) return refuse(c, 'StorageUnavailable')
    if (!still.value) {
      const taken = await access.take(link.kind, link.roomId, to, link.madeBy)
      return taken.ok ? refuse(c, 'LinkEnded', ENDED) : refuse(c, 'StorageUnavailable')
    }
    if (cookie !== null) c.header('set-cookie', cookie)
    return c.json(opened)
  })
  return app
}
