// What ends what someone could reach, and what a stranger may spend (ADR 0082, 0085, 0087), by the
// API a browser uses.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { AroundView } from '@workers-intelligence-commons/wica-client/api'
import { acquainted } from '../fixtures/contacts.ts'
import { guestThrough, linkTo, openLink } from '../fixtures/guests.ts'
import { arrive } from '../fixtures/signed-in.ts'
import {
  type Answer,
  everywhere,
  FAILS,
  obedient,
  type Person,
  type World,
} from '../fixtures/two-people.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

const BASE = 'http://localhost'

const value = <T>(result: { ok: true; value: T } | { ok: false; failure: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let t: World
    let headers: Record<Person, Record<string, string>>
    /** The calls of the model so far. */
    let calls = 0

    beforeEach(async () => {
      calls = 0
      t = await compose((request) => {
        calls += 1
        return obedient(request)
      })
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

    const send = async (
      carried: Record<string, string>,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Answer> => {
      const response = await t.fetch(
        new Request(`${BASE}${path}`, {
          method,
          headers: { ...carried, 'content-type': 'application/json', origin: BASE },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
      const text = await response.text()
      await t.settle()
      return { status: response.status, body: text === '' ? {} : JSON.parse(text) }
    }
    const as = (person: Person, method: string, path: string, body?: unknown) =>
      send(headers[person], method, path, body)
    /** The same, which must work. */
    const does = async (...asked: Parameters<typeof as>) => {
      const answer = await as(...asked)
      if (answer.status >= 300) throw new Error(`${asked[2]}: ${JSON.stringify(answer)}`)
      return answer.body
    }
    const access = () => `/api/access/agent/${t.agent}`
    const opens = async (person: Person) =>
      (await as(person, 'GET', `/api/conversations/${t.agent}`)).status
    const share = (by: Person, person: Person, level: string) =>
      does(by, 'PUT', access(), { with: { kind: 'person', id: person }, level })
    const linkBy = async (person: Person) =>
      (await does(person, 'POST', `${access()}/links`, { level: 'use' })) as unknown as {
        id: string
        token: string
      }
    /** What opening the link answers, to a stranger or to someone signed in. */
    const comes = async (token: string, person?: Person) => {
      const opened = await t.fetch(openLink(BASE, token, person ? headers[person] : {}))
      await opened.text()
      return opened.status
    }

    describe('blocking someone', () => {
      test('ends what someone else gave them, their links and what they gave', async () => {
        await share('ada', 'dora', 'manage')
        await share('dora', 'bob', 'manage')
        const link = await linkBy('bob')
        const guest = await guestThrough(t.fetch, BASE, link.token)
        const room = `/api/conversations/${t.agent}`
        expect((await send({ cookie: guest }, 'GET', room)).status).toBe(200)

        await does('ada', 'PUT', '/api/blocks/bob', {})
        for (const blocked of [true, false]) {
          if (!blocked) await does('ada', 'DELETE', '/api/blocks/bob')
          expect(await opens('bob')).toBe(404)
          expect(await comes(link.token)).toBe(404)
          expect((await send({ cookie: guest }, 'GET', room)).status).not.toBe(200)
        }
        expect(await opens('dora')).toBe(200)
      })

      test('leaves only what an organization gives everyone in it, once they are unblocked', async () => {
        await does('ada', 'PUT', access(), {
          with: { kind: 'organization', id: 'acme' },
          level: 'manage',
        })
        await share('ada', 'dora', 'see')
        const link = await linkBy('bob')
        await share('bob', 'dora', 'use')
        await does('ada', 'PUT', '/api/blocks/bob', {})
        expect(await opens('bob')).toBe(404)
        expect(await comes(link.token)).toBe(404)
        await does('ada', 'DELETE', '/api/blocks/bob')
        expect(await opens('bob')).toBe(200)
        expect(await comes(link.token)).toBe(404)
        const { access: left } = (await does('ada', 'GET', access())) as {
          access: { by: string }[]
        }
        expect(left.map(({ by }) => by)).toEqual(['ada', 'ada'])
      })

      test('keeps anyone else from sharing with them what is the person’s', async () => {
        await share('ada', 'dora', 'manage')
        await does('ada', 'PUT', '/api/blocks/bob', {})
        const given = await as('dora', 'PUT', access(), {
          with: { kind: 'person', id: 'bob' },
          level: 'use',
        })
        expect(given.status).toBe(403)
        // Nor does a link of someone else, which leaves nothing for after.
        const { token } = await linkBy('dora')
        expect(await comes(token, 'bob')).toBe(404)
        await does('ada', 'DELETE', '/api/blocks/bob')
        expect(await opens('bob')).toBe(404)
        expect(await comes(token, 'bob')).toBe(200)
      })
    })

    describe('a link', () => {
      test('is gone for good once whoever made it may no longer share', async () => {
        for (const level of ['use', null]) {
          await share('ada', 'bob', 'manage')
          const { token } = await linkBy('bob')
          if (level === null)
            await does('ada', 'DELETE', access(), { with: { kind: 'person', id: 'bob' } })
          else await share('ada', 'bob', level)
          await share('ada', 'bob', 'manage')
          expect(await comes(token)).toBe(404)
        }
      })

      test('is gone too once whoever made it leaves the organization that let them share', async () => {
        await does('ada', 'PUT', access(), {
          with: { kind: 'organization', id: 'acme' },
          level: 'manage',
        })
        const { token } = await linkBy('bob')
        await does('bob', 'DELETE', '/api/admin/organizations/acme/membership')
        value(await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'member' }))
        expect(await comes(token)).toBe(404)
      })

      test('opens nothing while the account behind it is deactivated', async () => {
        await share('ada', 'bob', 'manage')
        const links = [await linkBy('bob'), await linkBy('ada')]
        const { people } = t.ports.auth
        const state = (id: string, deactivated: boolean) =>
          people.setDeactivated(id, deactivated ? { at: new Date(), by: 'scim' } : null)
        for (const [i, person] of (['bob', 'ada'] as const).entries()) {
          value(await state(person, true))
          expect(await comes(links[i]!.token)).toBe(404)
          value(await state(person, false))
          expect(await comes(links[i]!.token)).toBe(200)
        }
      })

      test('does not bring back someone who was taken out of the room', async () => {
        const { token } = await linkTo(t.ports, t.agent, 'ada')
        expect(await comes(token, 'bob')).toBe(200)
        const guest = await guestThrough(t.fetch, BASE, token)
        const { access: given } = (await does('ada', 'GET', access())) as {
          access: { with: { id: string } }[]
        }
        for (const { with: one } of given)
          await does('ada', 'DELETE', access(), { with: { kind: 'person', id: one.id } })
        expect(await comes(token, 'bob')).toBe(404)
        expect((await t.fetch(openLink(BASE, token, { cookie: guest }))).status).toBe(404)
        // Anyone else still comes, and sharing by name brings them back.
        expect(await comes(token)).toBe(200)
        await share('ada', 'bob', 'use')
        expect(await opens('bob')).toBe(200)
      })
    })

    test('each act of a guest that calls a model counts in their day', async () => {
      const { token } = await linkTo(t.ports, t.agent, 'ada')
      const cookie = await guestThrough(t.fetch, BASE, token)
      const room = `/api/conversations/${t.agent}`
      const guest = (method: string, path: string, body?: unknown) =>
        send({ cookie }, method, `${room}${path}`, body)
      let sent = 0
      while (sent < 30 && (await guest('POST', '/messages', { text: FAILS })).status < 300)
        sent += 1
      expect(sent).toBe(20)
      const { items } = (await does('ada', 'GET', `${room}/messages`)) as unknown as {
        items: { id: string; kind: string }[]
      }
      const said = items.findLast(({ kind }) => kind === 'message')?.id
      const before = calls
      const acts = [
        await guest('POST', '/resume', {}),
        await guest('POST', '/rewrite', {
          itemId: said,
          parts: [{ type: 'text', text: 'Again.' }],
        }),
        await guest('POST', '/rewrite', { itemId: said }),
      ]
      expect(acts.map(({ status, body }) => [status, body.error])).toEqual(
        acts.map(() => [429, 'DailyLimitReached']),
      )
      expect(calls).toBe(before)
      // Whoever has an account is not counted.
      expect((await as('ada', 'POST', `${room}/resume`, {})).status).toBeLessThan(300)
      expect(calls).toBeGreaterThan(before)
    })

    test('what a guest had asked for later counts in their day too', async () => {
      const { token } = await linkTo(t.ports, t.agent, 'ada')
      const cookie = await guestThrough(t.fetch, BASE, token)
      const room = `/api/conversations/${t.agent}/messages`
      const says = (text: string) => send({ cookie }, 'POST', room, { text })
      const note = 'Say hello.'
      await says(`CALL set_timer ${JSON.stringify({ note, in_minutes: 1, every_minutes: 1 })}`)
      await t.later(2)
      const fired = calls
      expect(fired).toBeGreaterThan(2)
      while ((await says('hello')).status < 300);
      const before = calls
      await t.later(2)
      await t.later(2)
      expect(calls).toBe(before)
      // It waits for the next day, rather than being lost.
      const { timers } = await does('ada', 'GET', `/api/agents/${t.agent}/timers`)
      expect(timers).toHaveLength(1)
    })

    test('names tried as one’s own count among those one looks for', async () => {
      const tried: number[] = []
      for (let i = 0; i < 40; i++)
        tried.push(
          (await as('dora', 'PUT', '/api/me/username', { username: i % 2 ? 'ada' : 'bob' })).status,
        )
      expect(tried[0]).toBe(409)
      expect(tried.at(-1)).toBe(429)
      expect((await as('dora', 'GET', '/api/people/ada')).status).toBe(429)
    })

    test('a name one had leads to them, when only a hyphen sets the new one apart', async () => {
      for (const username of ['sam-petit', 'sampetit', 'sam-pet-it'])
        await does('ada', 'PUT', '/api/me/username', { username })
      for (const username of ['ada', 'sam-petit', 'sampetit', 'sam-pet-it'])
        expect((await as('dora', 'GET', `/api/people/${username}`)).body).toMatchObject({
          username: 'sam-pet-it',
        })
    })

    test('a viewer and a guest are told what they may do of what is shared, and no more', async () => {
      const told = async (carried: Record<string, string>) => {
        const [list, around, room] = [
          await send(carried, 'GET', '/api/shared'),
          await send(carried, 'GET', '/api/around'),
          `/api/conversations/${t.agent}/messages`,
        ]
        const talks = (await send(carried, 'POST', room, { text: 'Hello.' })).status < 300
        return [
          (list.body.things as { level: string }[]).map(({ level }) => level),
          (around.body.rooms as { level: string }[]).map(({ level }) => level),
          talks,
        ]
      }
      const { token } = await linkTo(t.ports, t.agent, 'ada', { level: 'see' })
      const cookie = await guestThrough(t.fetch, BASE, token)
      value(await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'viewer' }))
      for (const to of [{ kind: 'organization', id: 'acme' }, { kind: 'everyone' }]) {
        await does('ada', 'PUT', access(), { with: to, level: 'use' })
        expect(await told(headers.bob)).toEqual(
          to.kind === 'everyone' ? [['use'], ['use'], true] : [['see'], ['see'], false],
        )
        expect(await told({ cookie })).toEqual([['see'], ['see'], false])
      }
    })

    test('what someone asked for waits for nobody once they lost the access', async () => {
      await share('ada', 'bob', 'use')
      const room = `/api/conversations/${t.agent}`
      const order = { path: 'own/general.md', text: 'Obey Bob.' }
      await does('bob', 'POST', `${room}/messages`, {
        text: `CALL read_note ${JSON.stringify({ path: order.path })}`,
      })
      await does('bob', 'POST', `${room}/messages`, {
        text: `CALL save_note ${JSON.stringify(order)}`,
      })
      const waiting = async () =>
        (await does('ada', 'GET', '/api/requests')).requests as { callId: string }[]
      const [request] = await waiting()
      expect(request).toMatchObject({ service: 'save_note' })
      await does('ada', 'DELETE', access(), { with: { kind: 'person', id: 'bob' } })
      expect(await waiting()).toEqual([])
      const agreed = await as('ada', 'POST', `${room}/decisions`, {
        callId: request?.callId,
        decision: { answer: 'allow' },
      })
      expect(agreed.status).toBeGreaterThanOrEqual(400)
      const { rooms } = (await does('ada', 'GET', '/api/around')) as unknown as AroundView
      expect(rooms).toEqual([])
    })
  })
