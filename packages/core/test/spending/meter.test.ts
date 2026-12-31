import { expect, test } from 'bun:test'
import type { ModelEvent, ModelPort, ModelRequest } from '@workers-intelligence-commons/harness'
import { ModelFailed } from '@workers-intelligence-commons/harness'
import { Effect, Stream } from 'effect'
import { bankStore } from '../../src/banks/adapters/store.ts'
import { knowing } from '../../src/known-rows.ts'
import { type Guard, NANO, nano, type Taken } from '../../src/spending/port.ts'
import { metered } from '../fixtures/metered.ts'
import { databases } from '../storage.ts'

const ADA = { kind: 'person', personId: 'ada' } as const
const REQUEST: ModelRequest = {
  conversationId: 'c1',
  instructions: '',
  tools: [],
  view: [],
  toolSearch: false,
}
const USED: ModelEvent = {
  type: 'usage',
  usage: { input: 1_000, output: 500, cacheRead: 10_000, cacheWrite: 0 },
}
/** 1,000 at $2, 500 at $10 and 10,000 at $0.2, for a million each. */
const COST = nano(0.009)

const answering = (...events: ModelEvent[]) => {
  const model = {
    calls: 0,
    longest: undefined as number | undefined,
    contextSize: 100_000,
    reasoningLevels: [],
    stream: () => {
      model.calls++
      return Stream.fromIterable(events)
    },
  }
  return model
}
const run = (model: ModelPort, request = REQUEST) =>
  Effect.runPromise(Stream.runCollect(model.stream(request)))
const refused = (model: ModelPort) =>
  Effect.runPromise(Effect.flip(Stream.runCollect(model.stream(REQUEST))))

const limit = (dollars: number): Guard => ({
  scope: { payer: ADA },
  since: new Date(0),
  limit: nano(dollars),
})

async function open(options: Parameters<typeof metered>[1] = {}) {
  const { db, close } = await databases.sqlite()
  const t = metered(await knowing(db, { rooms: { a1: 'ada' } }), options)
  const spent = async () => {
    const found = await t.store.taken([{ scope: { payer: ADA }, since: new Date(0) }], new Date())
    if (!found.ok) throw new Error('unread')
    const [all] = found.value as [Taken]
    return all.spent + all.held
  }
  return { ...t, db, spent, close }
}

test('a call is counted at what its provider says it used', async () => {
  const t = await open()
  expect(await run(t.through(answering({ type: 'text_delta', text: 'Hi' }, USED)))).toHaveLength(2)
  expect(await t.spent()).toBe(COST)
  await t.close()
})

test('a call that could pass the limit is made with a shorter reply, and one with no room is not made', async () => {
  let left = 0.05
  const t = await open({ guards: () => [limit(left)] })
  const model = answering(USED)
  const asked: (number | undefined)[] = []
  const through = t.through((_line, longest) => {
    asked.push(longest)
    return model
  })
  asked.length = 0
  await run(through)
  // Five cents, less what the request may cost to read, at $10 a million tokens.
  expect(asked[0]).toBeGreaterThan(2_000)
  expect(asked[0]).toBeLessThanOrEqual(5_000)
  left = 0.01
  expect(await refused(through)).toMatchObject({ code: 'quota_exceeded', retryable: false })
  expect(model.calls).toBe(1)
  expect(await t.spent()).toBe(COST)
  await t.close()
})

test('calls made at once never hold more than the limit', async () => {
  const t = await open({ guards: () => [limit(0.1)] })
  const most: number[] = []
  const slow: ModelPort = {
    ...answering(),
    stream: () =>
      Stream.unwrap(
        Effect.promise(async () => {
          const held = await t.spent()
          if (typeof held === 'number') most.push(held)
          await Bun.sleep(5)
          return Stream.fromIterable([USED])
        }),
      ),
  }
  await Promise.allSettled(Array.from({ length: 30 }, () => run(t.through(slow))))
  expect(most.length).toBeGreaterThan(0)
  expect(Math.max(...most)).toBeLessThanOrEqual(0.1 * NANO)
  expect(await t.spent()).toBeLessThanOrEqual(0.1 * NANO)
  await t.close()
})

test('a call the provider refused costs nothing, and one that broke off is counted', async () => {
  const t = await open({ guards: () => [limit(1)] })
  const down = new ModelFailed({ message: 'down', status: 503, retryable: true })
  await refused(t.through({ ...answering(), stream: () => Stream.fail(down) }))
  expect(await t.spent()).toBe(0)
  const broken: ModelPort = {
    ...answering(),
    stream: () =>
      Stream.concat(
        Stream.fromIterable<ModelEvent>([{ type: 'text_delta', text: 'Once upon' }]),
        Stream.fail(down),
      ),
  }
  await refused(t.through(broken))
  // Nobody said what it cost, so its whole place stays taken, never less than it could cost.
  const once = await t.spent()
  expect(once).toBeGreaterThan(nano(0.3))
  await refused(
    t.through({
      ...answering(),
      stream: () => Stream.concat(Stream.fromIterable([USED]), Stream.fail(down)),
    }),
  )
  expect(await t.spent()).toBe(Number(once) + COST)
  await t.close()
})

test('a call that only the places of others leave no room for waits, then says so, and asks nobody', async () => {
  let asks = 0
  const t = await open({ bankSpent: async () => void asks++ })
  await bankStore(t.db).make({
    id: 'b1',
    personId: 'ada',
    name: 'Friends',
    provider: 'openai',
    amount: nano(0.05),
    perPerson: null,
    step: nano(0.05),
    createdAt: new Date(),
  })
  const [began, ends] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  const slow: ModelPort = {
    ...answering(),
    stream: () =>
      Stream.unwrap(
        Effect.promise(async () => {
          began.resolve()
          await ends.promise
          return Stream.fromIterable([USED])
        }),
      ),
  }
  const first = run(t.through(slow, { bankId: 'b1' }))
  await began.promise
  const second = t.through(answering(USED), { bankId: 'b1' })
  expect(await refused(second)).toMatchObject({ code: 'bank_busy', retryable: true })
  expect(asks).toBe(0)
  ends.resolve()
  await first
  await run(second)
  expect(asks).toBe(0)
  // What is really spent leaves too little: now its owner is asked.
  for (let i = 0; i < 3; i++) await run(second).catch(() => undefined)
  expect(await refused(second)).toMatchObject({ code: 'bank_empty', retryable: false })
  expect(asks).toBeGreaterThan(0)
  await t.close()
})

test('a model without a price passes without a limit, and is refused with who can give it under one', async () => {
  let guards: Guard[] = []
  const t = await open({ guards: () => guards })
  const model = answering(USED)
  const unknown = t.through(model, { prices: null })
  await run(unknown)
  expect(await t.spent()).toBe(0)
  guards = [limit(100)]
  expect(await refused(unknown)).toMatchObject({
    code: 'price_unknown',
    message: expect.stringContaining('Ada can.'),
  })
  // A price of nothing is a price, even when nothing is left.
  guards = [limit(0)]
  const free = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
  await run(t.through(model, { prices: free }))
  expect(model.calls).toBe(2)
  await t.close()
})

test('a subscription is never held to a limit of money', async () => {
  const t = await open({ guards: () => [limit(0)] })
  await run(t.through(answering(USED), { subscription: true }))
  expect(await t.spent()).toBe(0)
  await t.close()
})
