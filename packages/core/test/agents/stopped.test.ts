// A reply the person stops stays in the conversation (ADR 0060), through the real services: the
// runner, the harness and the journal over SQLite. The model writes part of its reply and then
// stays silent, so the stop reaches a reply that is still being written.

import { describe, expect, test } from 'bun:test'
import { Effect, Stream } from 'effect'
import {
  type Item,
  type ModelEvent,
  type ModelPort,
  type ModelRequest,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import { reply } from '@workers-intelligence-commons/testing'
import { STOPPED_BY_META, type Stopper } from '@workers-intelligence-commons/wica-client/api'
import { agentsFixture } from './fixture.ts'

const say = (text: string) => [{ type: 'text' as const, text }]

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

/**
 * A model whose first response sends `first` and then stays silent, as a provider still writing
 * does; `reached` settles once it is silent. Its next responses are whole.
 */
function silentModel(first: ModelEvent[], later: (n: number) => ModelEvent[]) {
  const requests: ModelRequest[] = []
  let reached!: () => void
  const silent = new Promise<void>((resolve) => (reached = resolve))
  const model: ModelPort & { requests: ModelRequest[] } = {
    requests,
    contextSize: 100_000,
    reasoningLevels: ['off', 'low', 'medium', 'high'],
    stream: (request) =>
      Stream.suspend(() => {
        const n = requests.length
        requests.push(request)
        if (n > 0) return Stream.fromIterable(later(n))
        return Stream.concat(
          Stream.fromIterable(first),
          Stream.fromEffect(Effect.sync(reached).pipe(Effect.andThen(Effect.never))),
        )
      }),
  }
  return { model, silent }
}

const wholeReply = (text: string): ModelEvent[] => [
  { type: 'text_delta', text },
  { type: 'part', part: { type: 'text', text } },
  { type: 'usage', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
]

const stoppedItems = (items: readonly Item[]) =>
  items.filter((i) => 'stopped' in i && i.stopped === true)

/** What the model is shown of the conversation, as one text. */
const shown = (request: ModelRequest | undefined) => JSON.stringify(request?.view ?? [])

/** Where in its reply the model is stopped. */
const stops = {
  'in the middle of its text': {
    first: [{ type: 'text_delta', text: 'The answer is ' }] as ModelEvent[],
    text: 'The answer is ',
    thought: undefined,
  },
  'in the middle of its reasoning': {
    first: [
      { type: 'reasoning_delta', text: 'Let me think about ' },
      { type: 'reasoning_delta', text: 'the tides.' },
    ] as ModelEvent[],
    text: undefined,
    thought: 'Let me think about the tides.',
  },
  'in the middle of a tool call': {
    first: [
      { type: 'text_delta', text: 'I will look it up. ' },
      { type: 'part', part: { type: 'text', text: 'I will look it up. ' } },
      { type: 'part', part: { type: 'tool_call', callId: 'c1', tool: 'lookup', input: {} } },
    ] as ModelEvent[],
    text: 'I will look it up. ',
    thought: undefined,
  },
} as const

/** Who stops it, and from where. */
const origins = {
  'by the person, in the process that runs the reply': async (
    fx: Awaited<ReturnType<typeof agentsFixture>>,
    id: string,
  ) => {
    value(await fx.agents.interrupt('ada', id))
    return { kind: 'person' } as Stopper
  },
  'by the person, from another process': async (
    fx: Awaited<ReturnType<typeof agentsFixture>>,
    id: string,
  ) => {
    value(await fx.another().interrupt('ada', id))
    return { kind: 'person' } as Stopper
  },
  'by another agent, from another process': async (
    fx: Awaited<ReturnType<typeof agentsFixture>>,
    id: string,
  ) => {
    value(await fx.store.requestStop(id, { kind: 'agent', agentId: 'boss' }))
    return { kind: 'agent', agentId: 'boss' } as Stopper
  },
  // An agent stops what it made through the same stop as the person (ADR 0057), which says so.
  'by the agent that made it, in the process that runs the reply': async (
    fx: Awaited<ReturnType<typeof agentsFixture>>,
    id: string,
  ) => {
    value(await fx.agents.interrupt('ada', id, { kind: 'agent', agentId: 'boss' }))
    return { kind: 'agent', agentId: 'boss' } as Stopper
  },
  'by the agent that made it, from another process': async (
    fx: Awaited<ReturnType<typeof agentsFixture>>,
    id: string,
  ) => {
    value(await fx.another().interrupt('ada', id, { kind: 'agent', agentId: 'boss' }))
    return { kind: 'agent', agentId: 'boss' } as Stopper
  },
} as const

describe('a stopped reply', () => {
  for (const [where, stop] of Object.entries(stops)) {
    for (const [who, origin] of Object.entries(origins)) {
      test(`stays in the conversation when it is stopped ${where}, ${who}`, async () => {
        const ran: string[] = []
        const { model, silent } = silentModel(stop.first, (n) => wholeReply(`go on ${n}`))
        const fx = await agentsFixture({
          script: () => reply('unused'),
          model,
          stopWatchMs: 10,
          toolSources: () => [
            toolsFromPromise({
              list: () => [
                {
                  name: 'lookup',
                  description: 'lookup',
                  inputSchema: { type: 'object' },
                  modes: ['awaited'],
                },
              ],
              run: async (request) => {
                ran.push(request.callId)
                return { type: 'done', output: say('found') }
              },
            }),
          ],
        })
        value(await fx.agents.setPermissionRules('ada', [{ tool: 'lookup', answer: 'allow' }]))
        const agent = value(await fx.agents.create('ada', { name: 'Tides' }))
        value(await fx.agents.send('ada', agent.id, say('What drives the tides?')))
        await silent
        const by = await origin(fx, agent.id)
        await fx.settle()

        // The conversation, as every reader of its stream gets it.
        const read = value(await fx.log.snapshot(`conversation:${agent.id}`)).entries.map(
          (e) => (e.value as { item: Item }).item,
        )
        for (const items of [await fx.items(agent.id), read]) {
          const kept = stoppedItems(items)
          expect(kept).toHaveLength(1)
          const last = kept[0]!
          expect(last.meta?.[STOPPED_BY_META]).toEqual(by)
          if (stop.text !== undefined)
            expect(items.find((i) => i.kind === 'text')).toMatchObject({ text: stop.text })
          if (stop.thought !== undefined)
            expect(items.find((i) => i.kind === 'reasoning')).toMatchObject({ text: stop.thought })
          // The reply's last item is the one marked, and no call of it is kept or run.
          expect(items.some((i) => i.kind === 'tool_call')).toBe(false)
        }
        expect(ran).toEqual([])
        expect(value(await fx.store.stopAsked(agent.id))).toBeNull()

        // The next turn starts from what was written, and tells the model it was stopped.
        value(await fx.agents.send('ada', agent.id, say('Go on.')))
        await fx.settle()
        const next = model.requests[1]
        expect(shown(next)).toContain(stop.text ?? stop.thought!)
        expect(shown(next)).toContain('"stopped":true')
        await fx.close()
      }, 8000)
    }
  }

  // The stop that lands while a step runs ends the conversation on an item of its own.
  for (const [who, origin] of Object.entries(origins)) {
    test(`says who stopped it when the stop lands while a tool runs, ${who}`, async () => {
      let started!: () => void
      const running = new Promise<void>((resolve) => (started = resolve))
      const requests: ModelRequest[] = []
      const model: ModelPort & { requests: ModelRequest[] } = {
        requests,
        contextSize: 100_000,
        reasoningLevels: ['off', 'low', 'medium', 'high'],
        stream: (request) =>
          Stream.suspend(() => {
            requests.push(request)
            return Stream.fromIterable<ModelEvent>([
              {
                type: 'part',
                part: { type: 'tool_call', callId: 'c1', tool: 'lookup', input: {} },
              },
              { type: 'usage', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
            ])
          }),
      }
      const fx = await agentsFixture({
        script: () => reply('unused'),
        model,
        stopWatchMs: 10,
        toolSources: () => [
          toolsFromPromise({
            list: () => [
              {
                name: 'lookup',
                description: 'lookup',
                inputSchema: { type: 'object' },
                modes: ['awaited'],
              },
            ],
            run: () => {
              started()
              return new Promise(() => {})
            },
          }),
        ],
      })
      value(await fx.agents.setPermissionRules('ada', [{ tool: 'lookup', answer: 'allow' }]))
      const agent = value(await fx.agents.create('ada', { name: 'Tides' }))
      value(await fx.agents.send('ada', agent.id, say('What drives the tides?')))
      await running
      const by = await origin(fx, agent.id)
      await fx.settle()
      const items = await fx.items(agent.id)
      const ended = items.filter((i) => i.kind === 'interrupted')
      expect(ended).toHaveLength(1)
      expect(ended[0]?.meta?.[STOPPED_BY_META]).toEqual(by)
      await fx.close()
    }, 8000)
  }

  test('changes nothing in a reply that is not stopped', async () => {
    const { model } = silentModel([], (n) => wholeReply(`whole ${n}`))
    // Its first response is whole too: only the model's first answer differs.
    const whole = {
      ...model,
      stream: (request: ModelRequest) =>
        Stream.suspend(() => {
          model.requests.push(request)
          return Stream.fromIterable(wholeReply('All done.'))
        }),
    }
    const fx = await agentsFixture({ script: () => reply('unused'), model: whole })
    const agent = value(await fx.agents.create('ada', { name: 'Tides' }))
    value(await fx.agents.send('ada', agent.id, say('Hello')))
    await fx.settle()
    value(await fx.agents.send('ada', agent.id, say('Again')))
    await fx.settle()
    const items = await fx.items(agent.id)
    expect(stoppedItems(items)).toEqual([])
    expect(items.map((i) => i.kind)).not.toContain('interrupted')
    expect(items.some((i) => i.meta !== undefined && STOPPED_BY_META in i.meta)).toBe(false)
    expect(shown(model.requests[1])).not.toContain('stopped')
    await fx.close()
  })
})
