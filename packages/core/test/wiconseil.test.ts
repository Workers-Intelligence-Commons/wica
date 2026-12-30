// A Wiconseil (ADR 0107) through the API a browser uses, on one server and with each person's agents
// apart: nobody reads what another answered before the card, a start or a card asked for several times
// is one, and one that fails or cannot be reached holds nothing back.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { reply } from '@workers-intelligence-commons/testing'
import { cardId } from '@workers-intelligence-commons/wica-client/api'
import { acquainted } from './fixtures/contacts.ts'
import { arrive } from './fixtures/signed-in.ts'
import {
  type Answer,
  everywhere,
  obedient,
  type Person,
  type World,
} from './fixtures/two-people.ts'

setDefaultTimeout(60_000)

const QUESTION = 'Shall we sell the car?'
const CARD = 'They agree on the garage.'
/** What an agent answers the question with, which nothing but its answer says. */
const answerOf = (agent: string) => `Opinion of ${agent}`

type Item = { readonly id: string; readonly kind: string; readonly text?: string }

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    let t: World
    let headers: Record<Person, Record<string, string>>
    /** Ada's three, and Bob's, which he lets her talk to. */
    let hers: string
    let second: string
    let third: string
    let bobs: string
    /** Every request of a seat to its model: the agent, and all it had before it. */
    let asked: { readonly agent: string; readonly card: boolean; readonly view: string }[]
    /** The agents whose model fails, and those that never write the card. */
    let failing: Set<string>
    let cardless: Set<string>

    const script = (request: ModelRequest) => {
      // What a tool gives back can hold the question again, and asks nothing.
      const heard = request.view.findLast((it) => 'kind' in it && it.kind !== 'reasoning')
      const last = heard?.kind === 'tool_result' ? '' : JSON.stringify(heard ?? '')
      const agent = request.conversationId.split(':').at(-1)?.split('~')[0] ?? ''
      const card = last.includes('Write the card of this Wiconseil')
      if (last.includes('CALL ') || (!card && !last.includes(QUESTION))) return obedient(request)
      asked.push({ agent, card, view: JSON.stringify(request.view) })
      if (failing.has(agent) || (card && cardless.has(agent))) return { error: 'The model failed.' }
      return reply(card ? CARD : answerOf(agent))
    }

    const as = async (
      person: Person,
      method: string,
      path: string,
      body?: unknown,
    ): Promise<Answer> => {
      const response = await t.fetch(
        new Request(`http://localhost${path}`, {
          method,
          headers: {
            ...headers[person],
            'content-type': 'application/json',
            origin: 'http://localhost',
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      )
      const text = await response.text()
      return { status: response.status, body: text === '' ? {} : JSON.parse(text) }
    }
    const does = async (person: Person, method: string, path: string, body?: unknown) => {
      const answer = await as(person, method, path, body)
      // What was asked and what came back show when it is refused.
      if (answer.status >= 300) expect([method, path, answer]).toEqual([])
      return answer.body
    }
    const starts = (agents: readonly string[], more: object = {}) =>
      does('ada', 'POST', '/api/wiconseils', { question: QUESTION, agents, ...more })
    const itemsOf = async (id: string) =>
      (await does('ada', 'GET', `/api/conversations/${id}/messages`)).items as Item[]
    const card = async (id: string) =>
      (await itemsOf(id)).filter((item) => item.id === cardId(id)).length
    const wiconseil = async (id: string) =>
      (await does('ada', 'GET', `/api/conversations/${id}`)).wiconseil
    const asksCard = (id: string) => as('ada', 'POST', `/api/wiconseils/${id}/card`)
    const cards = () => asked.filter((it) => it.card)
    const questions = () => asked.filter((it) => !it.card).map(({ agent }) => agent)

    beforeEach(async () => {
      asked = []
      failing = new Set()
      cardless = new Set()
      t = await compose(script)
      headers = {
        ada: await arrive(t.ports.auth, 'ada'),
        bob: await arrive(t.ports.auth, 'bob'),
        dora: await arrive(t.ports.auth, 'dora'),
      }
      const made = async (person: Person, name: string) =>
        (await does(person, 'POST', '/api/agents', { name })).id as string
      hers = t.agent
      second = await made('ada', 'Accounts')
      third = await made('ada', 'Travels')
      bobs = await made('bob', 'Gardener')
      await acquainted(t.ports, 'ada', 'bob')
      await does('bob', 'PUT', `/api/access/agent/${bobs}`, {
        with: { kind: 'person', id: 'ada' },
        level: 'use',
      })
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    test('each one answers without the answers of the others, and one card is then written from them all', async () => {
      const members = [second, bobs, hers]
      const { id } = (await starts(members)) as { id: string }
      await t.settle()
      expect(questions().toSorted()).toEqual(members.toSorted())
      for (const { agent, view } of asked.filter((it) => !it.card))
        for (const other of members.filter((it) => it !== agent))
          expect([agent, view.includes(answerOf(other))]).toEqual([agent, false])
      // The first chosen writes it, once it has what each one answered.
      expect(cards().map(({ agent }) => agent)).toEqual([second])
      for (const member of members) expect(cards()[0]!.view).toContain(answerOf(member))
      expect(await card(id)).toBe(1)
      expect(await wiconseil(id)).toMatchObject({ asked: { writer: second }, written: true })
      // Nothing else is said there: it asks one question.
      const more = await as('ada', 'POST', `/api/conversations/${id}/messages`, { text: 'And?' })
      expect(more.status).toBeGreaterThanOrEqual(400)
      const changed = await as('ada', 'PATCH', `/api/channels/${id}`, { add: [third] })
      expect(changed.status).toBeGreaterThanOrEqual(400)
    })

    test('no tool gives one of them what another answered, before the card or after', async () => {
      // Hers is the only one that has not answered: the card waits.
      failing.add(hers)
      const { id } = (await starts([second, bobs, hers])) as { id: string }
      await t.settle()
      expect(JSON.stringify(await itemsOf(id))).toContain(answerOf(second))
      expect(await card(id)).toBe(0)
      failing.clear()
      const seat = `${id}:${second}`
      const reads = async () => {
        const before = asked.length
        const calls: [string, object][] = [
          ...[id, seat].flatMap((conversation): [string, object][] => [
            ['read_messages', { conversation }],
            ['read_answer', { conversation, after: 0 }],
            ['read_conversation_details', { conversation }],
            ['read_conversation', { id: conversation }],
          ]),
          ['search_messages', { query: 'Opinion' }],
          ['search_conversations', { query: 'Opinion' }],
        ]
        for (const [tool, input] of calls) {
          await does('ada', 'POST', `/api/conversations/${hers}/messages`, {
            text: `CALL ${tool} ${JSON.stringify(input)}`,
          })
          await t.settle()
          const said = JSON.stringify(await itemsOf(hers))
          if (tool === 'read_messages' || tool === 'read_answer') {
            // It is refused, and not only empty.
            expect((await itemsOf(hers)).at(-1)?.text).toContain('Got: Forbidden')
          }
          expect([tool, input, said.includes(answerOf(second))]).toEqual([tool, input, false])
        }
        expect(asked).toHaveLength(before)
      }
      await reads()
      expect((await asksCard(id)).status).toBe(200)
      await t.settle()
      expect(await card(id)).toBe(1)
      await reads()
    })

    test('the one that started it reads it only once the card is there', async () => {
      failing.add(third)
      const has = async (tool: string, input: object) => {
        await does('ada', 'POST', `/api/conversations/${hers}/messages`, {
          text: `CALL ${tool} ${JSON.stringify(input)}`,
        })
        await t.settle()
        return (await itemsOf(hers)).map((item) => JSON.stringify(item)).at(-1) ?? ''
      }
      await t.ports.permissions.set({ kind: 'person', personId: 'ada' }, {}, 'yolo')
      const started = await has('start_wiconseil', { question: QUESTION, agents: [second, third] })
      const id = /"?id\\*":\\*"([^"\\]+)/u.exec(started)?.[1] ?? ''
      expect(await itemsOf(id)).not.toEqual([])
      expect(await has('read_messages', { conversation: id })).not.toContain(answerOf(second))
      failing.clear()
      expect((await asksCard(id)).status).toBe(200)
      await t.settle()
      expect(await card(id)).toBe(1)
      const read = await has('read_messages', { conversation: id })
      expect(read).toContain(answerOf(second))
      expect(read).toContain(CARD)
    })

    test('started several times under one identifier, it is one, and asks each one once', async () => {
      const start = () => starts([second, bobs], { action: 'start-of-the-car' })
      const together = await Promise.all([start(), start(), start()])
      await t.settle()
      const again = await start()
      await t.settle()
      expect(new Set([...together, again].map(({ id }) => id)).size).toBe(1)
      expect(questions().toSorted()).toEqual([second, bobs].toSorted())
      expect(cards()).toHaveLength(1)
      const id = again.id as string
      expect((await itemsOf(id)).filter(({ text }) => text === QUESTION)).toHaveLength(1)
      // Another start, or the same one by someone else, is another Wiconseil.
      expect((await starts([second, bobs], { action: 'another-start' })).id).not.toBe(id)
      const his = await as('bob', 'POST', '/api/wiconseils', {
        question: QUESTION,
        agents: [bobs, second],
        action: 'start-of-the-car',
      })
      expect(his.body.id).not.toBe(id)
    })

    test('the card asked for several times at once, or once it is there, is one card', async () => {
      failing.add(third)
      const { id } = (await starts([second, bobs, third])) as { id: string }
      await t.settle()
      expect(cards()).toEqual([])
      const all = await Promise.all([asksCard(id), asksCard(id), asksCard(id)])
      expect(all.map(({ status }) => status)).toEqual([200, 200, 200])
      await t.settle()
      expect((await asksCard(id)).status).toBe(200)
      await t.settle()
      expect(cards()).toHaveLength(1)
      expect(await card(id)).toBe(1)
    })

    test('one that fails holds the card back until someone asks, and the card says who is missing', async () => {
      failing.add(second)
      const { id } = (await starts([second, bobs, hers])) as { id: string }
      await t.settle()
      expect(await card(id)).toBe(0)
      expect((await asksCard(id)).status).toBe(200)
      await t.settle()
      // The next chosen of those who answered writes it.
      expect(cards().map(({ agent }) => agent)).toEqual([bobs])
      expect(cards()[0]!.view).toContain(
        'These did not answer, and the page already says so: “Accounts”.',
      )
      expect(await wiconseil(id)).toMatchObject({
        asked: { writer: bobs, of: expect.arrayContaining([bobs, hers]) },
        written: true,
      })
    })

    test('nobody answered: there is no card to write', async () => {
      for (const agent of [second, bobs]) failing.add(agent)
      const { id } = (await starts([second, bobs])) as { id: string }
      await t.settle()
      expect((await asksCard(id)).status).toBeGreaterThanOrEqual(400)
      await t.settle()
      expect(cards()).toEqual([])
    })

    test('once the only one that answered is gone, the refusal says so', async () => {
      for (const agent of [second, hers]) failing.add(agent)
      const { id } = (await starts([second, bobs, hers])) as { id: string }
      await t.settle()
      await does('bob', 'DELETE', `/api/access/agent/${bobs}`, {
        with: { kind: 'person', id: 'ada' },
      })
      await t.settle()
      const refused = JSON.stringify(await asksCard(id))
      expect(refused).toContain('no longer here')
      expect(refused).not.toContain('Nobody has answered')
      expect(refused).not.toContain('wait for')
      expect(cards()).toEqual([])
    })

    test('a writer that writes no card leaves its turn to the next one', async () => {
      cardless.add(second)
      const { id } = (await starts([second, bobs])) as { id: string }
      await t.settle()
      expect(await card(id)).toBe(0)
      expect((await asksCard(id)).status).toBe(200)
      await t.settle()
      expect(cards().map(({ agent }) => agent)).toEqual([second, bobs])
      expect(await card(id)).toBe(1)
    })

    for (const [how, leaves] of Object.entries({
      'its owner erases it': async () => {
        await does('bob', 'DELETE', `/api/conversations/${bobs}`)
        await does('bob', 'DELETE', `/api/trash/${bobs}`)
      },
      'its owner takes the access back': () =>
        does('bob', 'DELETE', `/api/access/agent/${bobs}`, { with: { kind: 'person', id: 'ada' } }),
    }))
      test(`the card is asked for by itself once the last awaited one is gone, as ${how}`, async () => {
        failing.add(bobs)
        const { id } = (await starts([second, bobs, hers])) as { id: string }
        await t.settle()
        expect(cards()).toEqual([])
        await leaves()
        await t.settle()
        expect(cards().map(({ agent }) => agent)).toEqual([second])
        expect(await card(id)).toBe(1)
      })

    if (composition.includes('apart'))
      test('a writer whose place does not answer may be writing, so no other one is asked', async () => {
        cardless.add(bobs)
        const { id } = (await starts([bobs, second])) as { id: string }
        await t.settle()
        expect(cards().map(({ agent }) => agent)).toEqual([bobs])
        t.apart?.failing((path) => (path.endsWith('/doing') ? 'lost' : undefined))
        expect((await asksCard(id)).status).toBe(200)
        await t.settle()
        expect(cards()).toHaveLength(1)
        // Once it answers that it does nothing, the next one is asked.
        t.apart?.failing(() => undefined)
        expect((await asksCard(id)).status).toBe(200)
        await t.settle()
        expect(cards().map(({ agent }) => agent)).toEqual([bobs, second])
        expect(await card(id)).toBe(1)
      })

    if (composition.includes('apart'))
      test('a writer whose place stays silent is waited for an hour, which the page can say', async () => {
        cardless.add(bobs)
        const { id } = (await starts([bobs, second])) as { id: string }
        await t.settle()
        const held = async () =>
          (await does('ada', 'GET', `/api/conversations/${id}/now`)).cardHeld === true
        expect(await held()).toBe(false)
        t.apart?.failing((path) => (path.endsWith('/doing') ? 'lost' : undefined))
        expect(await held()).toBe(true)
        await t.later(50)
        expect((await asksCard(id)).status).toBe(200)
        await t.settle()
        expect(cards()).toHaveLength(1)
        await t.later(11)
        expect(await held()).toBe(false)
        expect((await asksCard(id)).status).toBe(200)
        await t.settle()
        expect(cards().map(({ agent }) => agent)).toEqual([bobs, second])
        expect(await card(id)).toBe(1)
      })

    if (composition.includes('apart'))
      test('a silent writer that has left is waited for no more', async () => {
        cardless.add(bobs)
        const { id } = (await starts([bobs, second, hers])) as { id: string }
        await t.settle()
        t.apart?.failing((path) => (path.endsWith('/doing') ? 'lost' : undefined))
        await does('bob', 'DELETE', `/api/access/agent/${bobs}`, {
          with: { kind: 'person', id: 'ada' },
        })
        await t.settle()
        const { members } = await does('ada', 'GET', `/api/conversations/${id}`)
        expect(members).not.toContain(bobs)
        expect(await does('ada', 'GET', `/api/conversations/${id}/now`)).not.toHaveProperty(
          'cardHeld',
        )
      })

    if (composition.includes('apart'))
      test('a writer whose place never took the request leaves its turn, even while it is silent', async () => {
        t.apart?.failing((path) =>
          path.endsWith('/hand') && questions().length > 1 ? 'lost' : undefined,
        )
        const { id } = (await starts([bobs, second])) as { id: string }
        await t.settle()
        t.apart?.failing((path) => (/\/(?:hand|doing)$/u.test(path) ? 'lost' : undefined))
        expect((await asksCard(id)).status).toBe(200)
        await t.settle()
        expect(cards()).toEqual([])
        for (let n = 0; n < 40; n++) await t.later(5)
        expect((await asksCard(id)).status).toBe(200)
        await t.settle()
        expect(cards().map(({ agent }) => agent)).toEqual([second])
        expect(await card(id)).toBe(1)
      })

    if (composition.includes('apart'))
      test('one that cannot be reached is given up, and the card is then written without it', async () => {
        t.apart?.failing((path) => (path.endsWith('/hand') ? 'lost' : undefined))
        const { id } = (await starts([second, bobs, hers])) as { id: string }
        await t.settle()
        expect(await card(id)).toBe(0)
        for (let n = 0; n < 40 && (await card(id)) === 0; n++) await t.later(5)
        expect(await card(id)).toBe(1)
        expect(cards()).toHaveLength(1)
        expect(cards()[0]!.view).toContain('the page already says so: “Gardener”.')
        expect(JSON.stringify(await itemsOf(id))).toContain('could not be reached')
      })
  })
