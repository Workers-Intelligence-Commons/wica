// The doors that usernames, requests and links open to someone nobody knows (ADR 0085, 0087), by the
// API a browser uses.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { AroundView } from '@workers-intelligence-commons/wica-client/api'
import { acquainted } from '../fixtures/contacts.ts'
import { guestThrough, openLink } from '../fixtures/guests.ts'
import { arrive } from '../fixtures/signed-in.ts'
import { type Answer, everywhere, type Person, type World } from '../fixtures/two-people.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

for (const [composition, compose] of Object.entries(everywhere))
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

    const send = async (
      carried: Record<string, string>,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Answer> => {
      const response = await t.fetch(
        new Request(`http://localhost${path}`, {
          method,
          headers: { ...carried, 'content-type': 'application/json', origin: 'http://localhost' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
      const text = await response.text()
      return { status: response.status, body: text === '' ? {} : JSON.parse(text) }
    }
    const as = (person: Person, method: string, path: string, body?: unknown) =>
      send(headers[person], method, path, body)
    const access = () => `/api/access/agent/${t.agent}`
    const opens = async (person: Person) =>
      (await as(person, 'GET', `/api/conversations/${t.agent}`)).status
    const share = (who: string, level = 'use') =>
      as('ada', 'PUT', access(), { with: { kind: 'person', id: who }, level })

    test('someone who is no contact gets a request, and what was promised only once they accept', async () => {
      expect(await share('@dora')).toEqual({ status: 200, body: { asked: true } })
      expect(await opens('dora')).toBe(404)
      expect(await as('dora', 'GET', '/api/contacts')).toMatchObject({
        body: { asks: [{ username: 'ada' }], contacts: [] },
      })
      expect((await as('dora', 'POST', '/api/contacts/ada/accept', {})).status).toBe(204)
      expect(await opens('dora')).toBe(200)
      // From then on, sharing takes one call.
      const other = (await as('dora', 'POST', '/api/agents', { name: 'Cooking' })).body.id as string
      expect(
        (
          await as('dora', 'PUT', `/api/access/agent/${other}`, {
            with: { kind: 'person', id: '@ada' },
            level: 'see',
          })
        ).status,
      ).toBe(204)
      expect((await as('ada', 'GET', `/api/agents/${other}`)).status).toBe(200)
    })

    test('a promise opens nothing its author may no longer share', async () => {
      await acquainted(t.ports, 'ada', 'bob')
      expect((await share('bob', 'manage')).status).toBe(204)
      const promised = await as('bob', 'PUT', access(), {
        with: { kind: 'person', id: '@dora' },
        level: 'use',
      })
      expect(promised.body).toEqual({ asked: true })
      expect(
        (await as('ada', 'DELETE', access(), { with: { kind: 'person', id: 'bob' } })).status,
      ).toBe(204)
      expect((await as('dora', 'POST', '/api/contacts/bob/accept', {})).status).toBe(204)
      expect(await opens('dora')).toBe(404)
    })

    test('a name nobody has and one that blocked the asker get the same answer', async () => {
      expect((await as('dora', 'PUT', '/api/blocks/ada', {})).status).toBe(204)
      const asked = async (who: string) => [
        await as('ada', 'GET', `/api/people/${who}`),
        await as('ada', 'PUT', `/api/contacts/${who}`, {}),
        await share(`@${who}`),
      ]
      const blocked = await asked('dora')
      expect(blocked).toEqual(await asked('nobody-here'))
      expect(blocked.map(({ status }) => status)).toEqual([404, 404, 404])
      // Dora, who blocked, still finds Ada, to unblock them.
      expect((await as('dora', 'GET', '/api/people/ada')).body).toMatchObject({ blocked: true })
    })

    test('whoever has a room sees who else has it, its owner too', async () => {
      await acquainted(t.ports, 'ada', 'bob')
      const { id } = (
        await as('ada', 'POST', '/api/channels', { name: 'Lisbon', agents: [t.agent] })
      ).body as { id: string }
      const roomOf = async (person: Person) => {
        const { rooms } = (await as(person, 'GET', '/api/around')).body as unknown as AroundView
        return rooms.find((room) => room.id === id)
      }
      expect(await roomOf('ada')).toBeUndefined()
      const given = { with: { kind: 'person', id: 'bob' }, level: 'manage' }
      expect((await as('ada', 'PUT', `/api/access/channel/${id}`, given)).status).toBe(204)
      expect(await roomOf('ada')).toMatchObject({
        kind: 'channel',
        level: null,
        people: ['bob'],
        agents: [t.agent],
      })
      expect(await roomOf('bob')).toMatchObject({ level: 'manage', people: ['ada'], owner: 'ada' })
    })

    test('blocking takes back what was shared both ways, and nothing brings it back but sharing', async () => {
      await acquainted(t.ports, 'ada', 'dora')
      expect((await share('dora')).status).toBe(204)
      expect(await opens('dora')).toBe(200)
      expect((await as('ada', 'PUT', '/api/blocks/dora', {})).status).toBe(204)
      expect(await opens('dora')).toBe(404)
      expect((await as('ada', 'DELETE', '/api/blocks/dora')).status).toBe(204)
      expect(await opens('dora')).toBe(404)
      expect(await as('dora', 'GET', '/api/contacts')).toMatchObject({ body: { contacts: [] } })
    })

    test('nobody takes a name that reads as the one of someone else', async () => {
      expect((await as('ada', 'PUT', '/api/me/username', { username: 'sail' })).status).toBe(200)
      for (const username of ['sail', 'SAIL', 'sai1', 's-ail', 'wica', 'admin'])
        expect([
          username,
          (await as('dora', 'PUT', '/api/me/username', { username })).status,
        ]).toEqual([username, 409])
      // The name Ada had still leads to them, and to nobody else.
      expect((await as('dora', 'GET', '/api/people/ada')).body).toMatchObject({ username: 'sail' })
      expect((await as('dora', 'PUT', '/api/me/username', { username: 'ada' })).status).toBe(409)
    })

    test('names tried one after the other are counted, and so are guessed links', async () => {
      const names: number[] = []
      for (let i = 0; i < 40; i++)
        names.push((await as('dora', 'GET', `/api/people/person-${i}`)).status)
      expect(names[0]).toBe(404)
      expect(names.at(-1)).toBe(429)
      const links: number[] = []
      for (let i = 0; i < 200; i++) {
        const opened = await t.fetch(openLink('http://localhost', `wica_open_guess${i}`))
        await opened.text()
        links.push(opened.status)
        if (opened.status === 429) break
      }
      expect(links[0]).toBe(404)
      expect(links.at(-1)).toBe(429)
    })

    test('a guest who signs in to the account they have finds there what the link opened', async () => {
      const link = await as('ada', 'POST', `${access()}/links`, { level: 'use' })
      const token = link.body.token as string
      const guest = await guestThrough(t.fetch, 'http://localhost', token)
      const room = `/api/conversations/${t.agent}`
      expect((await send({ cookie: guest }, 'GET', room)).status).toBe(200)
      const mine = async () =>
        ((await as('ada', 'GET', '/api/around')).body as unknown as AroundView).rooms[0]
      expect(await mine()).toMatchObject({ people: [], guests: 1 })
      expect(await opens('dora')).toBe(404)
      const session = (headers.dora as { cookie: string }).cookie
      // Dora is signed in and opens the same link, in the browser that had the guest.
      const opened = await t.fetch(
        openLink('http://localhost', token, { cookie: `${session}; ${guest}` }),
      )
      expect(opened.status).toBe(200)
      expect(await opens('dora')).toBe(200)
      // Whoever has an account is named; the guest of the browser is still one, and only counted.
      expect(await mine()).toMatchObject({ people: ['dora'], guests: 1 })
      const id = link.body.id as string
      expect((await as('ada', 'DELETE', `${access()}/links/${id}`)).status).toBe(204)
      expect(await opens('dora')).toBe(404)
      expect((await send({ cookie: guest }, 'GET', room)).status).not.toBe(200)
      expect((await t.fetch(openLink('http://localhost', token))).status).toBe(404)
    })
  })
