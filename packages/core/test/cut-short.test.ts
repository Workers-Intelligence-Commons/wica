// What a failure of the storage or a stop leaves half done in a channel or a Wiconseil on one server
// (ADR 0082, 0107): the next Wica over the same storage goes on with it, and says nothing twice.

import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { type Whole, whole } from './fixtures/whole-wica.ts'

setDefaultTimeout(60_000)

type Fails = NonNullable<NonNullable<Parameters<typeof whole>[0]>['fails']>

const value = <A>(result: { ok: true; value: A } | { ok: false }) => {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result.value
}

for (const on of ['sqlite', 'postgres'] as const)
  describe(`one server on ${on}`, () => {
    let t: Whole
    let fails: Fails
    let asked: string[]

    beforeEach(async () => {
      fails = () => false
      asked = []
      t = await whole({
        on,
        fails: (what) => fails(what),
        script: ({ view, conversationId }) => {
          const isCard = JSON.stringify(view.at(-1)).includes('Write the card of this Wiconseil')
          asked.push(`${isCard ? 'card' : 'answer'} of ${conversationId}`)
          return reply(isCard ? 'They agree.' : 'Sell it.')
        },
      })
    })
    afterEach(async () => {
      await t.settle()
      await t.close()
    })

    const said = async (id: string) =>
      (await t.itemsOf(id)).flatMap((item) =>
        item.kind === 'message' || item.kind === 'agent_message'
          ? [item.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')]
          : [],
      )
    /** The storage answers again, and a Wica that knows nothing of before starts over it, later. */
    const restarted = async (minutes: number) => {
      fails = () => false
      const next = t.started()
      t.later(minutes)
      for (let n = 0; n < 3; n++) {
        value(await next.agents.tick())
        await t.settle()
        t.later(1)
      }
    }
    const channelOf = async () => {
      const { id } = value(
        await t.wica.agents.createChannel('ada', { name: 'Garden', members: [t.agent, t.other] }),
      )
      await t.settle()
      return id
    }
    const wiconseil = async () => {
      const { id } = value(
        await t.wica.agents.startWiconseil('ada', {
          parts: [{ type: 'text', text: 'Sell the car?' }],
          members: [t.agent, t.other],
        }),
      )
      await t.settle()
      return id
    }

    for (const minutes of [1, 120])
      test(`an answer its channel did not take is posted once, ${minutes} minutes later`, async () => {
        const id = await channelOf()
        const question = [{ type: 'text', text: '@Papers, shall we?' }] as const
        // The question goes in, and nothing after it.
        fails = (what) => 'appends' in what && what.appends === id && asked.length > 0
        value(await t.wica.agents.send('ada', id, [...question]))
        await t.settle()
        expect(await said(id)).toEqual(['@Papers, shall we?'])
        await restarted(minutes)
        expect(await said(id)).toEqual(['@Papers, shall we?', 'Sell it.'])
        expect(asked).toHaveLength(1)
      })

    test('an answer its channel did not take is not posted under a message changed since', async () => {
      const id = await channelOf()
      fails = (what) => 'appends' in what && what.appends === id && asked.length > 0
      value(await t.wica.agents.send('ada', id, [{ type: 'text', text: '@Papers, shall we?' }]))
      await t.settle()
      fails = () => false
      const first = (await t.itemsOf(id)).find((item) => item.kind === 'message')
      value(
        await t.wica.agents.rewrite('ada', id, {
          itemId: first?.id ?? '',
          parts: [{ type: 'text', text: '@Papers, shall we rent?' }],
        }),
      )
      await t.settle()
      await restarted(5)
      expect(await said(`${id}~1`)).toEqual(['@Papers, shall we rent?', 'Sell it.'])
      expect(asked).toHaveLength(2)
    })

    test('an answer its channel did not take is not posted once someone stopped the channel', async () => {
      const id = await channelOf()
      fails = (what) => 'appends' in what && what.appends === id && asked.length > 0
      value(await t.wica.agents.send('ada', id, [{ type: 'text', text: '@Papers, shall we?' }]))
      await t.settle()
      fails = () => false
      value(await t.wica.agents.interrupt('ada', id))
      await t.settle()
      await restarted(5)
      expect(await said(id)).toEqual(['@Papers, shall we?'])
    })

    test('a question no agent was handed is asked once', async () => {
      fails = (what) => 'queues' in what && what.queues.input.type !== 'context'
      const id = await wiconseil()
      expect(asked).toEqual([])
      await restarted(120)
      expect(asked.toSorted().map((it) => it.split(' ')[0])).toEqual(['answer', 'answer', 'card'])
      expect(await said(id)).toEqual(['Sell the car?', 'Sell it.', 'Sell it.', 'They agree.'])
    })

    test('a card its channel did not take is not paid for again when the person asks for it', async () => {
      const written = () => asked.some((it) => it.startsWith('card'))
      fails = (what) => 'appends' in what && !what.appends.includes(':') && written()
      const id = await wiconseil()
      expect(await said(id)).toHaveLength(3)
      fails = () => false
      value(await t.wica.agents.writeCard('ada', id))
      await t.settle()
      await restarted(5)
      expect(await said(id)).toEqual(['Sell the car?', 'Sell it.', 'Sell it.', 'They agree.'])
      expect(asked.filter((it) => it.startsWith('card'))).toHaveLength(1)
    })

    test('a card nobody was handed the request of is written once', async () => {
      fails = (what) => 'queues' in what && what.queues.key?.includes('card-asked') === true
      const id = await wiconseil()
      expect(await said(id)).toHaveLength(3)
      await restarted(120)
      expect(await said(id)).toEqual(['Sell the car?', 'Sell it.', 'Sell it.', 'They agree.'])
      expect(asked.filter((it) => it.startsWith('card'))).toHaveLength(1)
    })
  })
