// What a call costs that ended without saying so (ADR 0088): nothing only when its provider refused it
// or never had it, and otherwise never less than what it may have cost.

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { NANO } from '../../src/spending/port.ts'
import { rowsFrom } from '../../src/storage.ts'
import { json } from '../models/fake-net.ts'
import { PRICED, READ, spendingWorlds, type SpendingWorld } from '../fixtures/spending-world.ts'

/** The longest reply of the model, at $5 a million tokens. */
const LONGEST = 128_000 * 5e-6

let t: SpendingWorld
beforeEach(async () => {
  t = await spendingWorlds['one server on SQLite']({})
  await ok('PUT', '/api/models/access/person/openai/key', { key: 'sk-of-ada' })
})
afterEach(() => t.close())

const ok = async (method: string, path: string, body: unknown) => {
  const answer = await t.as('ada', method, path, body)
  if (answer.status >= 300) throw new Error(`${path}: ${JSON.stringify(answer)}`)
}
const say = async (text = 'Hello.') => {
  await ok('POST', `/api/conversations/${t.agent}/messages`, { text, model: PRICED })
  await t.settle()
}
const rows = async () =>
  (
    await rowsFrom<{ amount: number; state: string; input: number; output: number }>(
      t.db,
      sql`select amount, state, input, output from spendings order by at`,
    )
  ).map((row) => ({ ...row, amount: row.amount / NANO }))

const failing = (code: string) => {
  throw Object.assign(new TypeError('fetch failed'), {
    cause: Object.assign(new Error(), { code }),
  })
}
/** A reply that stops after these events, as when the network does. */
const cutAfter = (...events: object[]) =>
  new Response(events.map((it) => `data: ${JSON.stringify(it)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  })
/** Answers the first call so, and the others as usual. */
const first = (answer: () => Response) => {
  t.net.answer = () => (t.net.calls.length === 1 ? answer() : undefined)
}
const CREATED = { type: 'response.created', response: { reasoning: { effort: null }, tools: [] } }
const TEXT = { type: 'response.output_text.delta', delta: 'Once upon a time' }

describe('leaves no row', () => {
  test('a call refused for good', async () => {
    first(() => json({ error: { message: 'Incorrect API key provided.' } }, 401))
    await say()
    expect(t.net.calls).toHaveLength(1)
    expect(await rows()).toEqual([])
  })
  for (const [how, answer] of [
    ['refused for now', () => json({ error: { message: 'Slow down.' } }, 429)],
    ['of a connection that was never made', () => failing('ECONNREFUSED')],
  ] as const)
    test(`a call ${how}, which is made again with a row of its own`, async () => {
      first(answer)
      await say()
      expect(t.net.calls).toHaveLength(2)
      expect(await rows()).toMatchObject([{ state: 'settled' }])
    })
})

describe('is counted at the most it may have cost, and is not made again by itself', () => {
  for (const [how, answer] of [
    ['a connection that broke once the request had left', () => failing('ECONNRESET')],
    ['a provider that did not answer in time', () => json({}, 504)],
    ['a reply cut before its first word', () => cutAfter(CREATED)],
    [
      'a reply cut while the model thinks',
      () => cutAfter(CREATED, { type: 'response.output_item.added', item: { type: 'reasoning' } }),
    ],
    [
      'a reply cut after a hidden thought',
      () =>
        cutAfter(CREATED, { type: 'response.output_item.done', item: { type: 'reasoning' } }, TEXT),
    ],
    [
      'a reply cut while it calls a tool',
      () => cutAfter(TEXT, { type: 'response.output_item.added', item: { type: 'function_call' } }),
    ],
  ] as const)
    test(how, async () => {
      first(answer)
      await say()
      expect(t.net.calls).toHaveLength(1)
      const [row, ...others] = await rows()
      expect(others).toEqual([])
      expect(row).toMatchObject({ state: 'estimate' })
      expect(row!.amount).toBeGreaterThan(LONGEST)
    })
})

test('a reply cut in the middle of its words is counted by them, and by what the last call read', async () => {
  await say()
  t.net.answer = () => cutAfter(CREATED, TEXT)
  await say('Go on.')
  const [, row] = await rows()
  expect(row).toMatchObject({ state: 'estimate' })
  // Never less than what was read before, and little more.
  expect(row!.input).toBeGreaterThan(READ)
  expect(row!.input).toBeLessThan(READ + 3_000)
  expect(row!.output).toBeGreaterThanOrEqual('Once upon a time'.length)
  expect(row!.output).toBeLessThan(1_000)
})
