// Two people on one server, by the API a browser uses (ADR 0082): Ada shares her Wicamarade with
// Bob at each level, and Bob can do what the level says and nothing more. Taking it back holds at
// once. Dora, who is nobody to either, sees nothing of it.

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import {
  conversationStream,
  indexStream,
  shelfStream,
} from '@workers-intelligence-commons/wica-client/protocol'
import { acquainted } from './fixtures/contacts.ts'
import { guestThrough, linkTo, openLink } from './fixtures/guests.ts'
import { arrive } from './fixtures/signed-in.ts'
import {
  type Answer,
  composed,
  type Level,
  type Person,
  type World,
} from './fixtures/two-people.ts'

type Made = { readonly body: { readonly id: string } }

/** Whom an access is given to, and how far. */
const to = (id: Person, level?: Level) => ({
  with: { kind: 'person', id },
  ...(level === undefined ? {} : { level }),
})

for (const [composition, compose] of Object.entries(composed))
  describe(composition, () => {
    let t: World
    let headers: Record<Person, Record<string, string>>

    beforeEach(async () => {
      t = await compose()
      headers = {
        ada: await arrive(t.ports.auth, 'ada'),
        bob: await arrive(t.ports.auth, 'bob'),
        dora: await arrive(t.ports.auth, 'dora'),
      }
      await acquainted(t.ports, 'ada', 'bob', 'dora')
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    async function as(
      person: Person,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Answer> {
      const request = new Request(`http://localhost${path}`, {
        method,
        headers: {
          ...headers[person],
          'content-type': 'application/json',
          origin: 'http://localhost',
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const response = await t.fetch(request)
      const text = await response.text()
      return { status: response.status, body: text === '' ? {} : JSON.parse(text) }
    }

    const access = (id = t.agent, kind = 'agent') => `/api/access/${kind}/${id}`
    const withBob = { with: { kind: 'person', id: 'bob' } }
    const share = async (level: Level, id = t.agent, kind = 'agent') =>
      expect(await as('ada', 'PUT', access(id, kind), { ...withBob, level })).toMatchObject({
        status: 204,
      })

    /** A machine Ada paired. */
    const pair = async (id: string) => {
      await t.ports.machines.createPairing({
        id: 'p1',
        code: 'AAAA-BBBB',
        secretHash: 'h',
        name: 'laptop',
        suite: 's',
        publicKey: 'k',
        description: null,
        callback: null,
        createdAt: new Date(),
        expiresAt: new Date(new Date().getTime() + 60_000),
        machineId: null,
      })
      await t.ports.machines.approvePairing({
        code: 'AAAA-BBBB',
        owner: 'ada',
        machineId: id,
        now: new Date(),
      })
    }

    /** What someone may ask of a Wicamarade, from the least level that allows it. */
    const ASKED: Readonly<Record<Level, readonly (() => [string, string, unknown?])[]>> = {
      see: [
        () => ['GET', `/api/agents/${t.agent}`],
        () => ['GET', `/api/conversations/${t.agent}`],
        () => ['GET', `/api/conversations/${t.agent}/messages`],
        () => ['GET', `/api/conversations/${t.agent}/shelf`],
        () => ['GET', `/api/notes/note?path=${encodeURIComponent(`agent/${t.agent}/general.md`)}`],
        () => ['GET', `/api/agents/${t.agent}/timers`],
        () => ['GET', `/api/streams/${encodeURIComponent(conversationStream(t.agent))}`],
        () => ['GET', `/api/streams/${encodeURIComponent(shelfStream(t.agent))}`],
      ],
      use: [
        () => ['POST', `/api/conversations/${t.agent}/messages`, { text: 'Hello' }],
        () => ['POST', `/api/conversations/${t.agent}/shelf`, { name: 'Letter', text: 'Dear all' }],
      ],
      manage: [
        () => ['PATCH', `/api/agents/${t.agent}`, { name: 'Renamed' }],
        () => ['PUT', `/api/agents/${t.agent}/permissions`, { answer: 'no' }],
        () => ['POST', `/api/agents/${t.agent}/timers`, { note: 'Look', everyMinutes: 60 }],
        () => ['PUT', `/api/agents/${t.agent}/budget`, { cap: null }],
        () => ['GET', access()],
        () => ['PUT', '/api/notes/note', { path: `agent/${t.agent}/trips.md`, text: 'By train.' }],
      ],
    }
    const LEVELS = ['see', 'use', 'manage'] as const

    /** What the person gets when they open the shared conversation. */
    const opens = async (person: Person) =>
      (await as(person, 'GET', `/api/conversations/${t.agent}`)).status

    describe('a Wicamarade shared with someone', () => {
      beforeEach(async () => {
        const note = { path: `agent/${t.agent}/general.md`, text: 'Ada likes tea.' }
        expect((await as('ada', 'PUT', '/api/notes/note', note)).status).toBe(200)
      })

      for (const [at, level] of LEVELS.entries())
        test(`at « ${level} » opens what the level says and refuses the rest`, async () => {
          await share(level)
          for (const [needs, asked] of Object.entries(ASKED))
            for (const one of asked) {
              const [method, path, body] = one()
              const { status } = await as('bob', method, path, body)
              const allowed = LEVELS.indexOf(needs as Level) <= at
              expect(`${method} ${path} ${allowed ? status < 300 : status}`).toBe(
                `${method} ${path} ${allowed ? true : 403}`,
              )
            }
        })

      test('is unknown to anyone it is not shared with', async () => {
        await share('manage')
        for (const one of Object.values(ASKED).flat()) {
          const [method, path, body] = one()
          expect(`${method} ${path} ${(await as('dora', method, path, body)).status}`).toMatch(
            / (404|403)$/u,
          )
        }
        expect((await as('dora', 'GET', '/api/shared')).body).toEqual({ things: [] })
      })

      test('is listed for them, never as theirs', async () => {
        await share('use')
        expect((await as('bob', 'GET', '/api/shared')).body).toEqual({
          things: [
            {
              kind: 'agent',
              id: t.agent,
              name: 'Vie perso',
              level: 'use',
              owner: { kind: 'person', id: 'ada' },
            },
          ],
        })
        expect((await as('bob', 'GET', '/api/agents')).body).toEqual({ agents: [] })
      })

      test('reads what they write under their name, and answers them', async () => {
        await share('use')
        await as('bob', 'POST', `/api/conversations/${t.agent}/messages`, { text: 'Is it cold?' })
        await t.settle()
        const { body } = await as('ada', 'GET', `/api/conversations/${t.agent}/messages`)
        const said = JSON.stringify(body)
        expect(said).toContain('Is it cold?')
        expect(said).toContain('bob')
        expect(said).toContain('Noted.')
      })

      test('is closed to them as soon as it is taken back, in open streams too', async () => {
        await share('see')
        const stream = `/api/streams/${encodeURIComponent(conversationStream(t.agent))}`
        expect((await as('bob', 'GET', stream)).status).toBe(200)
        expect((await as('ada', 'DELETE', access(), withBob)).status).toBe(204)
        for (const one of ASKED.see) {
          const [method, path] = one()
          expect(`${path} ${(await as('bob', method, path)).status}`).toMatch(/ (404|403)$/u)
        }
        expect((await as('bob', 'GET', '/api/shared')).body).toEqual({ things: [] })
      })

      test('can be left by the one it is shared with, and by nobody for them', async () => {
        await share('see')
        const all = { with: { kind: 'everyone' } }
        expect((await as('bob', 'DELETE', access(), all)).status).toBe(403)
        expect((await as('bob', 'DELETE', access(), withBob)).status).toBe(204)
        expect((await as('bob', 'GET', `/api/agents/${t.agent}`)).status).toBe(404)
      })

      test('is given by who manages it only what they may use themselves', async () => {
        await pair('laptop')
        await share('manage')
        const give = (id: string) =>
          as('bob', 'PUT', `/api/agents/${t.agent}/grants/machine/${id}`, {})
        const nothing = { connectors: [], machines: [], skills: [], models: [] }
        expect((await as('ada', 'PUT', `/api/agents/${t.agent}/grants`, nothing)).status).toBe(200)
        expect((await give('laptop')).status).toBe(400)
        const every = await as('bob', 'PUT', `/api/agents/${t.agent}/grants`, { machines: null })
        expect(every.status).toBe(400)
        await share('use', 'laptop', 'machine')
        expect((await give('laptop')).status).toBe(200)
      })

      test('is never erased for good by someone else, at any level', async () => {
        await share('manage')
        expect((await as('bob', 'DELETE', `/api/conversations/${t.agent}`)).status).toBe(200)
        expect((await as('bob', 'DELETE', `/api/trash/${t.agent}`)).status).toBe(403)
        expect((await as('ada', 'DELETE', `/api/trash/${t.agent}`)).status).toBe(204)
      })

      test('manages a machine, a skill and a Connector for their owner, who alone removes them', async () => {
        await pair('workshop')
        const skill = (await as('ada', 'POST', '/api/skills', {
          name: 'letters',
          description: 'Writes letters.',
          body: 'Begin with the name.',
        })) as unknown as Made
        const connector = (await as('ada', 'POST', '/api/connectors', {
          name: 'calendar',
          url: 'https://calendar.example/mcp',
          auth: 'none',
        })) as unknown as Made
        const things = [
          // Where people live apart, this scene has no machine to serve.
          ...(composition === 'one server'
            ? [{ kind: 'machine', path: '/machines', list: 'machines', id: 'workshop' }]
            : []),
          { kind: 'skill', path: '/api/skills', list: 'skills', id: skill.body.id },
          { kind: 'connector', path: '/api/connectors', list: 'connectors', id: connector.body.id },
        ]
        for (const { kind, path, list, id } of things) {
          const listed = async (person: Person) => (await as(person, 'GET', path)).body[list]
          expect(await listed('ada')).toMatchObject([{ id, erase: true }])
          expect(await listed('bob')).toEqual([])
          await share('manage', id, kind)
          expect(await listed('bob')).toMatchObject([{ id, erase: false }])
          expect(await as('bob', 'PUT', access(id, kind), to('dora', 'use'))).toMatchObject({
            status: 204,
          })
          expect(await as('bob', 'DELETE', `${path}/${id}`)).toMatchObject({ status: 403 })
          expect(await listed('ada')).toMatchObject([{ id }])
          // Whoever only uses it settles nothing about it.
          expect(await as('dora', 'DELETE', `${path}/${id}`)).toMatchObject({ status: 403 })
          expect(await as('dora', 'PUT', access(id, kind), to('bob', 'use'))).toMatchObject({
            status: 403,
          })
          expect((await as('ada', 'DELETE', `${path}/${id}`)).status).toBeLessThan(300)
          expect(await listed('ada')).toEqual([])
        }
      })

      test('is shared further only by who manages it', async () => {
        const withDora = { with: { kind: 'person', id: 'dora' }, level: 'see' }
        await share('use')
        expect((await as('bob', 'PUT', access(), withDora)).status).toBe(403)
        await share('manage')
        expect((await as('bob', 'PUT', access(), withDora)).status).toBe(204)
        expect((await as('dora', 'GET', `/api/agents/${t.agent}`)).status).toBe(200)
        const { body } = await as('ada', 'GET', access())
        expect(body.access).toMatchObject([
          { with: { kind: 'person', id: 'bob' }, level: 'manage', by: 'ada' },
          { with: { kind: 'person', id: 'dora' }, level: 'see', by: 'bob' },
        ])
      })

      test('is open to everyone who has an account, and to a guest only by a link', async () => {
        const { body: other } = (await as('ada', 'POST', '/api/agents', {
          name: 'Trips',
        })) as unknown as Made
        const { token } = await linkTo(t.ports, other.id, 'ada')
        const cookie = await guestThrough(t.fetch, 'http://localhost', token)
        const asGuest = async (path: string) => {
          const response = await t.fetch(
            new Request(`http://localhost${path}`, {
              headers: { cookie, origin: 'http://localhost' },
            }),
          )
          return { status: response.status, body: await response.json() }
        }
        const messages = `/api/conversations/${t.agent}/messages`
        const everyone = { with: { kind: 'everyone' }, level: 'use' }
        expect((await as('ada', 'PUT', access(), everyone)).status).toBe(204)
        expect((await as('dora', 'GET', messages)).status).toBe(200)
        expect((await asGuest(messages)).status).toBe(404)
        expect((await asGuest('/api/shared')).body).not.toMatchObject({
          things: [{ id: t.agent }],
        })
        const { body } = (await asGuest('/auth/session')) as {
          body: { principal: { personId: string } }
        }
        const alone = { with: { kind: 'person', id: body.principal.personId }, level: 'see' }
        // Nobody has their name: they come to this one by a link of its own.
        expect((await as('ada', 'PUT', access(), alone)).status).toBe(400)
        const second = await linkTo(t.ports, t.agent, 'ada')
        await t.fetch(openLink('http://localhost', second.token, { cookie }))
        expect((await asGuest(messages)).status).toBe(200)
      })

      test('ends for everyone who got it from someone whose access is taken away', async () => {
        const withDora = { with: { kind: 'person', id: 'dora' } }
        for (const end of [
          () => as('ada', 'DELETE', access(), withBob),
          () => as('ada', 'PUT', access(), { ...withBob, level: 'use' }),
          () => as('bob', 'DELETE', access(), withBob),
        ]) {
          await share('manage')
          await as('bob', 'PUT', access(), { ...withDora, level: 'see' })
          expect(await opens('dora')).toBe(200)
          await end()
          expect(await opens('dora')).toBe(404)
        }
        // What the owner gave stays.
        await share('manage')
        await as('ada', 'PUT', access(), { ...withDora, level: 'see' })
        await as('ada', 'DELETE', access(), withBob)
        expect(await opens('dora')).toBe(200)
      })

      test('counts only while it comes from its owner, whoever gave it to whom', async () => {
        const gives = async (by: Person, id: Person, level: Level) =>
          (await as(by, 'PUT', access(), to(id, level))).status
        // Nobody gives themself an access, to go further or to keep it.
        await share('manage')
        expect(await gives('bob', 'bob', 'manage')).toBe(400)
        // Two people who gave it to each other keep nothing once the owner takes back the first.
        expect(await gives('bob', 'dora', 'manage')).toBe(204)
        expect(await gives('dora', 'bob', 'manage')).toBe(204)
        expect((await as('ada', 'DELETE', access(), { ...to('bob'), by: 'ada' })).status).toBe(204)
        expect([await opens('bob'), await opens('dora')]).toEqual([404, 404])
        // The same access from two people is two: one taken back leaves the other, at its level.
        await share('manage')
        expect(await gives('bob', 'dora', 'manage')).toBe(204)
        expect(await gives('ada', 'dora', 'see')).toBe(204)
        const talks = async () =>
          (await as('dora', 'POST', `/api/conversations/${t.agent}/messages`, { text: 'Hi' }))
            .status
        expect(await talks()).toBeLessThan(300)
        expect((await as('bob', 'DELETE', access(), { ...to('dora'), by: 'bob' })).status).toBe(204)
        expect([await opens('dora'), await talks()]).toEqual([200, 403])
        expect(await gives('bob', 'dora', 'use')).toBe(204)
        await as('ada', 'DELETE', access(), to('bob'))
        expect([await opens('dora'), await talks()]).toEqual([200, 403])
        // Without a giver, it is taken back from them for good.
        await share('manage')
        expect(await gives('bob', 'dora', 'use')).toBe(204)
        expect((await as('ada', 'DELETE', access(), to('dora'))).status).toBe(204)
        expect(await opens('dora')).toBe(404)
      })

      test('ends for everyone who got it through an organization its giver leaves or that loses it', async () => {
        const withDora = { with: { kind: 'person', id: 'dora' } }
        const withAcme = { with: { kind: 'organization', id: 'acme' } }
        const bobInAcme = '/api/admin/organizations/acme/members/bob'
        const back = async () => {
          expect((await as('ada', 'PUT', bobInAcme, { role: 'member' })).status).toBeLessThan(300)
          expect((await as('ada', 'PUT', access(), { ...withAcme, level: 'manage' })).status).toBe(
            204,
          )
        }
        const tomorrow = new Date(Date.now() + 86_400_000).toISOString()
        const ends: Readonly<Record<string, () => Promise<Answer>>> = {
          'is removed': () => as('ada', 'DELETE', bobInAcme),
          'is removed for a day': () => as('ada', 'DELETE', bobInAcme, { until: tomorrow }),
          leaves: () => as('bob', 'DELETE', '/api/admin/organizations/acme/membership'),
          'only sees there': () => as('ada', 'PUT', bobInAcme, { role: 'viewer' }),
          'has it private again': () => as('ada', 'DELETE', access(), withAcme),
          'only uses it': () => as('ada', 'PUT', access(), { ...withAcme, level: 'use' }),
        }
        for (const [how, end] of Object.entries(ends)) {
          await back()
          expect((await as('bob', 'PUT', access(), { ...withDora, level: 'manage' })).status).toBe(
            204,
          )
          expect(`${how}: ${await opens('dora')}`).toBe(`${how}: 200`)
          expect((await end()).status).toBeLessThan(300)
          expect(`${how}: ${await opens('dora')}`).toBe(`${how}: 404`)
          // Coming back gives Bob his access, and nobody what he had shared.
          await back()
          expect(await opens('bob')).toBe(200)
          expect(`${how}, then back: ${await opens('dora')}`).toBe(`${how}, then back: 404`)
        }
      })

      test('ends for everyone who got it from someone a directory removes, or who deletes their account', async () => {
        const group = async (...members: string[]) =>
          (
            await t.fetch(
              new Request('http://localhost/scim/v2/Groups/sales', {
                method: 'PUT',
                headers: {
                  authorization: 'Bearer directory-token',
                  'content-type': 'application/scim+json',
                },
                body: JSON.stringify({
                  displayName: 'sales',
                  members: members.map((value) => ({ value })),
                }),
              }),
            )
          ).status
        await t.ports.orgs.putGroup({ id: 'sales', name: 'sales', members: ['bob'] })
        const withAcme = { with: { kind: 'organization', id: 'acme' }, level: 'manage' }
        await as('ada', 'PUT', access(), withAcme)
        const withDora = { with: { kind: 'person', id: 'dora' }, level: 'see' }
        expect((await as('bob', 'PUT', access(), withDora)).status).toBe(204)
        expect(await opens('dora')).toBe(200)
        expect(await group()).toBe(200)
        expect(await opens('dora')).toBe(404)

        await share('manage')
        expect((await as('bob', 'PUT', access(), withDora)).status).toBe(204)
        expect(await opens('dora')).toBe(200)
        expect((await as('ada', 'DELETE', '/api/admin/accounts/bob')).status).toBeLessThan(300)
        expect(await opens('dora')).toBe(404)
      })

      test('stays shared by an administrator who leaves the organization it belongs to', async () => {
        const admin = { role: 'admin' }
        await as('ada', 'PUT', '/api/admin/organizations/acme/members/bob', admin)
        const skill = { name: 'letters', description: 'Writes letters.', body: 'Write them.' }
        const owner = { kind: 'organization', id: 'acme' }
        const made = await as('ada', 'POST', '/api/skills', { ...skill, owner })
        const path = access(made.body.id as string, 'skill')
        const withDora = { with: { kind: 'person', id: 'dora' }, level: 'use' }
        expect((await as('bob', 'PUT', path, withDora)).status).toBe(204)
        const left = await as('bob', 'DELETE', '/api/admin/organizations/acme/membership')
        expect(left.status).toBeLessThan(300)
        expect((await as('dora', 'GET', '/api/skills')).body).toMatchObject({
          skills: [{ name: 'letters' }],
        })
      })

      test('is not shared further by someone whose place in the organization ends by itself', async () => {
        const bobInAcme = '/api/admin/organizations/acme/members/bob'
        const until = new Date(Date.now() + 86_400_000).toISOString()
        await as('ada', 'PUT', bobInAcme, { role: 'viewer' })
        await as('ada', 'PUT', bobInAcme, { role: 'member', until })
        const withAcme = { with: { kind: 'organization', id: 'acme' }, level: 'manage' }
        expect((await as('ada', 'PUT', access(), withAcme)).status).toBe(204)
        const withDora = { with: { kind: 'person', id: 'dora' }, level: 'see' }
        expect(await as('bob', 'PUT', access(), withDora)).toMatchObject({
          status: 403,
          body: { reason: expect.stringContaining('ends by itself') },
        })
      })

      test('is shared with an organization by its admins, each member at the level', async () => {
        const acme = { with: { kind: 'organization', id: 'acme' }, level: 'see' }
        expect((await as('ada', 'PUT', access(), acme)).status).toBe(204)
        expect((await as('bob', 'GET', `/api/agents/${t.agent}`)).status).toBe(200)
        expect((await as('dora', 'GET', `/api/agents/${t.agent}`)).status).toBe(404)
        await t.ports.orgs.removeMember('acme', 'bob')
        expect((await as('bob', 'GET', `/api/agents/${t.agent}`)).status).toBe(404)
      })

      test("never opens the person's own list of conversations", async () => {
        await share('manage')
        const index = `/api/streams/${encodeURIComponent(indexStream('ada'))}`
        expect((await as('bob', 'GET', index)).status).toBe(403)
      })
    })

    describe('a folder of a shelf shared alone', () => {
      test('opens what it holds, and nothing else of the room', async () => {
        const shelf = `/api/conversations/${t.agent}/shelf`
        const made = async (path: string, body: unknown) =>
          (await as('ada', 'POST', path, body)).body.id as string
        const inside = await made(shelf, { name: 'Tickets', text: 'Two seats' })
        const outside = await made(shelf, { name: 'Diary', text: 'Dear diary' })
        const folder = await made(`${shelf}/folders`, { name: 'Trip', things: [inside] })
        await share('see', folder, 'folder')
        expect((await as('bob', 'GET', `/api/shelf/${inside}`)).status).toBe(200)
        expect((await as('bob', 'GET', `/api/shelf/${outside}`)).status).toBe(404)
        expect((await as('bob', 'GET', shelf)).status).toBe(404)
        const text = { text: 'Three seats', version: 1 }
        expect((await as('bob', 'PUT', `/api/shelf/${inside}/text`, text)).status).toBe(403)
        await share('use', folder, 'folder')
        expect((await as('bob', 'PUT', `/api/shelf/${inside}/text`, text)).status).toBe(200)
        expect((await as('bob', 'DELETE', `/api/shelf/${inside}`)).status).toBe(404)
        expect((await as('ada', 'DELETE', access(folder, 'folder'), withBob)).status).toBe(204)
        expect((await as('bob', 'GET', `/api/shelf/${inside}`)).status).toBe(404)
      })
    })
  })
