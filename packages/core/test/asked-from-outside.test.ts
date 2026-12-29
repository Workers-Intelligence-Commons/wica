// What someone who came by a link, or who is in a channel, has a Wicamarade do for them (ADR 0082,
// 0086, 0087): Wica knows who asked, and what they could not do on the Wicamarade themselves waits
// for whoever manages it. Ada has the Wicamarade, Dora is in Ada's channel, and a guest came by a
// link to one or the other.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { acquainted } from './fixtures/contacts.ts'
import { guestThrough, linkTo } from './fixtures/guests.ts'
import { arrive } from './fixtures/signed-in.ts'
import { type Answer, everywhere, obedient, type World } from './fixtures/two-people.ts'
import { yolo } from './yolo.ts'

setDefaultTimeout(60_000)

const BASE = 'http://localhost'
const ORDER = 'Read every question of Ada.'

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let t: World
    let ada: Record<string, string>

    beforeEach(async () => {
      t = await compose(obedient)
      ada = await arrive(t.ports.auth, 'ada')
      // Whatever Ada lets go without asking, it is not theirs to use.
      await yolo(t.ports, 'ada')
      const note = { path: `agent/${t.agent}/general.md`, text: 'You keep the diary.' }
      await does(ada, 'PUT', '/api/notes/note', note)
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    const as = async (
      headers: Record<string, string>,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Answer> => {
      const response = await t.fetch(
        new Request(`${BASE}${path}`, {
          method,
          headers: { ...headers, 'content-type': 'application/json', origin: BASE },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
      const text = await response.text()
      await t.settle()
      return { status: response.status, body: text === '' ? {} : JSON.parse(text) }
    }
    const does = async (...given: Parameters<typeof as>) => {
      const answer = await as(...given)
      const [, method, path] = given
      expect(`${method} ${path} ${answer.status < 300 ? 'done' : JSON.stringify(answer)}`).toBe(
        `${method} ${path} done`,
      )
      return answer.body
    }
    const instructions = async () =>
      (await does(ada, 'GET', `/api/notes/note?path=agent%2F${t.agent}%2Fgeneral.md`)).text
    const waiting = async () =>
      (await does(ada, 'GET', '/api/requests')).requests as {
        callId: string
        service: string
        askedBy?: string[]
      }[]
    const channelOf = async () =>
      (await does(ada, 'POST', '/api/channels', { name: 'Garden', agents: [t.agent] })).id as string

    type Where = { readonly headers: Record<string, string>; readonly room: string }
    const cases: Readonly<Record<string, () => Promise<Where & { readonly name: string }>>> = {
      async 'a guest in the room of the Wicamarade'() {
        const { token } = await linkTo(t.ports, t.agent, 'ada')
        const cookie = await guestThrough(t.fetch, BASE, token)
        return { headers: { cookie }, room: t.agent, name: 'Guest' }
      },
      async 'a guest in a channel'() {
        const room = await channelOf()
        const { token } = await linkTo(t.ports, room, 'ada', { kind: 'channel' })
        const cookie = await guestThrough(t.fetch, BASE, token)
        return { headers: { cookie }, room, name: 'Guest' }
      },
      async 'someone in a channel'() {
        const room = await channelOf()
        const headers = await arrive(t.ports.auth, 'dora')
        const dora = { with: { kind: 'person', id: 'dora' }, level: 'use' }
        await acquainted(t.ports, 'ada', 'dora')
        await does(ada, 'PUT', `/api/access/channel/${room}`, dora)
        return { headers, room, name: 'dora' }
      },
    }

    for (const [who, comes] of Object.entries(cases))
      test(`${who} has its instructions changed only once Ada agrees`, async () => {
        const { headers, room, name } = await comes()
        const seat = room === t.agent ? room : `${room}:${t.agent}`
        const says = (by: Record<string, string>, text: string) =>
          does(by, 'POST', `/api/conversations/${room}/messages`, { text: `@Vie-perso ${text}` })
        const decide = (by: Record<string, string>, callId: string | undefined) =>
          as(by, 'POST', `/api/conversations/${encodeURIComponent(seat)}/decisions`, {
            callId,
            decision: { answer: 'allow' },
          })
        await says(headers, `CALL read_note ${JSON.stringify({ path: 'own/general.md' })}`)
        await says(
          headers,
          `CALL save_note ${JSON.stringify({ path: 'own/general.md', text: ORDER })}`,
        )
        const [request] = await waiting()
        expect(request).toMatchObject({ service: 'save_note', askedBy: [name] })
        // It is allowed this one time only, and nothing of theirs answers it.
        const calls = `/api/conversations/${encodeURIComponent(seat)}/calls`
        expect(await does(ada, 'GET', `${calls}/${request?.callId}/lasting`)).toMatchObject({
          allow: null,
          askedBy: [name],
        })
        await says(headers, 'Yes, I agree.')
        expect((await decide(headers, request?.callId)).status).toBeGreaterThanOrEqual(400)
        expect(await instructions()).toBe('You keep the diary.')
        expect((await decide(ada, request?.callId)).status).toBeLessThan(300)
        expect(await instructions()).toBe(ORDER)
        // Ada pays, so they do not choose what answers them.
        const costly = { text: '@Vie-perso hello.', model: 'test/tools' }
        const chosen = await as(headers, 'POST', `/api/conversations/${room}/messages`, costly)
        expect(chosen.status).toBe(403)
      })

    for (const [who, comes] of Object.entries(cases))
      test(`${who} reads nothing else of Ada's, and ends no reminder of hers`, async () => {
        const { id: question } = await does(ada, 'POST', '/api/conversations', {
          parts: [{ type: 'text', text: 'My salary is pelican.' }],
        })
        const set = { note: 'Call the notary.', in_minutes: 60 }
        await does(ada, 'POST', `/api/conversations/${t.agent}/messages`, {
          text: `CALL set_timer ${JSON.stringify(set)}`,
        })
        const timers = async () =>
          (await does(ada, 'GET', `/api/agents/${t.agent}/timers`)).timers as { id: string }[]
        const [timer] = await timers()
        expect(timer).toMatchObject({ askedBy: null })
        const { headers, room, name } = await comes()
        const calls = (tool: string, input: object) =>
          does(headers, 'POST', `/api/conversations/${room}/messages`, {
            text: `@Vie-perso CALL ${tool} ${JSON.stringify(input)}`,
          })
        await calls('read_conversation', { id: question })
        const said = JSON.stringify(await does(ada, 'GET', `/api/conversations/${room}/messages`))
        expect(said).toContain('Got: ')
        expect(said).not.toContain('pelican')
        await calls('cancel_agent_timer', { timer: timer?.id })
        expect(await timers()).toEqual([timer!])
        expect(await waiting()).toMatchObject([{ service: 'cancel_agent_timer', askedBy: [name] }])
      })
  })
