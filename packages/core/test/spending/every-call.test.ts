// Every call that is paid for writes its row before it leaves (ADR 0088): whatever Wica asks of a
// provider here, over the real database, a row waits for it. A new use of a provider is one of
// `USES`, and is tried here before this passes.

import { afterEach, beforeAll, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { recording } from '../voice/recording.ts'
import { USES } from '../../src/spending/port.ts'
import { rowsFrom } from '../../src/storage.ts'
import {
  callsTool,
  HOUSE,
  PRICED,
  SEARCH,
  spendingWorlds,
  type SpendingWorld,
  warmUp,
  WARM_UP_MS,
} from '../fixtures/spending-world.ts'

beforeAll(warmUp, WARM_UP_MS)

let t: SpendingWorld
afterEach(() => t.close())

const ok = async (method: string, path: string, body?: unknown) => {
  const answer = await t.as('ada', method, path, body)
  if (answer.status >= 300) throw new Error(`${method} ${path}: ${JSON.stringify(answer)}`)
  return answer.body as never
}

for (const [name, world] of Object.entries(spendingWorlds))
  test(`${name}: no paid call leaves without its row`, async () => {
    t = await world({
      settings: {
        model: { baseUrl: HOUSE, model: 'house' } as never,
        search: { baseUrl: SEARCH, model: 'meaning' },
      },
    })
    let held = 0
    const uncounted: string[] = []
    t.net.before = async ({ url }) => {
      const [row] = await rowsFrom<{ rows: number | string; under: number | string }>(
        t.db,
        sql`select count(*) as rows, sum(case when state = 'held' then 1 else 0 end) as under
          from spendings`,
      )
      // One row more than before this call, which is still under way.
      if (Number(row!.rows) <= held || Number(row!.under) < 1) uncounted.push(url)
      held++
    }
    const say = async (to: string, model?: string) => {
      await ok('POST', `/api/conversations/${to}/messages`, {
        text: 'Hello.',
        ...(model === undefined ? {} : { model }),
      })
      await t.settle()
    }
    await ok('PUT', '/api/models/access/person/openai/key', { key: 'sk-of-ada' })
    t.net.answer = () =>
      t.net.calls.length === 1 ? callsTool('search_history', { query: 'tea' }) : undefined
    await say(t.agent, PRICED)
    await say(t.agent, 'wica/house')
    const question: { id: string } = await ok('POST', '/api/conversations', { text: 'Why?' })
    await say(question.id)
    const setup: { conversation: { id: string } } = await ok('POST', '/api/setup/conversation')
    await say(setup.conversation.id)
    const newcomer: { conversation: { id: string } } = await ok(
      'POST',
      '/api/agents/new/conversation',
    )
    await say(newcomer.conversation.id)
    await ok('POST', '/api/admin/instance/settings/check/search')
    await ok('PUT', '/api/models/access/person/mistral/key', { key: 'sk-of-ada' })
    await t.sends('ada', '/api/voice/dictation', recording(1), 'audio/wav')
    await t.settle()

    expect(uncounted).toEqual([])
    const rows = await rowsFrom<{ used_for: string; model: string }>(
      t.db,
      sql`select used_for, model from spendings`,
    )
    expect(rows).toHaveLength(t.net.calls.length)
    expect([...new Set(rows.map(({ used_for }) => used_for))].toSorted()).toEqual(
      [...USES].toSorted(),
    )
  })
