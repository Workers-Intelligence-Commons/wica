// ADR 0057 and 0061: a place where an agent talks holds one thread of conversations. After a
// silence the agent falls asleep, and what wakes it begins a new conversation; editing a message
// keeps the earlier version as a branch; editing one of an earlier conversation begins a new
// conversation at the end of the thread. The clock is the fixture's, moved by the test.

import { describe, expect, test } from 'bun:test'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { SLEEP_AFTER_MS } from '@workers-intelligence-commons/wica-client/api'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { agentsFixture, texts } from './fixture.ts'

const say = (text: string) => [{ type: 'text' as const, text }]

const lastText = (request: ModelRequest) => {
  const last = request.view.at(-1)
  if (!last || !('parts' in last)) return ''
  return last.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
}

/** Everything the model read in a request, as one text. */
const read = (request: ModelRequest | undefined) => JSON.stringify(request?.view ?? [])

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

const failure = (result: { ok: true } | { ok: false; failure: unknown }) =>
  result.ok ? null : result.failure

const MINUTE = 60_000

/** An agent that answers what it was told, after one exchange about the greenhouse. */
async function talked() {
  const fx = await agentsFixture({ script: (request) => reply(`about: ${lastText(request)}`) })
  const agent = value(await fx.agents.create('ada', { name: 'Garden' }))
  value(await fx.agents.send('ada', agent.id, say('the greenhouse receipts')))
  await fx.settle()
  return { fx, agent }
}

describe('after a silence', () => {
  test('the next message begins a new conversation in the same thread', async () => {
    const { fx, agent } = await talked()
    value(await fx.store.setMemory(agent.id, 'Ada sows tomatoes in February.'))
    fx.clock.advance(SLEEP_AFTER_MS)
    value(await fx.agents.send('ada', agent.id, say('too cold to sow?')))
    await fx.settle()
    const after = value(await fx.agents.get('ada', agent.id))
    expect(after).toMatchObject({ rewrites: 1, branch: 1, earlier: [0], branches: [] })
    // The earlier conversation stays as it ended, and the new one holds only what was said since.
    expect(texts(await fx.journalItems(agent.id))).toEqual([
      'person: the greenhouse receipts',
      'assistant: about: the greenhouse receipts',
    ])
    expect(texts(await fx.items(agent.id))).toEqual([
      'person: too cold to sow?',
      'assistant: about: too cold to sow?',
    ])
    // The agent starts it with its general note and knows where the earlier one is.
    const request = fx.model.requests.at(-1)
    expect(read(request)).not.toContain('the greenhouse receipts')
    expect(read(request)).toContain('Ada sows tomatoes in February.')
    expect(read(request)).toContain('one earlier conversation')
    expect(read(request)).toContain('read_history')
    // The person's other clients learn of the thread from the index.
    const index = value(await fx.log.snapshot(indexStream('ada')))
    expect(index.entries[0]?.value).toMatchObject({ journal: `${agent.id}~1`, earlier: [agent.id] })
    await fx.close()
  })

  test('a message just before the silence ends stays in the same conversation', async () => {
    const { fx, agent } = await talked()
    fx.clock.advance(SLEEP_AFTER_MS - MINUTE)
    value(await fx.agents.send('ada', agent.id, say('and the peppers?')))
    await fx.settle()
    expect(value(await fx.agents.get('ada', agent.id))).toMatchObject({ rewrites: 0, earlier: [] })
    expect(texts(await fx.items(agent.id))).toHaveLength(4)
    await fx.close()
  })

  test('a timer that fires after the silence begins a new conversation too', async () => {
    const { fx, agent } = await talked()
    value(
      await fx.agents.setTimer('ada', agent.id, { note: 'water the plants', inMinutes: 7 * 60 }),
    )
    fx.clock.advance(7 * 60 * MINUTE)
    value(await fx.agents.tick())
    await fx.settle()
    expect(value(await fx.agents.get('ada', agent.id))).toMatchObject({ earlier: [0], branch: 1 })
    expect(texts(await fx.items(agent.id)).at(-1)).toContain('water the plants')
    await fx.close()
  })

  test('the agent does not fall asleep while a question waits for the person', async () => {
    const fx = await agentsFixture({
      script: (request, n) =>
        n === 0
          ? callTool('q1', 'ask_user', { kind: 'text', question: 'Which greenhouse?' })
          : reply(`about: ${lastText(request)}`),
    })
    const agent = value(await fx.agents.create('ada', { name: 'Garden' }))
    value(await fx.agents.send('ada', agent.id, say('sort the receipts')))
    await fx.settle()
    fx.clock.advance(2 * SLEEP_AFTER_MS)
    value(await fx.agents.send('ada', agent.id, say('the small one')))
    await fx.settle()
    expect(value(await fx.agents.get('ada', agent.id))).toMatchObject({ rewrites: 0, earlier: [] })
    await fx.close()
  })

  test('the agent finds and reads what was said in an earlier conversation', async () => {
    const fx = await agentsFixture({
      script: (request, n) => {
        if (n === 1) return callTool('s1', 'search_history', { query: 'receipts' })
        if (n === 2) return callTool('r1', 'read_history', { conversation: 1 })
        if (n === 3) return reply('read')
        return reply(`about: ${lastText(request)}`)
      },
    })
    const agent = value(await fx.agents.create('ada', { name: 'Garden' }))
    value(await fx.agents.send('ada', agent.id, say('the greenhouse receipts')))
    await fx.settle()
    fx.clock.advance(SLEEP_AFTER_MS)
    value(await fx.agents.send('ada', agent.id, say('what did I ask before?')))
    await fx.settle()
    const outputs = (await fx.items(agent.id)).flatMap((i) =>
      i.kind === 'tool_result' ? [JSON.stringify(i.output)] : [],
    )
    expect(outputs[0]).toContain('conversation 1')
    expect(outputs[0]).toContain('the greenhouse receipts')
    expect(outputs[1]).toContain('Conversation 1 of 2')
    expect(outputs[1]).toContain('Person: the greenhouse receipts')
    await fx.close()
  })
})

describe('a paused agent', () => {
  test('keeps what it receives until it is resumed', async () => {
    const { fx, agent } = await talked()
    value(await fx.agents.setStopped('ada', agent.id, true))
    await fx.settle()
    value(await fx.agents.send('ada', agent.id, say('are you there?')))
    await fx.settle()
    expect(texts(await fx.items(agent.id))).toHaveLength(2)
    value(await fx.agents.setStopped('ada', agent.id, false))
    await fx.settle()
    expect(texts(await fx.items(agent.id)).slice(2)).toEqual([
      'person: are you there?',
      'assistant: about: are you there?',
    ])
    await fx.close()
  })
})

/** Two exchanges, then the second message edited. */
async function edited() {
  const { fx, agent } = await talked()
  value(await fx.agents.send('ada', agent.id, say('and the peppers?')))
  await fx.settle()
  const second = (await fx.items(agent.id)).filter((i) => i.kind === 'message')[1]
  value(
    await fx.agents.rewrite('ada', agent.id, {
      itemId: second?.id ?? '',
      parts: say('and the chillies?'),
    }),
  )
  await fx.settle()
  return { fx, agent }
}

describe('branches', () => {
  test('an edit keeps the earlier version as a branch of the same conversation', async () => {
    const { fx, agent } = await edited()
    expect(value(await fx.agents.get('ada', agent.id))).toMatchObject({
      id: agent.id,
      title: 'Garden',
      branch: 1,
      branches: [{ journal: 1, parent: 0, at: 1 }],
      earlier: [],
    })
    expect(texts(await fx.items(agent.id)).slice(2)).toEqual([
      'person: and the chillies?',
      'assistant: about: and the chillies?',
    ])
    expect(texts(await fx.journalItems(agent.id)).slice(2)).toEqual([
      'person: and the peppers?',
      'assistant: about: and the peppers?',
    ])
    await fx.close()
  })

  test('a reply made again is one more version of the same message', async () => {
    const { fx, agent } = await edited()
    const answer = (await fx.items(agent.id)).findLast((i) => i.kind === 'text')
    value(await fx.agents.rewrite('ada', agent.id, { itemId: answer?.id ?? '' }))
    await fx.settle()
    expect(value(await fx.agents.get('ada', agent.id)).branches).toEqual([
      { journal: 1, parent: 0, at: 1 },
      { journal: 2, parent: 1, at: 1 },
    ])
    await fx.close()
  })

  test('the agent continues the branch the person switches to', async () => {
    const { fx, agent } = await edited()
    value(await fx.agents.chooseBranch('ada', agent.id, 0))
    value(await fx.agents.send('ada', agent.id, say('and the beans?')))
    await fx.settle()
    expect(texts(await fx.journalItems(agent.id)).slice(2)).toEqual([
      'person: and the peppers?',
      'assistant: about: and the peppers?',
      'person: and the beans?',
      'assistant: about: and the beans?',
    ])
    expect(read(fx.model.requests.at(-1))).not.toContain('chillies')
    expect(texts(await fx.journalItems(`${agent.id}~1`))).toHaveLength(4)
    await fx.close()
  })

  test('only a branch of the open conversation can be shown', async () => {
    const { fx, agent } = await edited()
    expect(failure(await fx.agents.chooseBranch('ada', agent.id, 7))).toMatchObject({
      _tag: 'UnknownBranch',
    })
    fx.clock.advance(SLEEP_AFTER_MS)
    value(await fx.agents.send('ada', agent.id, say('a new day')))
    await fx.settle()
    // The branches of an earlier conversation stay as they were.
    expect(failure(await fx.agents.chooseBranch('ada', agent.id, 0))).toMatchObject({
      _tag: 'UnknownBranch',
    })
    await fx.close()
  })

  test('the branch does not change while the agent works', async () => {
    const { fx, agent } = await edited()
    value(await fx.store.claim(agent.id, 'runner', fx.clock.now, new Date(Date.UTC(2027, 0))))
    expect(failure(await fx.agents.chooseBranch('ada', agent.id, 0))).toMatchObject({
      _tag: 'Working',
    })
    expect(value(await fx.agents.get('ada', agent.id)).branch).toBe(1)
    await fx.close()
  })

  test('editing a message of an earlier conversation begins a new one at the end', async () => {
    const { fx, agent } = await talked()
    value(await fx.agents.send('ada', agent.id, say('and the peppers?')))
    await fx.settle()
    fx.clock.advance(SLEEP_AFTER_MS)
    value(await fx.agents.send('ada', agent.id, say('a new day')))
    await fx.settle()
    const old = (await fx.journalItems(agent.id)).filter((i) => i.kind === 'message')[1]
    value(
      await fx.agents.rewrite('ada', agent.id, {
        itemId: old?.id ?? '',
        parts: say('and the chillies?'),
      }),
    )
    await fx.settle()
    expect(value(await fx.agents.get('ada', agent.id))).toMatchObject({
      branch: 2,
      earlier: [0, 1],
      branches: [],
    })
    // The earlier conversation stays as it was; the new one holds it up to the edited message.
    expect(texts(await fx.journalItems(agent.id))).toHaveLength(4)
    expect(texts(await fx.items(agent.id))).toEqual([
      'person: the greenhouse receipts',
      'assistant: about: the greenhouse receipts',
      'person: and the chillies?',
      'assistant: about: and the chillies?',
    ])
    expect(read(fx.model.requests.at(-1))).toContain('took up an earlier conversation')
    await fx.close()
  })
})
