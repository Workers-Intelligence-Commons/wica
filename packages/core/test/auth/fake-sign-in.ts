import { ok } from '../../src/result.ts'
import { Hono } from 'hono'
import type { AuthStores, SignIn } from '../../src/auth/port.ts'
import { OWN_PROVIDER } from '../../src/auth/port.ts'

const VIEW = { way: 'wica', emailLinks: false, passkeys: false } as const

/** A way in through which nobody comes, for a server whose people the test signs in itself. */
export const closed: SignIn = {
  way: 'wica',
  tend: async () => ok(undefined),
  view: () => VIEW,
  routes: () => new Hono(),
}

/** The same behind an SSO, which is where a directory may say who is in an organization. */
export const directory: SignIn = {
  ...closed,
  way: 'sso',
  view: () => ({ way: 'sso', name: 'sso.test' }),
}

/** A way in that believes whoever posts `{ subject }`, for tests of what comes after it. */
export const trusting = (stores: AuthStores, _db: unknown, now: () => Date): SignIn => ({
  way: 'wica',
  tend: async () => ok(undefined),
  view: () => VIEW,
  routes: (context) =>
    new Hono().post('/start', async (c) => {
      const { subject } = (await c.req.json()) as { subject: string }
      const identity = { provider: OWN_PROVIDER, subject }
      const owner = await stores.people.owner(identity)
      if (!owner.ok) return c.json({ error: owner.failure._tag }, 503)
      const personId = owner.value ?? crypto.randomUUID()
      if (owner.value === null)
        await stores.people.createWithIdentity({ id: personId, name: subject, at: now() }, identity)
      const entered = await context.enter(c.req.raw, personId)
      if (!entered.ok) return c.json({ error: entered.failure._tag }, 409)
      c.header('set-cookie', entered.value)
      return c.json({ personId })
    }),
})

export const signInAs = (subject: string) =>
  new Request('https://wica.test/auth/wica/start', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subject }),
  })
