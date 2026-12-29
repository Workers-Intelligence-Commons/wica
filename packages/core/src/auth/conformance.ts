import { describe, expect, test } from 'bun:test'
import { fail, ok, type Result } from '../result.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresAuthStores } from './adapters/postgres/store.ts'
import { sqliteAuthStores } from './adapters/sqlite/store.ts'
import {
  type AuthStores,
  type Basis,
  GUEST_PROVIDER,
  type Passkey,
  type SignInProof,
  type WayIn,
} from './port.ts'

type OpenStores = () => Promise<{ stores: AuthStores; close: () => Promise<void> }>

const at = (minute: number) => new Date(Date.UTC(2026, 11, 5, 10, minute))
const sso = { provider: 'https://id.example.org', subject: 's-1' }

const passkey: Passkey = {
  id: 'pk',
  personId: 'p1',
  name: 'Laptop',
  publicKey: 'cHVi',
  counter: 0,
  transports: ['internal', 'hybrid'],
  verified: false,
  createdAt: at(0),
  usedAt: null,
}
const proof: SignInProof = {
  hash: 'l',
  kind: 'enter',
  personId: null,
  email: 'ada@example.org',
  expiresAt: at(15),
}

/** A guest of the key `id`, whose secret hashes to `s`. */
async function guest(
  { people, guests }: Pick<AuthStores, 'people' | 'guests'>,
  id: string,
  since: Date,
) {
  const personId = `person-${id}`
  await people.createWithIdentity(
    { id: personId, name: 'Guest', at: since },
    { provider: GUEST_PROVIDER, subject: id },
  )
  await guests.create({ id, personId, secretHash: 's', at: since })
}

const fieldOf = (all: Result<readonly object[], { readonly _tag: string }>, field: string) =>
  all.ok ? all.value.map((it) => (it as Record<string, unknown>)[field]) : 'failed'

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
          const created = await people.createWithIdentity({ id: 'p1', name: 'Ada', at: at(0) }, sso)
          expect(created).toEqual({
            ok: true,
            value: {
              id: 'p1',
              name: 'Ada',
              email: null,
              createdAt: at(0),
              deactivatedAt: null,
              deactivatedBy: null,
              setupEndedAt: null,
              theme: null,
              language: 'system',
              systemLanguage: null,
              textSize: null,
            },
          })
          expect(await people.owner(sso)).toEqual({ ok: true, value: 'p1' })
          expect(await people.owner({ ...sso, subject: 'other' })).toEqual({
            ok: true,
            value: null,
          })
        }),
      )

      test(
        'refuses an identity that is taken, and creates no one',
        withStores(async ({ people }) => {
          await people.createWithIdentity({ id: 'p1', name: 'Ada', at: at(0) }, sso)
          const again = await people.createWithIdentity({ id: 'p2', name: 'Eve', at: at(1) }, sso)
          expect(again).toEqual({ ok: false, failure: { _tag: 'IdentityTaken', personId: 'p1' } })
          expect(await people.get('p2')).toEqual({ ok: true, value: null })
          expect(await people.link('p2', sso, at(1))).toEqual({
            ok: false,
            failure: { _tag: 'IdentityTaken', personId: 'p1' },
          })
        }),
      )

      test(
        'links one identity of each provider to a person, and lists them',
        withStores(async ({ people }) => {
          await people.createWithIdentity({ id: 'p1', name: 'Ada', at: at(0) }, sso)
          const wica = { provider: 'wica', subject: 'p1' }
          expect(await people.link('p1', wica, at(1))).toEqual({ ok: true, value: undefined })
          expect(await people.identities('p1')).toEqual({
            ok: true,
            value: [
              { ...sso, linkedAt: at(0) },
              { ...wica, linkedAt: at(1) },
            ],
          })
          // A second subject at a provider that knows the person already is someone else.
          expect(await people.link('p1', { ...sso, subject: 's-2' }, at(2))).toMatchObject({
            ok: false,
            failure: { _tag: 'IdentityTaken' },
          })
          expect(await people.owner({ ...sso, subject: 's-2' })).toEqual({ ok: true, value: null })
        }),
      )

      test(
        'says whom a provider is to be asked about, the longest ago first',
        withStores(async ({ people }) => {
          for (const [id, minute] of [
            ['p1', 5],
            ['p2', 3],
            ['p3', 20],
            ['p4', 1],
          ] as const) {
            const identity = { ...sso, subject: id }
            await people.createWithIdentity({ id, name: id, at: at(0) }, identity)
            await people.askAgain(identity, at(minute))
          }
          await people.setDeactivated('p4', { at: at(2), by: 'scim' })
          await people.createWithIdentity(
            { id: 'p5', name: 'p5', at: at(0) },
            { ...sso, subject: 'p5' },
          )
          const asked = async (minute: number, limit = 10) => {
            const found = await people.toAsk(sso.provider, at(minute), limit)
            return found.ok && found.value.map((it) => it.personId)
          }
          expect(await asked(10)).toEqual(['p2', 'p1'])
          expect(await asked(10, 1)).toEqual(['p2'])
          expect(await people.toAsk('https://other.example.org', at(10), 10)).toEqual({
            ok: true,
            value: [],
          })
          await people.askAgain({ ...sso, subject: 'p2' }, at(30))
          expect(await asked(10)).toEqual(['p1'])
        }),
      )

      test(
        'renames and deactivates a person',
        withStores(async ({ people }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          expect(await people.rename('p1', 'Ada L.')).toEqual({ ok: true, value: true })
          expect(await people.setDeactivated('p1', { at: at(2), by: 'sso' })).toEqual({
            ok: true,
            value: true,
          })
          expect(await people.get('p1')).toEqual({
            ok: true,
            value: {
              id: 'p1',
              name: 'Ada L.',
              email: null,
              createdAt: at(0),
              deactivatedAt: at(2),
              deactivatedBy: 'sso',
              setupEndedAt: null,
              theme: null,
              language: 'system',
              systemLanguage: null,
              textSize: null,
            },
          })
          await people.setDeactivated('p1', null)
          expect(await people.get('p1')).toMatchObject({
            value: { deactivatedAt: null, deactivatedBy: null },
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
        'keeps the theme and the size of the text a person chose, each without the other',
        withStores(async ({ people }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          expect(await people.show('p1', { theme: 'dark' })).toEqual({ ok: true, value: true })
          expect(await people.get('p1')).toMatchObject({ value: { theme: 'dark' } })
          expect(await people.show('p1', { theme: 'system' })).toEqual({ ok: true, value: true })
          expect(await people.show('p1', { textSize: 'larger' })).toEqual({ ok: true, value: true })
          expect(await people.get('p1')).toMatchObject({
            value: { theme: 'system', textSize: 'larger' },
          })
          expect(await people.show('nobody', { theme: 'dark' })).toEqual({ ok: true, value: false })
        }),
      )

      test(
        'keeps the language a person chose apart from the one of their device',
        withStores(async ({ people }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          expect(await people.show('p1', { systemLanguage: 'fr' })).toEqual({
            ok: true,
            value: true,
          })
          expect(await people.get('p1')).toMatchObject({
            value: { language: 'system', systemLanguage: 'fr' },
          })
          await people.show('p1', { language: 'en' })
          expect(await people.get('p1')).toMatchObject({
            value: { language: 'en', systemLanguage: 'fr' },
          })
          await people.show('p1', { language: 'system' })
          expect(await people.get('p1')).toMatchObject({ value: { language: 'system' } })
          expect(await people.show('nobody', { language: 'fr' })).toEqual({
            ok: true,
            value: false,
          })
        }),
      )

      test(
        'erases a person with what signs them in, and leaves the others',
        withStores(async (stores) => {
          const { people, sessions, apiKeys, oauth } = stores
          for (const [id, subject] of [
            ['p1', 'g-1'],
            ['p2', 'g-2'],
          ] as const) {
            await people.createWithIdentity({ id, name: id, at: at(0) }, { ...sso, subject })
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
            await stores.passwords.set({ personId: id, address: `${id}@x.org`, hash: 'h' }, at(0))
            await stores.passkeys.add({ ...passkey, id: `pk-${id}`, personId: id })
            await stores.proofs.keep({ ...proof, hash: `l-${id}`, personId: id })
            await stores.scimUsers.put({ personId: id, userName: id, externalId: null })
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
          expect(await people.owner({ ...sso, subject: 'g-1' })).toEqual({
            ok: true,
            value: null,
          })
          expect(await sessions.find('s-p1', at(1))).toEqual({ ok: true, value: null })
          expect(await apiKeys.find('t-p1', at(1))).toEqual({ ok: true, value: null })
          expect(await oauth.access('a1', at(1))).toEqual({ ok: true, value: null })
          const left = async (id: string) => [
            await stores.passwords.of(id),
            await stores.passkeys.find(`pk-${id}`),
            await stores.proofs.read(`l-${id}`, ['enter'], at(1)),
            await stores.scimUsers.get(id),
          ]
          expect(await left('p1')).toEqual(
            Array.from({ length: 4 }, () => ({ ok: true, value: null })),
          )
          for (const kept of await left('p2')) expect(kept).not.toEqual({ ok: true, value: null })
          // The same identity signs in a new person afterwards.
          expect(
            (
              await people.createWithIdentity(
                { id: 'p3', name: 'p3', at: at(2) },
                {
                  ...sso,
                  subject: 'g-1',
                },
              )
            ).ok,
          ).toBe(true)
          expect(await people.owner({ ...sso, subject: 'g-2' })).toEqual({
            ok: true,
            value: 'p2',
          })
          expect((await sessions.find('s-p2', at(1))).ok).toBe(true)
          expect(await apiKeys.find('t-p2', at(1))).not.toEqual({ ok: true, value: null })
          expect(await people.erase('nobody')).toEqual({ ok: true, value: undefined })
        }),
      )

      test(
        'gives a confirmed address to one person at most, without case',
        withStores(async ({ people }) => {
          await people.create({ id: 'p1', name: 'Ada', email: 'Ada@Example.org', at: at(0) })
          await people.create({ id: 'p2', name: 'Bob', at: at(1) })
          await people.create({ id: 'p3', name: 'Cy', at: at(1) })
          expect(await people.byEmail('ADA@example.org')).toEqual({ ok: true, value: 'p1' })
          expect(await people.byEmail('bob@example.org')).toEqual({ ok: true, value: null })
          expect(await people.setEmail('p2', 'ada@EXAMPLE.org')).toEqual({
            ok: false,
            failure: { _tag: 'EmailTaken' },
          })
          const taken = { id: 'p4', name: 'Eve', email: 'ada@example.org', at: at(2) }
          expect(await people.create(taken)).toEqual({
            ok: false,
            failure: { _tag: 'EmailTaken' },
          })
          expect(await people.createWithIdentity(taken, { ...sso, subject: 'e' })).toEqual({
            ok: false,
            failure: { _tag: 'EmailTaken' },
          })
          expect(await people.get('p4')).toEqual({ ok: true, value: null })
          expect(await people.setEmail('p1', 'ada@new.example')).toEqual(ok(true))
          expect(await people.setEmail('p2', 'Ada@Example.org')).toEqual(ok(true))
          expect(await people.byEmail('ada@example.org')).toEqual({ ok: true, value: 'p2' })
          expect(await people.get('p2')).toMatchObject({ value: { email: 'ada@example.org' } })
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
        withStores(async ({ passkeys, people, sessions }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await people.create({ id: 'p2', name: 'Bob', at: at(0) })
          await passkeys.add({ ...passkey, id: 'pk' })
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
            passkeyId: 'pk',
          })
          await sessions.open({
            tokenHash: 'h3',
            personId: 'p2',
            signedInAt: at(1),
            expiresAt: at(30),
          })
          expect(await sessions.find('h1', at(10))).toEqual({
            ok: true,
            value: { personId: 'p1', signedInAt: at(0), passkeyId: null },
          })
          const [first, second] = [
            { tokenHash: 'h1', signedInAt: at(0), passkeyId: null },
            { tokenHash: 'h2', signedInAt: at(1), passkeyId: 'pk' },
          ]
          expect(await sessions.list('p1', at(10))).toEqual(ok([first, second]))
          expect(await sessions.list('p1', at(30))).toEqual(ok([]))
          await sessions.close('h2')
          expect(await sessions.list('p1', at(10))).toEqual(ok([first]))
          await sessions.open({
            ...second,
            expiresAt: at(30),
            personId: 'p1',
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
        withStores(async ({ people, guests }) => {
          await guest({ people, guests }, 'g1', at(0))
          expect(await guests.verify('g1', 's')).toEqual({ ok: true, value: 'person-g1' })
          expect(await guests.verify('g1', 'x')).toEqual({ ok: true, value: null })
          await guests.delete('person-g1')
          expect(await guests.verify('g1', 's')).toEqual({ ok: true, value: null })
        }),
      )

      test(
        'gives a guest an account on the person they are, whose key then opens nothing',
        withStores(async ({ people, guests }) => {
          await guest({ people, guests }, 'g1', at(0))
          await guest({ people, guests }, 'g2', at(0))
          expect(await people.isGuest('person-g1')).toEqual({ ok: true, value: true })
          expect(await people.list()).toEqual({ ok: true, value: [] })
          const account = { id: 'person-g1', name: 'Ada', email: 'Ada@example.com', at: at(1) }
          const own = { provider: 'wica', subject: 'person-g1' }
          expect(await people.adopt(account, own)).toEqual({ ok: true, value: undefined })
          expect(await people.isGuest('person-g1')).toEqual({ ok: true, value: false })
          expect(await people.owner(own)).toEqual({ ok: true, value: 'person-g1' })
          expect(await people.byEmail('ada@example.com')).toEqual({ ok: true, value: 'person-g1' })
          expect(await guests.verify('g1', 's')).toEqual({ ok: true, value: null })
          // Nobody idle for long loses the account they made since.
          expect(await guests.idle(at(30), 10)).toEqual({ ok: true, value: ['person-g2'] })
          // An address or a way in of someone else leaves the guest as they were.
          const other = { ...account, id: 'person-g2', name: 'Bob' }
          expect(await people.adopt(other, { provider: 'wica', subject: 'x' })).toMatchObject({
            failure: { _tag: 'EmailTaken' },
          })
          expect(await people.adopt({ ...other, email: null }, own)).toMatchObject({
            failure: { _tag: 'IdentityTaken', personId: 'person-g1' },
          })
          expect(await people.isGuest('person-g2')).toEqual({ ok: true, value: true })
          expect(await people.get('person-g2')).toMatchObject({
            value: { name: 'Guest', email: null },
          })
          await people.release('person-g1')
          expect(await people.isGuest('person-g1')).toEqual({ ok: true, value: true })
          expect(await guests.verify('g1', 's')).toEqual({ ok: true, value: 'person-g1' })
        }),
      )

      test(
        'finds the guests idle since a date, by their last message or their creation',
        withStores(async ({ people, guests }) => {
          await guest({ people, guests }, 'g1', at(0))
          await guest({ people, guests }, 'g2', at(1))
          await guest({ people, guests }, 'g3', at(2))
          await guests.markActive('person-g1', at(20))
          expect(await guests.idle(at(10), 10)).toEqual({
            ok: true,
            value: ['person-g2', 'person-g3'],
          })
          expect(await guests.idle(at(10), 1)).toEqual({ ok: true, value: ['person-g2'] })
          expect(await guests.idle(at(1), 10)).toEqual({ ok: true, value: ['person-g2'] })
          expect(await guests.idle(at(30), 10)).toEqual({
            ok: true,
            value: ['person-g2', 'person-g3', 'person-g1'],
          })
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
          expect(await guests.giveBack('g:3', day)).toEqual({ ok: true, value: undefined })
          expect(await guests.giveBack('g:4', day)).toEqual({ ok: true, value: undefined })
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
      const tokens = (key: string) => ({
        accessHash: `a${key}`,
        accessExpiresAt: at(15),
        refreshHash: `r${key}`,
        refreshExpiresAt: at(50),
      })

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
          expect(await oauth.approved('code', at(2))).toEqual(ok({ ...request, personId: 'p1' }))
          const both = await Promise.all(
            ['1', '2'].map((key) => oauth.exchange('code', key, tokens(key), at(2))),
          )
          expect(both.map((it) => it.ok && it.value).filter(Boolean)).toEqual([grant])
          expect(await oauth.approved('code', at(2))).toEqual(ok(null))
          const given = await Promise.all(['a1', 'a2'].map((hash) => oauth.access(hash, at(3))))
          expect(given.map((it) => it.ok && it.value).filter(Boolean)).toEqual([grant])
        }),
      )

      test(
        'does not redeem an expired code, nor a denied request',
        withStores(async ({ people, oauth }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await oauth.register(client)
          await oauth.request(request)
          await oauth.approve('r1', 'p1', 'code', at(1))
          expect(await oauth.approved('code', at(11))).toEqual(ok(null))
          expect(await oauth.exchange('code', 'f', tokens('1'), at(11))).toEqual(ok(null))
          await oauth.request({ ...request, id: 'r2' })
          await oauth.deny('r2')
          expect(await oauth.approve('r2', 'p1', 'code2', at(1))).toEqual({
            ok: true,
            value: false,
          })
        }),
      )

      test(
        'gives nothing for a person who lost their access, and gives it again once they are back',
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
          await oauth.request(request)
          await oauth.approve('r1', 'p1', 'code', at(1))
          await people.setDeactivated('p1', { at: at(1), by: 'sso' })
          expect(await oauth.access('a1', at(2))).toEqual(ok(null))
          expect(await oauth.refresh('r1', 'c1', tokens('2'), at(2))).toEqual(
            ok({ kind: 'unknown' }),
          )
          expect(await oauth.exchange('code', 'f2', tokens('3'), at(2))).toEqual(ok(null))
          await people.setDeactivated('p1', null)
          expect(await oauth.access('a1', at(3))).toEqual(ok(grant))
          expect(await oauth.refresh('r1', 'c1', tokens('2'), at(3))).toMatchObject({
            value: { kind: 'rotated' },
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
          // Another program that holds it gets nothing, and takes nothing from the first.
          expect(await oauth.refresh('r1', 'c2', tokens('2'), at(5))).toEqual(
            ok({ kind: 'unknown' }),
          )
          expect(await oauth.refresh('r1', 'c1', tokens('2'), at(5))).toEqual(
            ok({ kind: 'rotated', grant }),
          )
          expect(await oauth.access('a1', at(5))).toEqual({ ok: true, value: null })
          expect(await oauth.access('a2', at(5))).toEqual(ok(grant))
          expect(await oauth.refresh('r1', 'c1', tokens('3'), at(6))).toEqual({
            ok: true,
            value: { kind: 'reused' },
          })
          expect(await oauth.access('a2', at(6))).toEqual({ ok: true, value: null })
          expect(await oauth.refresh('r2', 'c1', tokens('3'), at(6))).toEqual({
            ok: true,
            value: { kind: 'unknown' },
          })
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
          expect(await oauth.revoke('r1')).toEqual(ok('p1'))
          expect(await oauth.access('a1', at(5))).toEqual({ ok: true, value: null })
          expect(await oauth.refresh('r1', 'c1', tokens('2'), at(5))).toEqual({
            ok: true,
            value: { kind: 'unknown' },
          })
          expect(await oauth.revoke('nothing')).toEqual(ok(null))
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
          await oauth.request(request)
          await oauth.approve('r1', 'p1', 'code', at(1))
          expect(await oauth.signOut('p1', 'c1')).toEqual({ ok: true, value: true })
          expect(await oauth.approved('code', at(2))).toEqual(ok(null))
          expect(await oauth.access('f1-a', at(5))).toEqual({ ok: true, value: null })
          expect(await oauth.refresh('f2-r', 'c1', tokens('2'), at(5))).toEqual({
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

    describe(`what is made from an access on ${name}`, () => {
      const client = {
        id: 'c1',
        name: 'Editor',
        redirectUris: ['http://127.0.0.1/callback'],
        secretHash: null,
        createdAt: at(0),
      }
      const tokens = (key: string) => ({
        accessHash: `a${key}`,
        accessExpiresAt: at(20),
        refreshHash: `r${key}`,
        refreshExpiresAt: at(50),
      })
      const session = (tokenHash: string, passkeyId: string | null = null) => ({
        tokenHash,
        personId: 'p1',
        signedInAt: at(0),
        expiresAt: at(30),
        passkeyId,
      })
      const theirs = { kind: 'session', tokenHash: 'theirs' } as const
      const password = { personId: 'p1', address: 'ada@example.org', hash: 'h' }

      /** Ada in two browsers, with a password, two passkeys, a program and a code. */
      const twoIn = async (stores: AuthStores) => {
        await stores.people.create({
          id: 'p1',
          name: 'Ada',
          email: 'ada@example.org',
          at: at(0),
        })
        await stores.passwords.set(password, at(0))
        await stores.passkeys.add(passkey)
        await stores.passkeys.add({ ...passkey, id: 'pk2' })
        await stores.sessions.open(session('mine', 'pk'))
        await stores.sessions.open(session('theirs', 'pk2'))
        await stores.oauth.register(client)
        const grant = { clientId: 'c1', personId: 'p1', rights: ['wica'] }
        await stores.oauth.issue({ family: 'f', grant, ...tokens('1') })
        for (const id of ['asked', 'agreed'])
          await stores.oauth.request({
            id,
            clientId: 'c1',
            redirectUri: 'http://127.0.0.1:4000/callback',
            codeChallenge: 'challenge',
            rights: ['wica'],
            state: null,
            expiresAt: at(10),
          })
        await stores.oauth.approve('agreed', 'p1', 'code', at(1))
        await stores.proofs.keep({ ...proof, hash: 'enter' })
        await stores.proofs.keep({ ...proof, hash: 'given', personId: 'p1' })
      }

      /** Everything one makes from what someone holds, each under a name of its own. */
      const makers = (stores: AuthStores) => {
        const key = {
          id: 'k1',
          personId: 'p1',
          tokenHash: 'kh',
          name: 'script',
          rights: ['wica'],
          createdAt: at(1),
          expiresAt: null,
        }
        const enters = (from: Basis) => () =>
          stores.sessions.open(session(`by ${from.kind}`, null), from)
        return {
          key: () => stores.apiKeys.create(key, theirs),
          code: () => stores.oauth.approve('asked', 'p1', 'code2', at(1), theirs),
          exchange: () => stores.oauth.exchange('code', 'g', tokens('2'), at(2)),
          refresh: () => stores.oauth.refresh('r1', 'c1', tokens('3'), at(2)),
          passkey: () => stores.passkeys.add({ ...passkey, id: 'pk3' }, theirs),
          link: () =>
            stores.proofs.keep(
              { ...proof, hash: 'l2', personId: 'p1' },
              { of: 'p1', basis: theirs },
            ),
          byPasskey: enters({ kind: 'passkey', id: 'pk2' }),
          byLink: enters({ kind: 'link', hash: 'enter', now: at(2) }),
        }
      }

      /** What still lets someone act or come in. */
      const alive = async ({ sessions, apiKeys, oauth, passkeys, proofs }: AuthStores) => {
        const found = {
          sessions: (await sessions.list('p1', at(2))) as Result<{ tokenHash: string }[], never>,
          keys: await apiKeys.list('p1'),
          programs: await oauth.signedIn('p1', at(2)),
          passkeys: await passkeys.list('p1'),
        }
        const codes = await Promise.all(['code', 'code2'].map((it) => oauth.approved(it, at(2))))
        const links = await Promise.all(
          ['enter', 'given', 'l2'].map((it) => proofs.read(it, ['enter'], at(2))),
        )
        return {
          sessions: fieldOf(found.sessions, 'tokenHash'),
          keys: fieldOf(found.keys, 'id'),
          programs: fieldOf(found.programs, 'clientId'),
          passkeys: fieldOf(found.passkeys, 'id'),
          codes: codes.filter((it) => !it.ok || it.value !== null).length,
          links: links.filter((it) => !it.ok || it.value !== null).length,
        }
      }
      const endAll = ({ access }: AuthStores, keep: string | null = 'mine', otherWay = false) =>
        access.endAll('p1', { keep, otherWay, at: at(2) })
      const onlyMine = {
        sessions: ['mine'],
        keys: [],
        programs: [],
        passkeys: ['pk'],
        codes: 0,
        links: 0,
      }

      test(
        'is made while that access holds',
        withStores(async (stores) => {
          await twoIn(stores)
          for (const make of Object.values(makers(stores))) {
            const made = await make()
            expect(made.ok && Boolean(made.value)).toBe(true)
          }
          expect(await alive(stores)).toEqual({
            sessions: ['by link', 'by passkey', 'mine', 'theirs'],
            keys: ['k1'],
            programs: ['c1'],
            passkeys: ['pk', 'pk2', 'pk3'],
            codes: 1,
            links: 2,
          })
        }),
      )

      test(
        'is not made once that access ended, and all of it ends at once',
        withStores(async (stores) => {
          await twoIn(stores)
          expect(await endAll(stores)).toEqual(ok(undefined))
          expect(await alive(stores)).toEqual(onlyMine)
          for (const make of Object.values(makers(stores))) await make()
          expect(await alive(stores)).toEqual(onlyMine)
        }),
      )

      test(
        'is wholly before or wholly after the end, when both come at once',
        withStores(async (stores) => {
          await twoIn(stores)
          const asked = Object.values(makers(stores))
          const half = asked.length / 2
          const made = await Promise.all([
            ...asked.slice(0, half).map((make) => make()),
            endAll(stores),
            ...asked.slice(half).map((make) => make()),
          ])
          expect(made.every((it) => it.ok)).toBe(true)
          expect(await alive(stores)).toEqual(onlyMine)
        }),
      )

      test(
        'leaves the passkeys when nothing else would let the person in',
        withStores(async (stores) => {
          await twoIn(stores)
          await stores.passwords.remove('p1', { otherWay: true })
          await endAll(stores, null)
          expect(await alive(stores)).toMatchObject({ sessions: [], passkeys: ['pk', 'pk2'] })
          await endAll(stores, null, true)
          expect(await alive(stores)).toMatchObject({ passkeys: [] })
        }),
      )

      test(
        'is refused to someone who has no access, whatever it is made from',
        withStores(async (stores) => {
          await twoIn(stores)
          await stores.people.setDeactivated('p1', { at: at(1), by: 'sso' })
          const { key, code, exchange, passkey: add, byPasskey } = makers(stores)
          for (const make of [key, code, exchange, add, byPasskey])
            expect(await make()).toMatchObject({
              ok: true,
              value: make === exchange ? null : false,
            })
          expect(await stores.sessions.open(session('new'))).toEqual(ok(false))
          // Someone put out since then is not brought back by what was said before.
          expect(await stores.people.setDeactivated('p1', null, at(0))).toEqual(ok(false))
          expect(await stores.sessions.open(session('new'))).toEqual(ok(false))
          expect(await stores.people.setDeactivated('p1', null, at(1))).toEqual(ok(true))
          expect(await stores.sessions.open(session('new'))).toEqual(ok(true))
        }),
      )

      test(
        'a new password ends the sessions and links of the former one, and one set from them',
        withStores(async (stores) => {
          await twoIn(stores)
          const { passwords, sessions, people } = stores
          const mine = { kind: 'session', tokenHash: 'mine' } as const
          const set = (hash: string, from: typeof mine | typeof theirs) =>
            passwords.set({ ...password, hash }, at(2), { from, alone: true })
          const both = await Promise.all([set('of mine', mine), set('of theirs', theirs)])
          expect(both.map((it) => it.ok && it.value).toSorted()).toEqual([false, true])
          expect(await alive(stores)).toMatchObject({ sessions: [], links: 0, keys: [] })
          expect(await people.setEmail('p1', 'new@example.org', mine)).toEqual(ok(false))
          const former = { kind: 'password', hash: 'h' } as const
          expect(await sessions.open(session('late'), former)).toEqual(ok(false))
          expect(
            await passwords.set({ ...password, hash: 'newer' }, at(3), { from: former }),
          ).toEqual(ok(false))
          const kept = await passwords.of('p1')
          const hash = (kept.ok && kept.value?.hash) || ''
          expect(['of mine', 'of theirs']).toContain(hash)
          expect(await sessions.open(session('late'), { kind: 'password', hash })).toEqual(ok(true))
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
        withStores(async ({ people, signUp }) => {
          for (const id of ['p1', 'p2']) await people.create({ id, name: id, at: at(0) })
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

      const long = at(-60)
      const asks = (personId: string, email: string, minute: number) => ({
        personId,
        email,
        askedAt: at(minute),
      })
      test(
        'keeps one request for a guest, and shows one for an address, the oldest first',
        withStores(async (stores) => {
          const { signUp } = stores
          for (const id of ['g1', 'g2', 'g3']) await guest(stores, id, at(0))
          expect(await signUp.requestOf('person-g1')).toEqual(ok(null))
          await signUp.ask(asks('person-g1', 'Zoe@Example.com', 1), long)
          await signUp.ask(asks('person-g2', 'zoe@example.com', 2), long)
          await signUp.ask(asks('person-g3', 'bob@example.com', 3), long)
          const waiting = { answer: null, answeredAt: null }
          expect(await signUp.requests()).toEqual(
            ok([
              { ...asks('person-g1', 'zoe@example.com', 1), ...waiting },
              { ...asks('person-g3', 'bob@example.com', 3), ...waiting },
            ]),
          )
          // Asking again corrects the address, in the place of the first request.
          expect(await signUp.ask(asks('person-g3', 'ada@example.com', 4), long)).toEqual(ok(true))
          expect(fieldOf(await signUp.requests(), 'email')).toEqual([
            'zoe@example.com',
            'ada@example.com',
          ])
        }),
      )
      test(
        'an accepted request invites its address, for everyone who waits with it, once',
        withStores(async (stores) => {
          const { people, signUp } = stores
          await people.create({ id: 'root', name: 'Root', at: at(0) })
          for (const id of ['g1', 'g2']) {
            await guest(stores, id, at(0))
            await signUp.ask(asks(`person-${id}`, 'zoe@example.com', 1), long)
          }
          const by = { personId: 'root', at: at(5) }
          expect(await signUp.answer('nobody@example.com', 'accepted', by)).toEqual(ok(false))
          expect(await signUp.invitations()).toEqual(ok([]))
          expect(await signUp.answer('ZOE@example.com', 'accepted', by)).toEqual(ok(true))
          expect(await signUp.invitations()).toEqual(
            ok([{ email: 'zoe@example.com', invitedBy: 'root', invitedAt: at(5) }]),
          )
          expect(await signUp.requests()).toEqual(ok([]))
          for (const id of ['g1', 'g2'])
            expect(await signUp.requestOf(`person-${id}`)).toMatchObject(
              ok({ answer: 'accepted', answeredAt: at(5) }),
            )
          // Another administrator who answers after the first one changes nothing.
          expect(await signUp.answer('zoe@example.com', 'refused', by)).toEqual(ok(false))
        }),
      )
      test(
        'a refused guest asks again only once their refusal is old enough',
        withStores(async (stores) => {
          const { people, signUp } = stores
          await people.create({ id: 'root', name: 'Root', at: at(0) })
          await guest(stores, 'g1', at(0))
          await signUp.ask(asks('person-g1', 'zoe@example.com', 1), long)
          await signUp.answer('zoe@example.com', 'refused', { personId: 'root', at: at(5) })
          expect(await signUp.invited('zoe@example.com')).toEqual(ok(false))
          const again = asks('person-g1', 'other@example.com', 10)
          expect(await signUp.ask(again, at(4))).toEqual(ok(false))
          expect(await signUp.requestOf('person-g1')).toMatchObject(
            ok({ email: 'zoe@example.com', answer: 'refused' }),
          )
          expect(await signUp.ask(again, at(5))).toEqual(ok(true))
          expect(await signUp.requestOf('person-g1')).toEqual(
            ok({ ...again, answer: null, answeredAt: null }),
          )
        }),
      )
      test(
        'a request goes with an account, and with the person',
        withStores(async (stores) => {
          const { people, signUp } = stores
          for (const id of ['g1', 'g2']) {
            await guest(stores, id, at(0))
            await signUp.ask(asks(`person-${id}`, `${id}@example.com`, 1), long)
          }
          await signUp.forgetRequest('person-g1')
          await people.erase('person-g2')
          expect(await signUp.requests()).toEqual(ok([]))
        }),
      )
    })

    describe(`the stores of what lets people in on ${name}`, () => {
      test(
        'keep one password for a person, and all those of an address',
        withStores(async ({ people, passwords }) => {
          for (const id of ['p1', 'p2']) await people.create({ id, name: id, at: at(0) })
          const ada = { personId: 'p1', address: 'ada@example.org', hash: 'h1' }
          await passwords.set({ ...ada, address: 'Ada@Example.org' }, at(0))
          await passwords.set({ ...ada, personId: 'p2', hash: 'h2' }, at(1))
          expect(await passwords.ofAddress('ADA@example.org')).toEqual({
            ok: true,
            value: [ada, { ...ada, personId: 'p2', hash: 'h2' }],
          })
          await passwords.set({ ...ada, hash: 'h3' }, at(2))
          expect(await passwords.of('p1')).toEqual({ ok: true, value: { ...ada, hash: 'h3' } })
          await passwords.readdress('p1', 'New@Example.org')
          await passwords.readdress('nobody', 'x@example.org')
          expect(await passwords.of('p1')).toMatchObject({ value: { address: 'new@example.org' } })
          expect(await passwords.remove('p1', { otherWay: false })).toEqual(ok('last'))
          expect(await passwords.remove('p1', { otherWay: true })).toEqual(ok('removed'))
          expect(await passwords.remove('p1', { otherWay: true })).toEqual(ok('absent'))
          expect(await passwords.of('p1')).toEqual({ ok: true, value: null })
        }),
      )

      test(
        'keep passkeys, each once, and what they signed',
        withStores(async ({ people, passkeys }) => {
          for (const id of ['p1', 'p2']) await people.create({ id, name: id, at: at(0) })
          expect(await passkeys.add(passkey)).toEqual({ ok: true, value: true })
          expect(await passkeys.add({ ...passkey, personId: 'p2' })).toEqual({
            ok: true,
            value: false,
          })
          await passkeys.add({ ...passkey, id: 'pk2', transports: [], createdAt: at(1) })
          expect(await passkeys.find('pk')).toEqual({ ok: true, value: passkey })
          expect(await passkeys.anyUnverified()).toEqual(ok(true))
          await passkeys.used('pk', { counter: 6, verified: true, at: at(2) })
          // Once it checked who held it, it is held to it.
          await passkeys.used('pk', { counter: 7, verified: false, at: at(3) })
          expect(await passkeys.list('p1')).toEqual({
            ok: true,
            value: [
              { ...passkey, counter: 7, verified: true, usedAt: at(3) },
              { ...passkey, id: 'pk2', transports: [], createdAt: at(1) },
            ],
          })
          const alone = { otherWay: false }
          expect(await passkeys.remove('p2', 'pk', alone)).toEqual(ok('absent'))
          expect(await passkeys.remove('p1', 'pk', alone)).toEqual(ok('removed'))
          expect(await passkeys.remove('p1', 'pk2', alone)).toEqual(ok('last'))
          expect(await passkeys.remove('p1', 'pk2', { otherWay: true })).toEqual(ok('removed'))
          expect(await passkeys.anyUnverified()).toEqual(ok(false))
          expect(await passkeys.find('pk')).toEqual({ ok: true, value: null })
        }),
      )

      test(
        'keep one way in, even when two are removed at once',
        withStores(async ({ people, passwords, passkeys }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          const password = { personId: 'p1', address: 'ada@example.org', hash: 'h' }
          for (let i = 0; i < 8; i++) {
            await passwords.set(password, at(0))
            await passkeys.add(passkey)
            const alone = { otherWay: false }
            const removals = [
              () => passwords.remove('p1', alone),
              () => passkeys.remove('p1', 'pk', alone),
            ]
            if (i % 2 === 1) removals.reverse()
            const both = await Promise.all(removals.map((remove) => remove()))
            expect(both.map((it) => it.ok && it.value).toSorted()).toEqual(['last', 'removed'])
          }
        }),
      )

      test(
        'give a proof once, for what it is, until it ends',
        withStores(async ({ people, proofs }) => {
          await people.create({ id: 'p1', name: 'Ada', at: at(0) })
          await proofs.keep(proof)
          expect(await proofs.read('l', ['enter'], at(1))).toEqual({ ok: true, value: proof })
          expect(await proofs.take('l', ['confirm'], at(1))).toEqual({ ok: true, value: null })
          expect(await proofs.take('l', ['enter'], at(15))).toEqual({ ok: true, value: null })
          const taken = await Promise.all([
            proofs.take('l', ['enter'], at(1)),
            proofs.take('l', ['enter'], at(1)),
          ])
          expect(taken.map((it) => it.ok && it.value).filter(Boolean)).toEqual([proof])
          await proofs.keep({ ...proof, hash: 'of p1', personId: 'p1' })
          await proofs.keep({ ...proof, hash: 'old', expiresAt: at(2) })
          await proofs.keep({ ...proof, hash: 'new' })
          expect(await proofs.serves('enter', 'ada@example.org', at(1))).toEqual(ok(true))
          expect(await proofs.serves('confirm', 'ada@example.org', at(1))).toEqual(ok(false))
          expect(await proofs.serves('enter', 'eve@example.org', at(1))).toEqual(ok(false))
          expect(await proofs.serves('enter', 'ada@example.org', at(15))).toEqual(ok(false))
          await proofs.forgetOf('p1')
          await proofs.forgetEnded(at(3))
          for (const [hash, there] of [
            ['of p1', false],
            ['old', false],
            ['new', true],
          ] as const) {
            const found = await proofs.read(hash, ['enter'], at(1))
            expect(found.ok && found.value !== null).toBe(there)
          }
        }),
      )

      test(
        'count each of many tries at once, and refuse none for the others',
        withStores(async ({ tries }) => {
          const rate = { atOnce: 30, everyMs: 60_000 }
          const asked = await Promise.all(
            Array.from({ length: 40 }, () => tries.take('k', rate, at(0))),
          )
          const taken = asked.filter((it) => it.ok && it.value === null)
          expect(taken).toHaveLength(30)
          expect(asked.filter((it) => it.ok && it.value !== null)).toHaveLength(10)
          // One comes back each time the while has passed, and one that is given back at once.
          expect(await tries.take('k', rate, at(0))).toEqual(ok(at(1)))
          expect(await tries.take('k', rate, at(1))).toEqual(ok(null))
          expect(await tries.take('k', rate, at(1))).toEqual(ok(at(2)))
          await tries.giveBack('k', rate)
          // Reading what is left takes nothing.
          for (let i = 0; i < 2; i++) expect(await tries.next('k', rate, at(1))).toEqual(ok(null))
          expect(await tries.take('k', rate, at(1))).toEqual(ok(null))
          expect(await tries.next('k', rate, at(1))).toEqual(ok(at(2)))
          expect(await tries.next('never', rate, at(1))).toEqual(ok(null))
          // What is full empties whole, and what is forgotten starts again.
          await tries.take('other', { atOnce: 1, everyMs: 300_000 }, at(0))
          await tries.forgetBefore(at(4))
          expect(await tries.take('other', { atOnce: 1, everyMs: 300_000 }, at(4))).toEqual(
            ok(at(5)),
          )
          await tries.forgetBefore(at(5))
          expect(await tries.take('other', { atOnce: 1, everyMs: 300_000 }, at(5))).toEqual(
            ok(null),
          )
        }),
      )

      test(
        'keep the people of a directory under one name each',
        withStores(async ({ people, scimUsers }) => {
          for (const id of ['p1', 'p2']) await people.create({ id, name: id, at: at(0) })
          const ada = { personId: 'p1', userName: 'ada', externalId: 'x-1' }
          expect(await scimUsers.put(ada)).toEqual({ ok: true, value: true })
          expect(await scimUsers.put({ ...ada, personId: 'p2' })).toEqual({
            ok: true,
            value: false,
          })
          const bob = { personId: 'p2', userName: 'bob', externalId: null }
          await scimUsers.put(bob)
          expect(await scimUsers.put({ ...ada, userName: 'ada.l' })).toEqual({
            ok: true,
            value: true,
          })
          expect(await scimUsers.list()).toEqual({
            ok: true,
            value: [{ ...ada, userName: 'ada.l' }, bob],
          })
          expect(await scimUsers.list('bob')).toEqual({ ok: true, value: [bob] })
          expect(await scimUsers.get('p2')).toEqual({ ok: true, value: bob })
          expect(await scimUsers.byExternalId('x-1')).toMatchObject({ value: { personId: 'p1' } })
          expect(await scimUsers.byExternalId('x-2')).toEqual({ ok: true, value: null })
        }),
      )
    })

    describe(`what the stores keep of a change of the way in on ${name}`, () => {
      test(
        'since when people come in that way',
        withStores(async ({ wayIn }) => {
          expect(await wayIn.since('wica', at(0))).toEqual(ok(at(0)))
          expect(await wayIn.since('wica', at(5))).toEqual(ok(at(0)))
          expect(await wayIn.since(sso.provider, at(6))).toEqual(ok(at(6)))
          expect(await wayIn.since(sso.provider, at(9))).toEqual(ok(at(6)))
          expect(await wayIn.since('wica', at(10))).toEqual(ok(at(10)))
        }),
      )

      test(
        'the accounts made before it that the new way does not know',
        withStores(async ({ people }) => {
          for (const [id, minute] of [
            ['p1', 1],
            ['p2', 0],
            ['gone', 0],
            ['known', 0],
            ['late', 5],
          ] as const)
            await people.create({ id, name: id, at: at(minute) })
          await people.createWithIdentity(
            { id: 'g', name: 'Guest', at: at(0) },
            { provider: GUEST_PROVIDER, subject: 'key' },
          )
          await people.setDeactivated('gone', { at: at(1), by: 'scim' })
          await people.link('known', sso, at(1))
          await people.link('p1', { provider: 'wica', subject: 'p1' }, at(1))
          const found = await people.unknownTo(sso.provider, at(5))
          expect(found.ok && found.value.map((it) => it.id)).toEqual(['p2', 'p1'])
        }),
      )

      test(
        'those an SSO took the access of are named with the others when asked',
        withStores(async ({ people }) => {
          for (const id of ['p1', 'p2', 'p3']) await people.create({ id, name: id, at: at(1) })
          await people.setDeactivated('p2', { at: at(2), by: 'sso' })
          await people.setDeactivated('p3', { at: at(2), by: 'scim' })
          const found = await people.unknownTo(sso.provider, at(5), true)
          expect(found.ok && found.value.map((it) => it.id)).toEqual(['p1', 'p2'])
        }),
      )

      test(
        'a link ties one identity to its person, once, and stays when the identity is taken',
        withStores(async ({ people, proofs }) => {
          for (const id of ['p1', 'p2']) await people.create({ id, name: id, at: at(1) })
          await people.link('p2', { provider: sso.provider, subject: 'theirs' }, at(1))
          const link = { hash: 'h', now: at(3) }
          const make = (kind: 'tie' | 'enter', personId: string) =>
            proofs.keep({
              hash: 'h',
              kind,
              personId,
              email: null,
              expiresAt: at(9),
            })
          const mine = { provider: sso.provider, subject: 'mine' }
          expect(await people.tie('p1', mine, link)).toEqual(ok(false))
          await make('tie', 'p1')
          await proofs.keep({
            hash: 'other',
            kind: 'tie',
            personId: 'p1',
            email: null,
            expiresAt: at(9),
          })
          expect(await people.tie('p2', mine, link)).toEqual(ok(false))
          expect(await people.tie('p1', mine, { ...link, now: at(9) })).toEqual(ok(false))
          const taken = await people.tie('p1', { ...mine, subject: 'theirs' }, link)
          expect(taken).toEqual(fail({ _tag: 'IdentityTaken', personId: 'p2' }))
          expect(await people.tie('p1', mine, link)).toEqual(ok(true))
          expect(await people.owner(mine)).toEqual(ok('p1'))
          // Neither this link nor another one given for them opens the account to someone else.
          for (const hash of ['h', 'other'])
            expect(await people.tie('p1', { ...mine, subject: hash }, { ...link, hash })).toEqual(
              ok(false),
            )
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
// The way in

/** A browser that keeps the cookies Wica sets, as a person's browser does. */
export type Browser = {
  /** Sends `request` with the browser's cookies and keeps the cookies of the answer. */
  fetch(request: Request): Promise<Response>
  /** The browser's cookies, as a `Cookie` header. */
  cookie(): string
}

/** The routes of a server with one way in, and who its requests act as. */
export type WicaRoutes = {
  readonly fetch: (request: Request) => Promise<Response>
  /** The person the browser's session signs in, or `null`. */
  readonly personOf: (browser: Browser) => Promise<string | null>
  readonly countPeople: () => Promise<number>
  /** The person has no access any more. */
  readonly deactivate: (personId: string) => Promise<void>
}

/** How the test of a way in goes through it. */
export type SignInDriver = {
  readonly way: WayIn['way']
  /** Comes in as `who` in `browser`, through the routes of Wica. */
  enter(browser: Browser, who: 'ada' | 'bob'): Promise<unknown>
  /** Tries to come in as `ada` with a proof that must be refused. */
  fail(browser: Browser): Promise<unknown>
}

/**
 * Runs the behavior every `SignIn` promises. `open` builds a fresh server with only the way under
 * test, whose accounts anyone may create.
 */
export function signInConformance(
  name: string,
  open: () => Promise<{ wica: WicaRoutes; browser: () => Browser; driver: SignInDriver }>,
): void {
  describe(`SignIn ${name}`, () => {
    test('lets a new person in, then the same person again', async () => {
      const { wica, browser, driver } = await open()
      const [first, second] = [browser(), browser()]
      await driver.enter(first, 'ada')
      const ada = await wica.personOf(first)
      expect(ada).not.toBeNull()
      await driver.enter(second, 'ada')
      expect(await wica.personOf(second)).toBe(ada)
      expect(await wica.countPeople()).toBe(1)
    })

    test('lets two people in as two people', async () => {
      const { wica, browser, driver } = await open()
      const [a, b] = [browser(), browser()]
      await driver.enter(a, 'ada')
      await driver.enter(b, 'bob')
      expect(await wica.personOf(b)).not.toBeNull()
      expect(await wica.personOf(b)).not.toBe(await wica.personOf(a))
      expect(await wica.countPeople()).toBe(2)
    })

    test('refuses a failed proof: no session, no person', async () => {
      const { wica, browser, driver } = await open()
      const b = browser()
      await driver.fail(b)
      expect(await wica.personOf(b)).toBeNull()
      expect(await wica.countPeople()).toBe(0)
    })

    test('ends the session the browser had, as it opens another', async () => {
      const { wica, browser, driver } = await open()
      const b = browser()
      await driver.enter(b, 'ada')
      const before = b.cookie()
      await driver.enter(b, 'bob')
      const old = { ...browser(), cookie: () => before }
      expect(await wica.personOf(old)).toBeNull()
      expect(await wica.personOf(b)).not.toBeNull()
    })

    test('lets nobody in who has no access any more', async () => {
      const { wica, browser, driver } = await open()
      const b = browser()
      await driver.enter(b, 'ada')
      await wica.deactivate((await wica.personOf(b)) as string)
      expect(await wica.personOf(b)).toBeNull()
      const again = browser()
      await driver.enter(again, 'ada')
      expect(await wica.personOf(again)).toBeNull()
      expect(await wica.countPeople()).toBe(1)
    })

    test('says which way it is, and keeps its routes to itself', async () => {
      const { wica, driver } = await open()
      const said = await wica.fetch(new Request('https://wica.test/auth/way'))
      expect(await said.json()).toMatchObject({ mode: 'sign-in', way: driver.way })
      const other = driver.way === 'wica' ? '/auth/sso/start' : '/auth/wica/password/enter'
      for (const method of ['GET', 'POST'])
        expect(
          (await wica.fetch(new Request(`https://wica.test${other}`, { method }))).status,
        ).toBe(404)
    })
  })
}
