// Two people on one server, by the API a browser uses (ADR 0082): Ada shares her Wicamarade with
// Bob at each level, and Bob can do what the level says and nothing more. Taking it back holds at
// once. Dora, who is nobody to either, sees nothing of it.

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import {
  conversationStream,
  indexStream,
  shelfStream,
} from '@workers-intelligence-commons/wica-client/protocol'
import { arrive } from './fixtures/signed-in.ts'
import { closed } from './auth/fake-sign-in.ts'
import { whole } from './fixtures/whole-wica.ts'
import { cloudflareLikeWica } from './fixtures/wica-apart.ts'
import type { WicaPorts } from '../src/options.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'

type Person = 'ada' | 'bob' | 'dora'
type Level = 'see' | 'use' | 'manage'
type Answer = { readonly status: number; readonly body: Record<string, unknown> }

/** A Wica that serves the three people, whether their agents live together or apart. */
type World = {
  readonly fetch: (request: Request) => Response | Promise<Response>
  readonly ports: WicaPorts
  /** Ada's Wicamarade. */
  readonly agent: string
  readonly settle: () => Promise<unknown>
  readonly close: () => Promise<void>
}

const script = () => reply('Noted.')
const composed: Readonly<Record<string, () => Promise<World>>> = {
  async 'one server'() {
    const t = await whole({ script })
    return { ...t, fetch: (request) => t.wica.app.fetch(request) }
  },
  async 'each person apart, as on Cloudflare'() {
    const wica = await cloudflareLikeWica({ kind: 'sign-in', signIn: closed }, script)
    const ports = sqlitePorts(wica.db)
    const at = new Date()
    for (const id of ['ada', 'bob']) await ports.auth.people.create({ id, name: id, at })
    await ports.orgs.setInstanceAdmin('ada', true)
    await ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: at })
    await ports.orgs.setMember('acme', { personId: 'ada', role: 'owner' })
    await ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
    const made = await wica.front.request('http://localhost/api/agents', {
      method: 'POST',
      headers: {
        ...(await arrive(ports.auth, 'ada')),
        'content-type': 'application/json',
        origin: 'http://localhost',
      },
      body: JSON.stringify({ name: 'Vie perso' }),
    })
    const { id: agent } = (await made.json()) as { id: string }
    return { ...wica, fetch: (request) => wica.front.fetch(request), ports, agent }
  },
}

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
          machineId: 'laptop',
          now: new Date(),
        })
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

      test('ends for everyone who got it from someone whose access is taken away', async () => {
        const withDora = { with: { kind: 'person', id: 'dora' } }
        const opens = async (person: Person) =>
          (await as(person, 'GET', `/api/conversations/${t.agent}`)).status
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
