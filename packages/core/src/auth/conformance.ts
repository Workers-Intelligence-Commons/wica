import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresAuthStores } from './adapters/postgres/store.ts'
import { sqliteAuthStores } from './adapters/sqlite/store.ts'
import type { AuthStores, SignInMethod } from './port.ts'

type OpenStores = () => Promise<{ stores: AuthStores; close: () => Promise<void> }>

const at = (minute: number) => new Date(Date.UTC(2026, 11, 5, 10, minute))
const google = { provider: 'google', subject: 'g-1' }

/** Runs the behavior the stores of `AuthStores` promise against every adapter of the port. */
export function authStoresConformance(databases: ConformanceDatabases): void {
  const adapters: Record<string, OpenStores> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { stores: postgresAuthStores(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { stores: sqliteAuthStores(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { stores: sqliteAuthStores(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    const withStores = (run: (stores: AuthStores) => Promise<void>) => async () => {
      const { stores, close } = await open()
      try {
        await run(stores)
      } finally {
        await close()
      }
    }

    describe(`PeopleStore on ${name}`, () => {
      test(
        'creates a person with an identity and finds them by it',
        withStores(async ({ people }) => {
          const created = await people.createWithIdentity(
            { id: 'p1', name: 'Ada', at: at(0) },
            google,
          )
          expect(created).toEqual({
            ok: true,
            value: {
              id: 'p1',
              name: 'Ada',
              createdAt: at(0),
              deactivatedAt: null,
              setupEndedAt: null,
              theme: null,
            },
          })
          expect(await people.owner(google)).toEqual({ ok: true, value: 'p1' })
          expect(await people.owner({ provider: 'google', subject: 'other' })).toEqual({
            ok: true,
            value: null,
          })
        }),
      )

      test(
        'refuses an identity that is taken, and creates no one',
        withStores(async ({ people }) => {
          await people.createWithIdentity({ id: 'p1', name: 'Ada', at: at(0) }, google)
          const again = await people.createWithIdentity(
            { id: 'p2', name: 'Eve', at: at(1) },
            google,
          )
          expect(again).toEqual({ ok: false, failure: { _tag: 'IdentityTaken', personId: 'p1' } })
          expect(await people.get('p2')).toEqual({ ok: true, value: null })
          expect(await people.link('p2', google, at(1))).toEqual({
            ok: false,
            failure: { _tag: 'IdentityTaken', personId: 'p1' },
          })
        }),
      )

      test(
        'links a second identity, lists them, and never unlinks the last one',
        withStores(async ({ people }) => {
          await people.createWithIdentity({ id: 'p1', name: 'Ada', at: at(0) }, google)
          const accounts = { provider: 'accounts', subject: 'u-1' }
          expect(await people.link('p1', accounts, at(1))).toEqual({ ok: true, value: undefined })
          expect(await people.identities('p1')).toEqual({
            ok: true,
            value: [
              { ...google, linkedAt: at(0) },
              { ...accounts, linkedAt: at(1) },
            ],
          })
          expect(await people.unlink('p1', google)).toEqual({ ok: true, value: true })
          expect(await people.unlink('p1', google)).toEqual({ ok: true, value: false })
          expect(await people.unlink('p1', accounts)).toEqual({
            ok: false,
            failure: { _tag: 'LastIdentity' },
          })
          expect(await people.byProvider('accounts')).toEqual({
            ok: true,
            value: [{ ...accounts, personId: 'p1' }],
          })
        }),
      )

      test(
        'renames and deactivates a person',
        withStores(async ({ people }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          expect(await people.rename('p1', 'Ada L.')).toEqual({ ok: true, value: true })
          expect(await people.setDeactivated('p1', at(2))).toEqual({ ok: true, value: true })
          expect(await people.get('p1')).toEqual({
            ok: true,
            value: {
              id: 'p1',
              name: 'Ada L.',
              createdAt: at(0),
              deactivatedAt: at(2),
              setupEndedAt: null,
              theme: null,
            },
          })
          expect(await people.setDeactivated('nobody', null)).toEqual({ ok: true, value: false })
        }),
      )

      test(
        'keeps when a person first ended setup',
        withStores(async ({ people }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          expect(await people.endSetup('p1', at(3))).toEqual({ ok: true, value: true })
          expect(await people.endSetup('p1', at(5))).toEqual({ ok: true, value: true })
          const found = await people.get('p1')
          expect(found.ok && found.value?.setupEndedAt).toEqual(at(3))
          expect(await people.endSetup('nobody', at(3))).toEqual({ ok: true, value: false })
        }),
      )

      test(
        'keeps the theme a person chose, and none once they follow their system again',
        withStores(async ({ people }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          expect(await people.setTheme('p1', 'dark')).toEqual({ ok: true, value: true })
          expect(await people.get('p1')).toMatchObject({ value: { theme: 'dark' } })
          expect(await people.setTheme('p1', 'system')).toEqual({ ok: true, value: true })
          expect(await people.get('p1')).toMatchObject({ value: { theme: 'system' } })
          expect(await people.setTheme('nobody', 'dark')).toEqual({ ok: true, value: false })
        }),
      )

      test(
        'erases a person with what signs them in, and leaves the others',
        withStores(async ({ people, sessions, apiKeys, oauth }) => {
          for (const [id, subject] of [
            ['p1', 'g-1'],
            ['p2', 'g-2'],
          ] as const) {
            await people.createWithIdentity(
              { id, name: id, at: at(0) },
              { provider: 'google', subject },
            )
            await sessions.open({
              tokenHash: `s-${id}`,
              personId: id,
              signedInAt: at(0),
              expiresAt: at(60),
            })
            await apiKeys.create({
              id: `k-${id}`,
              personId: id,
              tokenHash: `t-${id}`,
              name: 'script',
              rights: ['wica'],
              createdAt: at(0),
              expiresAt: null,
            })
          }
          await oauth.register({
            id: 'c1',
            name: 'Editor',
            redirectUris: ['http://127.0.0.1/callback'],
            secretHash: null,
            createdAt: at(0),
          })
          await oauth.issue({
            family: 'f1',
            grant: { clientId: 'c1', personId: 'p1', rights: ['wica'] },
            accessHash: 'a1',
            accessExpiresAt: at(10),
            refreshHash: 'r1',
            refreshExpiresAt: at(50),
          })
          expect(await people.erase('p1')).toEqual({ ok: true, value: undefined })
          expect(await people.get('p1')).toEqual({ ok: true, value: null })
          expect(await people.owner({ provider: 'google', subject: 'g-1' })).toEqual({
            ok: true,
            value: null,
          })
          expect(await sessions.find('s-p1', at(1))).toEqual({ ok: true, value: null })
          expect(await apiKeys.find('t-p1', at(1))).toEqual({ ok: true, value: null })
          expect(await oauth.access('a1', at(1))).toEqual({ ok: true, value: null })
          // The same identity signs in a new person afterwards.
          expect(
            (
              await people.createWithIdentity(
                { id: 'p3', name: 'p3', at: at(2) },
                {
                  provider: 'google',
                  subject: 'g-1',
                },
              )
            ).ok,
          ).toBe(true)
          expect(await people.owner({ provider: 'google', subject: 'g-2' })).toEqual({
            ok: true,
            value: 'p2',
          })
          expect((await sessions.find('s-p2', at(1))).ok).toBe(true)
          expect(await apiKeys.find('t-p2', at(1))).not.toEqual({ ok: true, value: null })
          expect(await people.erase('nobody')).toEqual({ ok: true, value: undefined })
        }),
      )

      test(
        'finds people by the email of an identity, without case, until it is forgotten',
        withStores(async ({ people }) => {
          const accounts = { provider: 'accounts', subject: 'u-2' }
          await people.createWithIdentity({ id: 'p1', name: 'Ada', at: at(0) }, google)
          await people.createWithIdentity({ id: 'p2', name: 'Bob', at: at(1) }, accounts)
          expect(await people.byEmail('ada@example.org')).toEqual({ ok: true, value: [] })
          expect(await people.setEmail(google, 'Ada@Example.org')).toEqual({
            ok: true,
            value: undefined,
          })
          await people.setEmail(accounts, 'ada@example.org')
          expect(await people.byEmail('ADA@example.org')).toEqual({
            ok: true,
            value: ['p1', 'p2'],
          })
          await people.setEmail(accounts, null)
          expect(await people.byEmail('ada@example.org')).toEqual({ ok: true, value: ['p1'] })
          expect(
            await people.setEmail({ provider: 'nobody', subject: 'x' }, 'x@example.org'),
          ).toEqual({ ok: true, value: undefined })
          expect(await people.byEmail('x@example.org')).toEqual({ ok: true, value: [] })
        }),
      )

      test(
        'lists every person, oldest first',
        withStores(async ({ people }) => {
          expect(await people.list()).toEqual({ ok: true, value: [] })
          await people.create({ id: 'p2', name: 'Bob', at: at(1) })
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await people.create({ id: 'p3', name: 'Cy', at: at(1) })
          const listed = await people.list()
          expect(listed.ok && listed.value.map((p) => p.id)).toEqual(['p1', 'p2', 'p3'])
        }),
      )
    })

    describe(`SessionStore on ${name}`, () => {
      test(
        'finds a session until it expires or closes',
        withStores(async ({ people, sessions }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await people.create({ id: 'p2', name: 'Bob', at: at(0) })
          await sessions.open({
            tokenHash: 'h1',
            personId: 'p1',
            signedInAt: at(0),
            expiresAt: at(30),
          })
          await sessions.open({
            tokenHash: 'h2',
            personId: 'p1',
            signedInAt: at(1),
            expiresAt: at(30),
          })
          await sessions.open({
            tokenHash: 'h3',
            personId: 'p2',
            signedInAt: at(1),
            expiresAt: at(30),
          })
          expect(await sessions.find('h1', at(10))).toEqual({
            ok: true,
            value: { personId: 'p1', signedInAt: at(0) },
          })
          expect(await sessions.find('h1', at(30))).toEqual({ ok: true, value: null })
          await sessions.close('h1')
          expect(await sessions.find('h1', at(10))).toEqual({ ok: true, value: null })
          await sessions.closeAll('p1')
          expect(await sessions.find('h2', at(10))).toEqual({ ok: true, value: null })
          expect((await sessions.find('h3', at(10))).ok).toBe(true)
          expect(await sessions.find('h3', at(10))).not.toEqual({ ok: true, value: null })
        }),
      )
    })

    describe(`ApiKeyStore on ${name}`, () => {
      test(
        'finds, lists, renames and revokes a person’s keys',
        withStores(async ({ people, apiKeys }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await apiKeys.create({
            id: 'k1',
            personId: 'p1',
            tokenHash: 'th1',
            name: 'script',
            rights: ['wica'],
            createdAt: at(1),
            expiresAt: null,
          })
          expect(await apiKeys.find('th1', at(1))).toEqual({
            ok: true,
            value: { id: 'k1', personId: 'p1', rights: ['wica'] },
          })
          expect(await apiKeys.rename('p1', 'k1', 'backup')).toEqual({ ok: true, value: true })
          expect(await apiKeys.rename('p2', 'k1', 'stolen')).toEqual({ ok: true, value: false })
          expect(await apiKeys.list('p1')).toEqual({
            ok: true,
            value: [
              { id: 'k1', name: 'backup', rights: ['wica'], createdAt: at(1), expiresAt: null },
            ],
          })
          expect(await apiKeys.revoke('p1', 'k1', at(2))).toEqual({ ok: true, value: true })
          expect(await apiKeys.revoke('p1', 'k1', at(3))).toEqual({ ok: true, value: false })
          expect(await apiKeys.find('th1', at(1))).toEqual({ ok: true, value: null })
          expect(await apiKeys.list('p1')).toEqual({ ok: true, value: [] })
        }),
      )

      test(
        'finds a key with an end only before it, and still lists it',
        withStores(async ({ people, apiKeys }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await apiKeys.create({
            id: 'k1',
            personId: 'p1',
            tokenHash: 'th1',
            name: 'for a day',
            rights: ['wica'],
            createdAt: at(1),
            expiresAt: at(5),
          })
          expect(await apiKeys.find('th1', at(4))).toMatchObject({ ok: true, value: { id: 'k1' } })
          expect(await apiKeys.find('th1', at(5))).toEqual({ ok: true, value: null })
          expect(await apiKeys.list('p1')).toMatchObject({
            value: [{ id: 'k1', expiresAt: at(5) }],
          })
        }),
      )
    })

    describe(`GuestStore on ${name}`, () => {
      test(
        'verifies a guest by the hash of its secret',
        withStores(async ({ guests }) => {
          await guests.create({ id: 'g1', secretHash: 's', at: at(0) })
          expect(await guests.verify('g1', 's')).toEqual({ ok: true, value: true })
          expect(await guests.verify('g1', 'x')).toEqual({ ok: true, value: false })
          await guests.delete('g1')
          expect(await guests.verify('g1', 's')).toEqual({ ok: true, value: false })
        }),
      )

      test(
        'finds the guests idle since a date, by their last message or their creation',
        withStores(async ({ guests }) => {
          await guests.create({ id: 'g1', secretHash: 's', at: at(0) })
          await guests.create({ id: 'g2', secretHash: 's', at: at(1) })
          await guests.create({ id: 'g3', secretHash: 's', at: at(2) })
          await guests.markActive('g1', at(20))
          expect(await guests.idle(at(10), 10)).toEqual({ ok: true, value: ['g2', 'g3'] })
          expect(await guests.idle(at(10), 1)).toEqual({ ok: true, value: ['g2'] })
          expect(await guests.idle(at(1), 10)).toEqual({ ok: true, value: ['g2'] })
          expect(await guests.idle(at(30), 10)).toEqual({ ok: true, value: ['g2', 'g3', 'g1'] })
        }),
      )

      test(
        'counts under every key and counts nothing once one key reached the limit',
        withStores(async ({ guests }) => {
          const day = '2026-12-05'
          expect(await guests.count(['g:1', 'f:a'], day, 2)).toEqual({ ok: true, value: true })
          expect(await guests.count(['g:2', 'f:a'], day, 2)).toEqual({ ok: true, value: true })
          // `f:a` is full: `g:3` is not counted either.
          expect(await guests.count(['g:3', 'f:a'], day, 2)).toEqual({ ok: true, value: false })
          expect(await guests.count(['g:3'], day, 1)).toEqual({ ok: true, value: true })
          expect(await guests.count(['g:3'], day, 1)).toEqual({ ok: true, value: false })
          expect(await guests.count(['f:a'], '2026-12-06', 2)).toEqual({ ok: true, value: true })
          await guests.forgetCountsBefore('2026-12-06')
          expect(await guests.count(['f:a', 'g:3'], day, 1)).toEqual({ ok: true, value: true })
        }),
      )
    })

    describe(`OAuthStore on ${name}`, () => {
      const client = {
        id: 'c1',
        name: 'Editor',
        redirectUris: ['http://127.0.0.1/callback'],
        secretHash: null,
        createdAt: at(0),
      }
      const request = {
        id: 'r1',
        clientId: 'c1',
        redirectUri: 'http://127.0.0.1:4000/callback',
        codeChallenge: 'challenge',
        rights: ['wica'],
        state: 'xyz',
        expiresAt: at(10),
      }
      const grant = { clientId: 'c1', personId: 'p1', rights: ['wica'] }

      test(
        'registers a client and redeems an approved code once',
        withStores(async ({ people, oauth }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await oauth.register(client)
          expect(await oauth.client('c1')).toEqual({ ok: true, value: client })
          await oauth.request(request)
          expect(await oauth.pending('r1', at(1))).toEqual({ ok: true, value: request })
          expect(await oauth.pending('r1', at(10))).toEqual({ ok: true, value: null })
          expect(await oauth.approve('r1', 'p1', 'code', at(1))).toEqual({ ok: true, value: true })
          expect(await oauth.approve('r1', 'p1', 'code2', at(1))).toEqual({
            ok: true,
            value: false,
          })
          expect(await oauth.pending('r1', at(1))).toEqual({ ok: true, value: null })
          expect(await oauth.redeem('code', at(2))).toEqual({
            ok: true,
            value: { ...request, personId: 'p1' },
          })
          expect(await oauth.redeem('code', at(2))).toEqual({ ok: true, value: null })
        }),
      )

      test(
        'does not redeem an expired code, nor a denied request',
        withStores(async ({ people, oauth }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await oauth.register(client)
          await oauth.request(request)
          await oauth.approve('r1', 'p1', 'code', at(1))
          expect(await oauth.redeem('code', at(11))).toEqual({ ok: true, value: null })
          await oauth.request({ ...request, id: 'r2' })
          await oauth.deny('r2')
          expect(await oauth.approve('r2', 'p1', 'code2', at(1))).toEqual({
            ok: true,
            value: false,
          })
        }),
      )

      test(
        'rotates a refresh token, and revokes the family when one is used twice',
        withStores(async ({ people, oauth }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await oauth.register(client)
          await oauth.issue({
            family: 'f1',
            grant,
            accessHash: 'a1',
            accessExpiresAt: at(10),
            refreshHash: 'r1',
            refreshExpiresAt: at(50),
          })
          expect(await oauth.access('a1', at(5))).toEqual({ ok: true, value: grant })
          expect(await oauth.access('a1', at(10))).toEqual({ ok: true, value: null })
          expect(await oauth.access('r1', at(5))).toEqual({ ok: true, value: null })
          expect(await oauth.refresh('r1', at(5))).toEqual({
            ok: true,
            value: { kind: 'rotated', grant: { ...grant, family: 'f1' } },
          })
          expect(await oauth.access('a1', at(5))).toEqual({ ok: true, value: null })
          await oauth.issue({
            family: 'f1',
            grant,
            accessHash: 'a2',
            accessExpiresAt: at(15),
            refreshHash: 'r2',
            refreshExpiresAt: at(50),
          })
          expect(await oauth.refresh('r1', at(6))).toEqual({ ok: true, value: { kind: 'reused' } })
          expect(await oauth.access('a2', at(6))).toEqual({ ok: true, value: null })
          expect(await oauth.refresh('r2', at(6))).toEqual({ ok: true, value: { kind: 'unknown' } })
        }),
      )

      test(
        'revokes the family of a token',
        withStores(async ({ people, oauth }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await oauth.register(client)
          await oauth.issue({
            family: 'f1',
            grant,
            accessHash: 'a1',
            accessExpiresAt: at(10),
            refreshHash: 'r1',
            refreshExpiresAt: at(50),
          })
          await oauth.revoke('r1')
          expect(await oauth.access('a1', at(5))).toEqual({ ok: true, value: null })
          expect(await oauth.refresh('r1', at(5))).toEqual({ ok: true, value: { kind: 'unknown' } })
          expect(await oauth.revoke('nothing')).toEqual({ ok: true, value: undefined })
        }),
      )

      test(
        'lists the programs a person signed in, by their tokens alive, and signs one out',
        withStores(async ({ people, oauth }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await people.create({ id: 'p2', name: 'Bob', at: at(0) })
          await oauth.register(client)
          await oauth.register({ ...client, id: 'c2', name: 'Agenda' })
          const issue = (family: string, given: typeof grant, refreshEnds = 50) =>
            oauth.issue({
              family,
              grant: given,
              accessHash: `${family}-a`,
              accessExpiresAt: at(10),
              refreshHash: `${family}-r`,
              refreshExpiresAt: at(refreshEnds),
            })
          await issue('f1', grant)
          await issue('f2', { ...grant, rights: ['agent.read'] })
          await issue('f3', { ...grant, clientId: 'c2', rights: ['agent.read'] }, 20)
          await issue('f4', { ...grant, personId: 'p2' })
          expect(await oauth.signedIn('p1', at(5))).toEqual({
            ok: true,
            value: [
              { clientId: 'c2', name: 'Agenda', rights: ['agent.read'] },
              { clientId: 'c1', name: 'Editor', rights: ['agent.read', 'wica'] },
            ],
          })
          // A program whose every token has ended, or was used, is no longer signed in.
          expect(await oauth.signedIn('p1', at(30))).toEqual({
            ok: true,
            value: [{ clientId: 'c1', name: 'Editor', rights: ['agent.read', 'wica'] }],
          })
          expect(await oauth.signOut('p1', 'c1')).toEqual({ ok: true, value: true })
          expect(await oauth.access('f1-a', at(5))).toEqual({ ok: true, value: null })
          expect(await oauth.refresh('f2-r', at(5))).toEqual({
            ok: true,
            value: { kind: 'unknown' },
          })
          expect(await oauth.signOut('p1', 'c1')).toEqual({ ok: true, value: false })
          // Another person's sign-in of the same program stays.
          expect(await oauth.access('f4-a', at(5))).toEqual({
            ok: true,
            value: { ...grant, personId: 'p2' },
          })
        }),
      )
    })

    describe(`SignUpStore on ${name}`, () => {
      test(
        'creates accounts on invitation until an administrator chooses, then keeps the choice',
        withStores(async ({ signUp }) => {
          expect(await signUp.mode()).toEqual({ ok: true, value: 'invitation' })
          expect(await signUp.setMode('open', at(0))).toEqual({ ok: true, value: undefined })
          expect(await signUp.mode()).toEqual({ ok: true, value: 'open' })
          await signUp.setMode('invitation', at(1))
          expect(await signUp.mode()).toEqual({ ok: true, value: 'invitation' })
        }),
      )
      test(
        'keeps invitations by address in any case, ordered, until they are withdrawn',
        withStores(async ({ signUp }) => {
          await signUp.invite({ email: 'Zoe@Example.com', invitedBy: 'p1', invitedAt: at(0) })
          await signUp.invite({ email: 'ada@example.com', invitedBy: 'p1', invitedAt: at(1) })
          // Inviting again keeps the first invitation.
          await signUp.invite({ email: 'ZOE@example.com', invitedBy: 'p2', invitedAt: at(2) })
          expect(await signUp.invitations()).toEqual({
            ok: true,
            value: [
              { email: 'ada@example.com', invitedBy: 'p1', invitedAt: at(1) },
              { email: 'zoe@example.com', invitedBy: 'p1', invitedAt: at(0) },
            ],
          })
          expect(await signUp.invited('zoe@EXAMPLE.com')).toEqual({ ok: true, value: true })
          expect(await signUp.invited('bob@example.com')).toEqual({ ok: true, value: false })
          await signUp.withdraw('ZOE@example.com')
          await signUp.withdraw('nobody@example.com')
          expect(await signUp.invited('zoe@example.com')).toEqual({ ok: true, value: false })
          expect((await signUp.invitations()).ok).toBe(true)
        }),
      )
    })

    describe(`stores on ${name}`, () => {
      test('fail with StorageUnavailable when the database is gone', async () => {
        const { stores, close } = await open()
        await close()
        const result = await stores.people.get('p1')
        expect(result.ok ? undefined : result.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}

// ---------------------------------------------------------------------------------------------
// Sign-in methods

/** A browser that keeps the cookies Wica sets, as a person's browser does. */
export type Browser = {
  /** Sends `request` with the browser's cookies and keeps the cookies of the answer. */
  fetch(request: Request): Promise<Response>
  /** The browser's cookies, as a `Cookie` header. */
  cookie(): string
}

/** What a sign-in method's test gives the conformance suite. */
export type SignInDriver = {
  readonly method: SignInMethod
  /**
   * Proves `who` (`ada` or `bob`, two people of the method's fake provider) in `browser`, through
   * `wica`, Wica's sign-in routes; returns the last answer of the flow.
   */
  signIn(wica: WicaRoutes, browser: Browser, who: 'ada' | 'bob'): Promise<Response>
  /** Runs the flow of `ada` with a proof the method must refuse. */
  failedSignIn(wica: WicaRoutes, browser: Browser): Promise<Response>
}

/** The routes of a server using the method, and who its requests act as. */
export type WicaRoutes = {
  readonly fetch: (request: Request) => Promise<Response>
  /** The person the browser's session signs in, or `null`. */
  readonly personOf: (browser: Browser) => Promise<string | null>
  /** Asks, from the browser's session, to link the method's next sign-in to its person. */
  readonly startLink: (browser: Browser) => Promise<void>
  readonly countPeople: () => Promise<number>
}

/**
 * Runs the behavior every `SignInMethod` promises. `open` builds a fresh server with only the
 * method under test, the browser that uses it, and the method's driver.
 */
export function signInMethodConformance(
  name: string,
  open: () => Promise<{ wica: WicaRoutes; browser: () => Browser; driver: SignInDriver }>,
): void {
  describe(`SignInMethod ${name}`, () => {
    test('signs a new person in, then the same person again', async () => {
      const { wica, browser, driver } = await open()
      const first = browser()
      await driver.signIn(wica, first, 'ada')
      const ada = await wica.personOf(first)
      expect(ada).not.toBeNull()
      const second = browser()
      await driver.signIn(wica, second, 'ada')
      expect(await wica.personOf(second)).toBe(ada)
      expect(await wica.countPeople()).toBe(1)
    })

    test('signs two identities in as two people', async () => {
      const { wica, browser, driver } = await open()
      const a = browser()
      const b = browser()
      await driver.signIn(wica, a, 'ada')
      await driver.signIn(wica, b, 'bob')
      expect(await wica.personOf(b)).not.toBe(await wica.personOf(a))
      expect(await wica.countPeople()).toBe(2)
    })

    test('refuses a failed proof: no session, no person', async () => {
      const { wica, browser, driver } = await open()
      const b = browser()
      await driver.failedSignIn(wica, b)
      expect(await wica.personOf(b)).toBeNull()
      expect(await wica.countPeople()).toBe(0)
    })

    test('links its identity to the signed-in person only when they ask', async () => {
      const { wica, browser, driver } = await open()
      const b = browser()
      await driver.signIn(wica, b, 'bob')
      const bob = await wica.personOf(b)
      // Bob links Ada's identity of the provider, as one person holding two accounts would.
      await wica.startLink(b)
      await driver.signIn(wica, b, 'ada')
      expect(await wica.personOf(b)).toBe(bob)
      const other = browser()
      await driver.signIn(wica, other, 'ada')
      expect(await wica.personOf(other)).toBe(bob)
      expect(await wica.countPeople()).toBe(1)
    })

    test('refuses to link an identity that belongs to someone else', async () => {
      const { wica, browser, driver } = await open()
      const a = browser()
      await driver.signIn(wica, a, 'ada')
      const ada = await wica.personOf(a)
      const b = browser()
      await driver.signIn(wica, b, 'bob')
      const bob = await wica.personOf(b)
      await wica.startLink(b)
      await driver.signIn(wica, b, 'ada')
      expect(await wica.personOf(b)).toBe(bob)
      const again = browser()
      await driver.signIn(wica, again, 'ada')
      expect(await wica.personOf(again)).toBe(ada)
    })
  })
}
