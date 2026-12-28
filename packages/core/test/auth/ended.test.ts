// Once an access ended, nothing made from it works (ADR 0081), however close the two moments are:
// each test makes something at every step of what ends it, and before and after.

import { describe, expect, test } from 'bun:test'
import { tellingEnds } from '../../src/auth/ended.ts'
import { hashToken, pkceChallenge } from '../../src/auth/tokens.ts'
import { WICA } from './harness.ts'
import { SoftDevice } from './soft-passkey.ts'
import { account, GOOD, open, type Open, OTHER } from './wica-server.ts'

type Tab = ReturnType<Open['browser']>
const BACK = 'http://127.0.0.1/back'
const VERIFIER = 'a-verifier-of-forty-three-characters-or-more-0123'

const send = (tab: Tab, method: string, path: string, body?: object) =>
  tab.fetch(
    new Request(`${WICA}${path}`, {
      method,
      ...(body
        ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
        : {}),
    }),
  )
const token = (t: Open, form: Record<string, string>) =>
  t.fetch(
    new Request(`${WICA}/oauth/token`, {
      method: 'POST',
      body: new URLSearchParams({ client_id: 'editor', ...form }),
    }),
  )
/** Whether a token lets whoever holds it act. */
const acts = async (t: Open, bearer: unknown) =>
  (
    await t.fetch(
      new Request(`${WICA}/auth/session`, {
        headers: { authorization: `Bearer ${String(bearer)}` },
      }),
    )
  ).status === 200

/** The code of a program the person signed in to agrees to. */
async function agreed(tab: Tab): Promise<string | null> {
  const asked = new URLSearchParams({
    response_type: 'code',
    client_id: 'editor',
    redirect_uri: BACK,
    code_challenge: await pkceChallenge(VERIFIER),
    code_challenge_method: 'S256',
  })
  const page = await send(tab, 'GET', `/oauth/authorize?${asked}`)
  const id = new URL(page.headers.get('location') ?? '', WICA).searchParams.get('request')
  const answer = await send(tab, 'POST', `/oauth/requests/${id}`, { approve: true })
  if (answer.status !== 200) return null
  const { redirect } = (await answer.json()) as { redirect: string }
  return new URL(redirect).searchParams.get('code')
}
const redeemed = (t: Open, code: string) =>
  token(t, {
    grant_type: 'authorization_code',
    code,
    code_verifier: VERIFIER,
    redirect_uri: BACK,
  })

/** Ada in her browser, and someone in hers, in another one, who came in with a passkey. */
async function twoIn() {
  const t = await open({ emails: false, quick: true })
  const [here, there] = [t.browser(), t.browser()]
  const [mine, stolen] = [new SoftDevice(WICA), new SoftDevice(WICA)]
  await t.stores.oauth.register({
    id: 'editor',
    name: 'Editor',
    redirectUris: [BACK],
    secretHash: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  })
  await t.post(here, 'password/create', account('ada@example.org', 'Ada'))
  await t.passkey(here, mine, 'Mine')
  await t.passkey(here, stolen, 'Stolen')
  await t.byPasskey(here, mine)
  await t.byPasskey(there, stolen)
  return { t, here, there, stolen, id: (await t.who(here)) ?? '' }
}
type Two = Awaited<ReturnType<typeof twoIn>>

/** Moments before and after, in turns of the loop and in steps of one turn. */
const MOMENTS = Array.from({ length: 27 }, (_, i) =>
  [0, 7, 20].map((step) => [i - 10, step]),
).flat()

/** Lets what else runs go on for so many turns and steps. */
const pass = async (turns = 0, steps = 0) => {
  for (let i = 0; i < turns; i++) await new Promise((next) => setImmediate(next))
  for (let i = 0; i < steps; i++) await Promise.resolve()
}

/**
 * What still works after `made` was asked for around the moment of `end`: how many of the moments
 * left something. `made` prepares what it needs, then gives what asks, which says whether what it
 * got works.
 */
async function left(
  end: (two: Two) => Promise<Response>,
  made: (two: Two) => Promise<() => Promise<() => Promise<boolean>>>,
): Promise<number> {
  let works = 0
  for (const [turns = 0, steps] of MOMENTS) {
    const two = await twoIn()
    const ask = await made(two)
    const [ended, got] = await Promise.all([
      pass(-turns).then(() => end(two)),
      pass(turns, steps).then(ask),
    ])
    // Whoever asked for the end may be out already, by a password another browser set first.
    if (ended.status === 401) continue
    expect(ended.status).toBe(204)
    if (await got()) works++
  }
  return works
}

const nothing = async () => false
const makes = {
  'a key of another browser':
    async ({ t, there }: Two) =>
    async () => {
      const made = await send(there, 'POST', '/auth/api-keys', { name: 'Kept' })
      const { token: key } = made.status === 201 ? ((await made.json()) as { token: string }) : {}
      return () => acts(t, key)
    },
  'the renewal of a program': async ({ t, there }: Two) => {
    const first = await redeemed(t, (await agreed(there)) ?? '')
    const { refresh_token } = (await first.json()) as { refresh_token: string }
    return async () => {
      const renewed = await token(t, { grant_type: 'refresh_token', refresh_token })
      const got = (await renewed.json()) as { access_token?: string; refresh_token?: string }
      return async () =>
        (await acts(t, got.access_token)) ||
        (
          await token(t, {
            grant_type: 'refresh_token',
            refresh_token: got.refresh_token ?? '',
          })
        ).status === 200
    }
  },
  'the first token of a program': async ({ t, there }: Two) => {
    const code = (await agreed(there)) ?? ''
    return async () => {
      const got = (await (await redeemed(t, code)).json()) as { access_token?: string }
      return () => acts(t, got.access_token)
    }
  },
  'the agreement to a program':
    async ({ t, there }: Two) =>
    async () => {
      const code = await agreed(there)
      return code === null ? nothing : async () => (await redeemed(t, code)).status === 200
    },
  'a passkey of another browser': async ({ t, there }: Two) => {
    const device = new SoftDevice(WICA)
    const asked = await (await t.post(there, 'passkey/new')).json()
    return async () => {
      await t.post(there, 'passkey/add', { response: device.create(asked), name: 'New' })
      return async () => (await t.byPasskey(t.browser(), device)).status === 204
    }
  },
  'a sign-in with another passkey': async ({ t, stolen }: Two) => {
    const tab = t.browser()
    return async () => {
      await t.byPasskey(tab, stolen)
      return async () => (await t.who(tab)) !== null
    }
  },
  'a new password of another browser':
    async ({ t, there }: Two) =>
    async () => {
      await t.post(there, 'password/set', { password: 'the one the thief knows' })
      return async () => (await t.who(there)) !== null
    },
} as const

describe('once everything else is disconnected', () => {
  for (const [what, made] of Object.entries(makes))
    test(`nothing is left of ${what}`, async () => {
      expect(await left(({ here }) => send(here, 'DELETE', '/auth/ways/others'), made)).toBe(0)
    })
})

const change = ({ t, here }: Two) => t.post(here, 'password/set', { password: OTHER })

const enters = async ({ t }: Two) => {
  const tab = t.browser()
  return async () => {
    await t.post(tab, 'password/enter', { email: 'ada@example.org', password: GOOD })
    return async () => (await t.who(tab)) !== null
  }
}

describe('once the password is changed', () => {
  test('nothing is left of a sign-in with the former one', async () => {
    expect(await left(change, enters)).toBe(0)
  })

  test('nobody who was in with the former one sets another over it', async () => {
    let refused = 0
    for (const [turns, steps] of MOMENTS) {
      const two = await twoIn()
      const other = () =>
        two.t.post(two.there, 'password/set', { password: 'the one the thief knows' })
      const [ended] = await Promise.all([change(two), pass(turns, steps).then(other)])
      if (ended.status === 401) refused++
      else {
        const inside = await two.t.who(two.here)
        const mine = await two.t.post(two.t.browser(), 'password/enter', {
          email: 'ada@example.org',
          password: OTHER,
        })
        expect([ended.status, inside !== null, mine.status]).toEqual([204, true, 204])
      }
    }
    expect(refused).toBeLessThan(MOMENTS.length)
  })
})

test('once a browser signed out, nothing is left of a key it makes at that moment', async () => {
  for (const [turns, steps] of MOMENTS) {
    const { t, there } = await twoIn()
    const cookie = there.cookie()
    const [, made] = await Promise.all([
      send(there, 'DELETE', '/auth/session'),
      pass(turns, steps).then(() =>
        t.fetch(
          new Request(`${WICA}/auth/api-keys`, {
            method: 'POST',
            headers: { cookie, 'content-type': 'application/json' },
            body: JSON.stringify({ name: 'Kept' }),
          }),
        ),
      ),
    ])
    // Made while the browser was in, a key is one of the person's; after, there is none.
    if (made.status !== 201) expect(made.status).toBe(401)
  }
})

test('every end of an access is told, for whoever it concerns, and nothing else is', async () => {
  const { t, there, id } = await twoIn()
  const told: string[] = []
  const stores = tellingEnds(t.stores, async (personId) => void told.push(personId))
  const now = new Date()
  const session = async () => {
    const found = await t.stores.sessions.list(id, now)
    return found.ok ? (found.value[0]?.tokenHash ?? '') : ''
  }
  const code = (await agreed(there)) ?? ''
  const { access_token } = (await (await redeemed(t, code)).json()) as { access_token: string }
  const ends: Record<string, () => Promise<unknown>> = {
    'a session': async () => stores.sessions.close(await session()),
    'a token': async () => stores.oauth.revoke(await hashToken(access_token)),
    'a program': () => stores.oauth.signOut(id, 'editor'),
    'a key': () => stores.apiKeys.revoke(id, 'any', now),
    'a cut': () => stores.people.setDeactivated(id, { at: now, by: 'sso' }),
    'every session': () => stores.sessions.closeAll(id),
    everything: () => stores.access.endAll(id, { keep: null, otherWay: true, at: now }),
    'the account': () => stores.people.erase(id),
  }
  for (const [what, end] of Object.entries(ends)) {
    told.length = 0
    await end()
    expect([what, told]).toEqual([what, [id]])
  }
  told.length = 0
  await stores.sessions.close('of nobody')
  await stores.oauth.revoke('of nobody')
  await stores.people.rename(id, 'Ada')
  expect(told).toEqual([])
})
