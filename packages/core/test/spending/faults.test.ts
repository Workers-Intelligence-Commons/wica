// What Wica counts as spent (ADR 0088), over each way it is deployed, with invented providers.

import { afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { responsesText } from '../models/fake-net.ts'
import {
  callsTool,
  HOUSE,
  PRICED,
  PRICED_COST,
  SEARCH,
  spendingWorlds,
  type SpendingWorld,
  WAYS,
  type WorldOptions,
  warmUp,
  WARM_UP_MS,
} from '../fixtures/spending-world.ts'

beforeAll(warmUp, WARM_UP_MS)

type Read = {
  readonly spent: number
  readonly unknown?: number
  readonly keys?: readonly {
    readonly provider: { readonly id: string }
    readonly spent: number
    readonly models: readonly { readonly model: string; readonly spent: number }[]
    readonly days: readonly { readonly day: string; readonly spent: number }[]
  }[]
}

for (const [composition, compose] of Object.entries(spendingWorlds))
  describe(composition, () => {
    let t: SpendingWorld
    const open = async (options: WorldOptions = {}) => void (t = await compose(options))
    afterEach(() => t.close())

    const ok = async (person: string, method: string, path: string, body?: unknown) => {
      const answer = await t.as(person, method, path, body)
      if (answer.status >= 300) throw new Error(`${path}: ${JSON.stringify(answer)}`)
      return answer.body as never
    }
    const connect = (person = 'ada') =>
      ok(person, 'PUT', '/api/models/access/person/openai/key', { key: 'sk-of-ada' })
    const say = async (text = 'Hello.', model: string = PRICED, to = t.agent) => {
      await ok('ada', 'POST', `/api/conversations/${to}/messages`, { text, model })
      await t.settle()
    }
    const spending = (query = ''): Promise<Read> => ok('ada', 'GET', `/api/me/spending${query}`)
    const models = () => t.net.calls.filter(({ url }) => !url.endsWith('/embeddings'))

    test('a Wica on one’s own computer counts what is spent', async () => {
      await open({ local: true })
      await connect()
      await say()
      expect(models()).toHaveLength(1)
      expect((await spending()).spent).toBeCloseTo(PRICED_COST, 9)
    })

    test('each key, each model and each day is told apart', async () => {
      await open()
      await connect()
      await say()
      const { keys } = await spending()
      expect(keys).toMatchObject([
        {
          provider: { id: 'openai' },
          models: [{ model: PRICED }],
          days: [{ day: new Date().toISOString().slice(0, 10) }],
        },
      ])
    })

    test('what a person pays with their own key counts in no limit of the instance', async () => {
      await open()
      await connect()
      await ok('ada', 'PUT', '/api/admin/people/ada/cap', {
        cap: { kind: 'amount', amount: 0.001 },
      })
      await say()
      await say('Again.')
      expect(models()).toHaveLength(2)
    })

    test('a subscription is no money spent', async () => {
      await open({ settings: { providers: { ...WAYS, ways: ['opencode-go'] } } })
      await ok('ada', 'PUT', '/api/models/access/person/opencode-go/key', { key: 'go-key' })
      await say('Hello.', 'opencode-go/gpt-6-luna')
      expect(models()).toHaveLength(1)
      expect((await spending()).spent).toBe(0)
    })

    test('a model without a price is counted at no invented one', async () => {
      await open({ settings: { model: { baseUrl: HOUSE, model: 'house' } as never } })
      await say('Hello.', 'wica/house')
      expect(models()).toHaveLength(1)
      const read = await ok('ada', 'GET', '/api/admin/instance/limits')
      expect(read).toMatchObject({ instance: { spent: 0 } })
    })

    test('a search by meaning is counted too', async () => {
      await open({ settings: { search: { baseUrl: SEARCH, model: 'meaning' } } })
      await connect()
      t.net.answer = () =>
        models().length === 1 ? callsTool('search_history', { query: 'tea' }) : undefined
      await say('What did I say of tea?')
      expect(t.net.calls.filter(({ url }) => url === `${SEARCH}/embeddings`)).toHaveLength(1)
      const read = (await ok('ada', 'GET', '/api/me/spending?owner=instance')) as Read
      expect(read.keys).toMatchObject([{ provider: { id: 'search' } }])
    })

    test('several calls at once never pass a limit together', async () => {
      const prices = { input: 1, output: 5, cacheRead: 1, cacheWrite: 1 }
      await open({ settings: { model: { baseUrl: HOUSE, model: 'house', prices } } })
      // Enough for one reply and no more, whatever is asked at the same instant.
      const amount = 0.4
      await ok('ada', 'PUT', '/api/admin/people/ada/cap', { cap: { kind: 'amount', amount } })
      const rooms = await Promise.all(
        Array.from({ length: 8 }, async (_, n) => {
          const made: { id: string } = await ok('ada', 'POST', '/api/agents', { name: `Room ${n}` })
          return made.id
        }),
      )
      // Each reply is as long as the call allowed it to be.
      t.net.answer = (body) =>
        responsesText('Hello.', {
          input_tokens: 0,
          output_tokens: Number(body.max_output_tokens ?? 128_000),
        })
      const all: Promise<unknown>[] = rooms.map((id) =>
        ok('ada', 'POST', `/api/conversations/${id}/messages`, {
          text: 'Hi.',
          model: 'wica/house',
        }),
      )
      await Promise.all(all)
      await t.settle()
      const written = models().map(({ body }) => Number(body.max_output_tokens ?? 128_000))
      expect(written.length).toBeGreaterThan(0)
      expect(written.reduce((sum, it) => sum + it * 5e-6, 0)).toBeLessThanOrEqual(amount)
    })
  })
