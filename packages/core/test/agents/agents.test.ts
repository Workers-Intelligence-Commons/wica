import { ok } from '../../src/result.ts'
import { describe, expect, test } from 'bun:test'
import { stretchesOf } from '@workers-intelligence-commons/wica-client/told'
import {
  type ItemOf,
  type ModelRequest,
  type ToolSpec,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { MODEL_CALL_META, TOOL_RUN_META } from '@workers-intelligence-commons/wica-client/api'
import {
  indexStream,
  reasoningChannel,
  replyChannel,
} from '@workers-intelligence-commons/wica-client/protocol'
import { memoryBlock } from '../../src/agents/compaction.ts'
import { agentsRoutes } from '../../src/agents/routes.ts'
import { budgetPath } from '../../src/agents/runner.ts'
import { quotaPath } from '../../src/quotas/port.ts'
import { WAKE_META } from '../../src/agents/wakes.ts'
import { knowing } from '../../src/known-rows.ts'
import { agentsFixture, texts } from './fixture.ts'
import { yolo } from '../yolo.ts'

const say = (text: string) => [{ type: 'text' as const, text }]

const lastText = (request: ModelRequest) => {
  const last = request.view.at(-1)
  if (!last || !('parts' in last)) return ''
  return last.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
}

const tool = (name: string): ToolSpec => ({
  name,
  description: name,
  inputSchema: { type: 'object' },
  modes: ['awaited'],
})

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

describe('an agent', () => {
  test('spends for an organization only when its person is a member', async () => {
    const fx = await agentsFixture({
      script: () => reply('Noted.'),
      memberships: { ada: ['acme'] },
    })
    expect(
      value(await fx.agents.create('ada', { name: 'A', organizationId: 'acme' })),
    ).toMatchObject({
      organizationId: 'acme',
    })
    for (const organizationId of ['globex', 'acme/person:ada']) {
      expect(await fx.agents.create('ada', { name: 'B', organizationId })).toEqual({
        ok: false,
        failure: { _tag: 'NotAMember', organizationId },
      })
    }
    const conversation = value(await fx.agents.startConversation('ada', 'Question'))
    expect(
      await fx.agents.giveAgent('ada', conversation.id, { name: 'C', organizationId: 'globex' }),
    ).toEqual({ ok: false, failure: { _tag: 'NotAMember', organizationId: 'globex' } })
    expect(value(await fx.agents.list('ada')).map((a) => a.title)).toEqual(['A'])
    await fx.close()
  })

  test("answers the person's message, and the item names its source", async () => {
    const fx = await agentsFixture({ script: () => reply('Hello Ada.') })
    const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
    value(await fx.agents.send('ada', agent.id, say('Hello')))
    await fx.settle()
    const items = await fx.items(agent.id)
    expect(texts(items)).toEqual(['person: Hello', 'assistant: Hello Ada.'])
    expect(items.find((i) => i.kind === 'message')?.meta).toEqual({
      [WAKE_META]: { kind: 'person' },
    })
    const index = value(await fx.log.snapshot(indexStream('ada')))
    expect(index.entries.map((e) => e.key)).toEqual([`agent:${agent.id}`, `seen:${agent.id}`])
    expect(value(await fx.store.queued(agent.id))).toEqual([])
    await fx.close()
  })

  test('writes on its reply the model it called and how long the call took', async () => {
    const fx = await agentsFixture({ script: () => reply('Hello Ada.') })
    const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
    value(await fx.agents.send('ada', agent.id, say('Hello')))
    await fx.settle()
    const items = await fx.items(agent.id)
    expect(items.find((i) => i.kind === 'text')?.meta).toEqual({
      [MODEL_CALL_META]: { model: null, firstTextMs: 0, durationMs: 0 },
    })
    expect(items.find((i) => i.kind === 'message')?.meta).not.toHaveProperty(MODEL_CALL_META)
    await fx.close()
  })

  test('streams the reasoning apart from the reply, and measures it and each tool run', async () => {
    const streamed = new Map<string, string>()
    const ended: string[] = []
    let fx: Awaited<ReturnType<typeof agentsFixture>>
    fx = await agentsFixture({
      script: (_request, n) =>
        n === 0
          ? [{ type: 'reasoning', text: 'By date, then.' }, ...callTool('c1', 'look_up')]
          : reply('In order.'),
      // Two pieces of reasoning, the reasoning, the call and the usage: five events.
      modelMs: 1000,
      live: {
        live: async (_stream, channel, offset, text) => {
          expect(offset).toBe((streamed.get(channel) ?? '').length)
          streamed.set(channel, (streamed.get(channel) ?? '') + text)
        },
        liveEnd: async (_stream, channel) => {
          ended.push(channel)
        },
        liveWanted: () => () => {},
      },
      toolSources: () => [
        toolsFromPromise({
          list: () => [tool('look_up')],
          run: async () => {
            fx.clock.advance(4000)
            return { type: 'done', output: say('found') }
          },
        }),
      ],
    })
    await yolo(fx, 'ada', 'look_up')
    const agent = value(await fx.agents.create('ada', { name: 'Archivist' }))
    value(await fx.agents.send('ada', agent.id, say('Put them in order')))
    await fx.settle()

    const items = await fx.items(agent.id)
    const of = (kind: string) => items.find((i) => i.kind === kind)!
    const before = (kind: string) => items[items.indexOf(of(kind)) - 1]?.id
    expect([...streamed]).toEqual([
      [reasoningChannel(before('reasoning')), 'By date, then.'],
      [replyChannel(before('text')), 'In order.'],
    ])
    expect(ended).toEqual([...streamed.keys()])
    expect(of('tool_call').meta?.[MODEL_CALL_META]).toEqual({
      model: null,
      reasoningMs: 1000,
      durationMs: 5000,
    })
    expect(of('tool_result').meta).toEqual({ [TOOL_RUN_META]: { durationMs: 4000 } })
    await fx.close()
  })

  test('measures no run for an answer that came from the person', async () => {
    const fx = await agentsFixture({
      script: (_request, n) =>
        n === 0
          ? callTool('c1', 'ask_user', { kind: 'text', question: 'Which shed?' })
          : reply('That one.'),
    })
    const agent = value(await fx.agents.create('ada', { name: 'Archivist' }))
    value(await fx.agents.send('ada', agent.id, say('Open the shed')))
    await fx.settle()
    fx.clock.advance(60_000)
    value(await fx.agents.answer('ada', agent.id, 'c1', { kind: 'text', text: 'The left one' }))
    await fx.settle()
    const result = (await fx.items(agent.id)).find((i) => i.kind === 'tool_result')
    expect(result).toBeDefined()
    expect(result?.meta?.[TOOL_RUN_META]).toBeUndefined()
    await fx.close()
  })

  test("refuses someone else's agent", async () => {
    const fx = await agentsFixture({ script: () => reply('x') })
    const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
    expect(await fx.agents.send('bob', agent.id, say('Hi'))).toEqual({
      ok: false,
      failure: { _tag: 'Forbidden', conversationId: agent.id },
    })
    await fx.close()
  })

  test('takes a message sent while it works at its next model call', async () => {
    let agentId = ''
    let fx: Awaited<ReturnType<typeof agentsFixture>>
    fx = await agentsFixture({
      script: (request, n) => {
        if (n === 0) return callTool('c1', 'look_up')
        return reply(`seen: ${lastText(request)}`)
      },
      toolSources: () => [
        toolsFromPromise({
          list: () => [tool('look_up')],
          run: async () => {
            value(await fx.agents.send('ada', agentId, say('also this')))
            return { type: 'done', output: say('found') }
          },
        }),
      ],
    })
    await yolo(fx, 'ada', 'look_up')
    agentId = value(await fx.agents.create('ada', { name: 'Research' })).id
    value(await fx.agents.send('ada', agentId, say('look it up')))
    await fx.settle()
    expect(texts(await fx.items(agentId))).toEqual([
      'person: look it up',
      'person: also this',
      'assistant: seen: also this',
    ])
    expect(fx.model.requests).toHaveLength(2)
    expect(value(await fx.store.queued(agentId))).toEqual([])
    await fx.close()
  })

  test('answers a message that arrives while its queue is closing, without waiting for a tick', async () => {
    // The message lands after the queue was read empty and before the run that read it ends, the
    // moment an edit sent right after a reply often reaches.
    let agentId = ''
    let armed = false
    let closing = false
    let fx: Awaited<ReturnType<typeof agentsFixture>>
    fx = await agentsFixture({
      script: (request) => reply(`seen: ${lastText(request)}`),
      store: (store) => ({
        ...store,
        async queued(id) {
          const found = await store.queued(id)
          if (armed && id === agentId && found.ok && found.value.length === 0) closing = true
          return found
        },
        async conversation(id) {
          if (closing && id === agentId) {
            armed = false
            closing = false
            value(await fx.agents.send('ada', agentId, say('and this')))
          }
          return store.conversation(id)
        },
      }),
    })
    agentId = value(await fx.agents.create('ada', { name: 'Research' })).id
    armed = true
    value(await fx.agents.send('ada', agentId, say('first')))
    await fx.settle()
    expect(texts(await fx.items(agentId))).toEqual([
      'person: first',
      'assistant: seen: first',
      'person: and this',
      'assistant: seen: and this',
    ])
    expect(value(await fx.store.queued(agentId))).toEqual([])
    await fx.close()
  })

  test('stops its work when the person presses stop', async () => {
    let agentId = ''
    let fx: Awaited<ReturnType<typeof agentsFixture>>
    fx = await agentsFixture({
      script: () => callTool('c1', 'long_job'),
      toolSources: () => [
        toolsFromPromise({
          list: () => [tool('long_job')],
          run: async () => {
            value(await fx.agents.interrupt('ada', agentId))
            await new Promise((resolve) => setTimeout(resolve, 20))
            return { type: 'done', output: say('finished') }
          },
        }),
      ],
    })
    await yolo(fx, 'ada', 'long_job')
    agentId = value(await fx.agents.create('ada', { name: 'Builder' })).id
    value(await fx.agents.send('ada', agentId, say('build it')))
    await fx.settle()
    const items = await fx.items(agentId)
    expect(items.map((i) => i.kind)).toContain('interrupted')
    const result = items.find((i): i is ItemOf<'tool_result'> => i.kind === 'tool_result')
    expect(result?.output).toEqual(say('Interrupted.'))
    expect(value(await fx.store.takeStop(agentId))).toBeNull()
    await fx.close()
  })

  test('asks the person for a permission, notifies them, and goes on with their decision', async () => {
    const ran: string[] = []
    const fx = await agentsFixture({
      script: (_request, n) => (n === 0 ? callTool('c1', 'delete_files') : reply('deleted')),
      toolSources: () => [
        toolsFromPromise({
          list: () => [tool('delete_files')],
          run: async (request) => {
            ran.push(request.callId)
            return { type: 'done', output: say('gone') }
          },
        }),
      ],
    })
    const agent = value(await fx.agents.create('ada', { name: 'Cleaner' }))
    value(await fx.agents.send('ada', agent.id, say('clean up')))
    await fx.elapse()
    expect(ran).toEqual([])
    expect(fx.channel.sent.map((n) => n.title)).toEqual(['Cleaner waits for you'])
    value(await fx.agents.decide('ada', agent.id, 'c1', { answer: 'allow' }))
    await fx.settle()
    expect(ran).toEqual(['c1'])
    expect(texts(await fx.items(agent.id)).at(-1)).toBe('assistant: deleted')
    await fx.close()
  })

  test('sends no notification of an agent the person hid, which goes on working (ADR 0057)', async () => {
    const fx = await agentsFixture({
      script: (_request, n) =>
        n === 0
          ? callTool('c1', 'ask_user', { kind: 'text', question: 'Which year?' })
          : reply('ok'),
    })
    const agent = value(await fx.agents.create('ada', { name: 'Taxes' }))
    value(await fx.agents.arrange('ada', agent.id, { hidden: true }))
    value(await fx.agents.send('ada', agent.id, say('file my taxes')))
    await fx.elapse()
    expect(fx.channel.sent).toEqual([])
    expect((await fx.items(agent.id)).some((i) => i.kind === 'tool_call')).toBe(true)
    await fx.close()
  })

  test('asks the person a question, notifies them, and goes on with their answer', async () => {
    const fx = await agentsFixture({
      script: (request, n) =>
        n === 0
          ? callTool('c1', 'ask_user', { kind: 'text', question: 'Which year?' })
          : reply(`answered: ${JSON.stringify(request.view.at(-1))}`),
    })
    const agent = value(await fx.agents.create('ada', { name: 'Taxes' }))
    value(await fx.agents.send('ada', agent.id, say('file my taxes')))
    await fx.elapse()
    expect(fx.channel.sent.map((n) => n.title)).toEqual(['Taxes asks you'])
    value(await fx.agents.answer('ada', agent.id, 'c1', { kind: 'text', text: '2025' }))
    await fx.settle()
    expect(texts(await fx.items(agent.id)).at(-1)).toContain('2025')
    await fx.close()
  })

  test('drops an input the conversation cannot take, and goes on with its queue', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    const agent = value(await fx.agents.create('ada', { name: 'Plain' }))
    value(await fx.agents.send('ada', agent.id, say('hi')))
    await fx.settle()
    value(await fx.agents.decide('ada', agent.id, 'no-such-call', { answer: 'allow' }))
    value(await fx.agents.send('ada', agent.id, say('still there?')))
    await fx.settle()
    expect(value(await fx.store.queued(agent.id))).toEqual([])
    expect(fx.model.requests).toHaveLength(2)
    await fx.close()
  })

  test('sets its own repeating timer, which fires once after Wica was down', async () => {
    const fx = await agentsFixture({
      script: (request, n) => {
        if (n === 0) {
          return callTool('c1', 'set_timer', { note: 'water the plants', every_minutes: 60 })
        }
        if (n === 1) return reply('Timer set.')
        return reply(`woken: ${lastText(request)}`)
      },
    })
    const agent = value(await fx.agents.create('ada', { name: 'Garden' }))
    value(await fx.agents.send('ada', agent.id, say('remind yourself hourly')))
    await fx.settle()
    const [timer] = value(await fx.store.timersOf(agent.id))
    expect(timer?.nextAt).toEqual(new Date('2026-12-05T11:00:00.000Z'))
    fx.clock.advance(5 * 3_600_000 + 60_000)
    expect(value(await fx.agents.tick())).toEqual(new Date('2026-12-05T16:00:00.000Z'))
    await fx.elapse()
    expect(value(await fx.agents.tick())).toEqual(new Date('2026-12-05T16:00:00.000Z'))
    await fx.settle()
    const items = await fx.items(agent.id)
    const woken = items.filter((i) => i.kind === 'context')
    expect(woken).toHaveLength(1)
    expect(woken[0]?.meta?.[WAKE_META]).toEqual({
      kind: 'timer',
      timerId: 'timer-c1',
      setBy: 'agent',
      due: '2026-12-05T15:00:00.000Z',
      missed: 4,
    })
    expect(texts(items).at(-1)).toContain('woken: Timer timer-c1 fired: water the plants.')
    await fx.close()
  })

  test('wakes once where one time of a daily timer was moved, then at its usual hours', async () => {
    const fx = await agentsFixture({ script: () => reply('Done.') })
    const agent = value(await fx.agents.create('ada', { name: 'Garden' }))
    const HOUR = 3_600_000
    const start = fx.clock.now.getTime()
    const after = (hours: number) => new Date(start + hours * HOUR)
    const { id } = value(
      await fx.agents.setTimer('ada', agent.id, {
        note: 'water the plants',
        inMinutes: 24 * 60,
        everyMinutes: 24 * 60,
      }),
    )
    const woken = async () =>
      (await fx.items(agent.id))
        .filter((i) => i.kind === 'context')
        .map((i) => (i.meta?.[WAKE_META] as { due: string } | undefined)?.due)
    /** Moves its next time, as the list shows it now, to `hours` after the start. */
    const move = async (hours: number) => {
      const [waits] = value(await fx.agents.timers('ada', agent.id))
      const times = { from: waits!.nextAt.toISOString(), at: after(hours).toISOString() }
      value(await fx.agents.postponeTimer('ada', agent.id, id, times))
    }
    /** Goes on hour by hour until `hours` after the start. */
    const until = async (hours: number) => {
      while (fx.clock.now < after(hours)) {
        fx.clock.advance(HOUR)
        value(await fx.agents.tick())
        await fx.settle()
      }
    }
    // Moved twice, then stopped and put back: it stays where it was moved last.
    await move(27)
    await move(30)
    await until(10)
    value(await fx.agents.cancelTimer('ada', agent.id, id))
    await until(26)
    value(await fx.agents.restoreTimer('ada', agent.id, id))
    await until(49)
    // Moved as far as the time after it, the two are one.
    await move(96)
    await until(121)
    // Stopped past its moved moment, it wakes as soon as it is put back, then at its usual hour.
    await move(146)
    await until(130)
    value(await fx.agents.cancelTimer('ada', agent.id, id))
    await until(148)
    value(await fx.agents.restoreTimer('ada', agent.id, id))
    await until(169)
    expect(await woken()).toEqual(
      [30, 48, 96, 120, 146, 168].map((hours) => after(hours).toISOString()),
    )
    await fx.close()
  })

  test('compacts its conversation on request, keeping what it named and its pinned memory', async () => {
    const fx = await agentsFixture({
      script: (request, n) => {
        if (n === 0) return reply('The code is 42.')
        if (n === 1) return callTool('c1', 'compact_conversation', { keep: 'the code' })
        if (n === 2) {
          expect(lastText(request)).toContain(
            'Keep in full, word for word where it matters: the code',
          )
          return reply('We found the code 42.')
        }
        const first = request.view[0]
        return reply(first?.kind === 'summary' ? `summary first: ${first.text}` : 'no summary')
      },
    })
    const agent = value(await fx.agents.create('ada', { name: 'Vault' }))
    value(await fx.store.setMemory(agent.id, 'Ada prefers short answers.'))
    value(await fx.agents.send('ada', agent.id, say('find the code')))
    await fx.settle()
    value(await fx.agents.send('ada', agent.id, say('now compact')))
    await fx.settle()
    const items = await fx.items(agent.id)
    const compacted = items.find((i): i is ItemOf<'compacted'> => i.kind === 'compacted')
    expect(compacted?.summary).toBe(
      `We found the code 42.${memoryBlock('Ada prefers short answers.')}`,
    )
    expect(texts(items).at(-1)).toBe(`assistant: summary first: ${compacted?.summary}`)
    await fx.close()
  })

  test('keeps its timers past its daily limit, says so once, and wakes once for each the next day', async () => {
    const fx = await agentsFixture({ script: () => reply('ok'), wakeLimit: 1 })
    const agent = value(await fx.agents.create('ada', { name: 'Watcher' }))
    const timer = async (note: string, plan: object) =>
      value(await fx.agents.setTimer('ada', agent.id, { note, ...plan })).id
    const once = await timer('water', { inMinutes: 5 })
    const hourly = await timer('look', { inMinutes: 65, everyMinutes: 60 })
    const gone = await timer('gone', { inMinutes: 70 })
    const pass = async (minutes: number) => {
      fx.clock.advance(minutes * 60_000)
      const next = value(await fx.agents.tick())
      await fx.elapse()
      return next
    }
    // The one wake-up of the day goes to something else.
    value(await fx.agents.mcpNotification(agent.id, 'mail', 'new mail', 'n1'))
    await fx.elapse()
    expect(fx.model.requests).toHaveLength(1)
    fx.channel.sent.splice(0)
    for (let hour = 0; hour < 5; hour++) await pass(60)
    expect(fx.model.requests).toHaveLength(1)
    // Said once, as a story and as a notification.
    expect(fx.channel.sent.map(({ title }) => title)).toEqual(['Watcher tells you something'])
    const told = stretchesOf(await fx.items(agent.id)).filter(({ said }) =>
      said.some(({ text }) => text.includes('limit of 1 wake-up a day')),
    )
    expect(told.map(({ by }) => by)).toEqual(['itself'])

    // All of them wait for the count to start again, where the person can still cancel them.
    const midnight = new Date('2026-12-06T00:00:00.000Z')
    const waiting = value(await fx.store.timersOf(agent.id))
    expect(waiting.map(({ nextAt }) => nextAt)).toEqual([midnight, midnight, midnight])
    expect(waiting.map(({ id }) => id).toSorted()).toEqual([once, hourly, gone].toSorted())
    expect(await pass(0)).toEqual(midnight)
    value(await fx.agents.cancelTimer('ada', agent.id, gone))

    // The next day has one wake-up too: the first timer takes it, and the other waits again.
    const before = fx.model.requests.length
    fx.clock.now = midnight
    await pass(0)
    expect(fx.model.requests).toHaveLength(before + 1)
    fx.clock.now = new Date('2026-12-07T00:00:00.000Z')
    await pass(0)
    expect(fx.model.requests).toHaveLength(before + 2)
    const fired = (await fx.items(agent.id)).flatMap(({ meta }) => {
      const wake = meta?.[WAKE_META] as { kind?: string; timerId?: string } | undefined
      return wake?.kind === 'timer' ? [wake.timerId] : []
    })
    expect(fired.toSorted()).toEqual([once, hourly].toSorted())
    // Its times count from where they were: five past the hour.
    expect(value(await fx.store.timersOf(agent.id))).toMatchObject([
      { id: hourly, nextAt: new Date('2026-12-07T00:05:00.000Z'), movedFrom: null },
    ])
    await fx.close()
  })

  test('drops a wake-up of a service past its daily limit, says so, and takes what the person sends', async () => {
    const fx = await agentsFixture({ script: () => reply('ok'), wakeLimit: 0 })
    const agent = value(await fx.agents.create('ada', { name: 'Watcher' }))
    value(await fx.agents.mcpNotification(agent.id, 'mail', 'new mail', 'n1'))
    value(await fx.agents.mcpNotification(agent.id, 'mail', 'more mail', 'n2'))
    await fx.elapse()
    expect(fx.model.requests).toHaveLength(0)
    expect(fx.channel.sent.map(({ title }) => title)).toEqual(['Watcher tells you something'])
    value(await fx.agents.send('ada', agent.id, say('hi')))
    await fx.settle()
    expect(fx.model.requests).toHaveLength(1)
    await fx.close()
  })

  test('counts a wake-up once, however many times its turn fails and runs again', async () => {
    let failures = 1
    const fx = await agentsFixture({
      script: () => reply('ok'),
      wakeLimit: 1,
      journal: (journal) => ({
        ...journal,
        append: async (...args) => {
          if (failures-- > 0) throw new Error('the storage is down')
          return journal.append(...args)
        },
      }),
    })
    const agent = value(await fx.agents.create('ada', { name: 'Watcher' }))
    value(await fx.agents.mcpNotification(agent.id, 'mail', 'new mail', 'n1'))
    await fx.settle()
    expect(fx.model.requests).toHaveLength(0)
    await fx.agents.drain(agent.id)
    await fx.elapse()
    expect(fx.model.requests).toHaveLength(1)
    await fx.close()
  })

  test('wakes on a request to its webhook address, as untrusted context', async () => {
    const fx = await agentsFixture({ script: () => reply('noted') })
    const agent = value(await fx.agents.create('ada', { name: 'Hooks' }))
    const token = value(await fx.agents.newWebhook('ada', agent.id))
    expect(value(await fx.agents.receiveWebhook('wrong', '{}', 'r0'))).toBe(false)
    expect(value(await fx.agents.receiveWebhook(token, '{"build":"green"}', 'r1'))).toBe(true)
    expect(value(await fx.agents.receiveWebhook(token, '{"build":"green"}', 'r1'))).toBe(true)
    await fx.settle()
    const contexts = (await fx.items(agent.id)).filter(
      (i): i is ItemOf<'context'> => i.kind === 'context',
    )
    expect(contexts).toHaveLength(1)
    expect(contexts[0]?.trust).toBe('untrusted')
    expect(contexts[0]?.meta?.[WAKE_META]).toEqual({ kind: 'webhook' })
    await fx.close()
  })

  test('has no tool to start a sub-agent: an agent it makes is an agent like the others (ADR 0057)', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    const agent = value(await fx.agents.create('ada', { name: 'Lead' }))
    value(await fx.agents.send('ada', agent.id, say('hello')))
    await fx.settle()
    const opened = (await fx.items(agent.id)).find((i) => i.kind === 'opened')
    const tools = opened?.kind === 'opened' ? opened.tools.map((t) => t.name) : []
    for (const lineage of ['create_child', 'send_message', 'ask', 'answer', 'stop_conversation'])
      expect(tools).not.toContain(lineage)
    const made = value(
      await fx.agents.create(
        'ada',
        { name: 'Helper' },
        { kind: 'agent', conversationId: agent.id },
      ),
    )
    expect(made).toMatchObject({ agent: 'agent', madeBy: agent.id })
    expect(value(await fx.agents.list('ada')).map((a) => a.id)).toEqual([agent.id, made.id])
    await fx.close()
  })
})

describe('the resources an agent gets (ADR 0040)', () => {
  test('an agent another makes starts with at most what its maker has, then keeps its own (ADR 0057)', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    await knowing(fx.db, {
      connectors: { n1: 'ada', n2: 'ada', n3: 'ada' },
      machines: { m1: 'ada', m2: 'ada' },
      skills: { s1: 'ada' },
    })
    const agent = value(
      await fx.agents.create('ada', { name: 'Lead', connectors: ['n1', 'n2'], machines: ['m1'] }),
    )
    const made = value(
      await fx.agents.create(
        'ada',
        { name: 'Helper', connectors: ['n1', 'n3'], machines: ['m1', 'm2'] },
        { kind: 'agent', conversationId: agent.id },
      ),
    )
    const helper = async () => value(await fx.agents.get('ada', made.id))
    // Asked for more than its maker has, it gets only what both hold.
    expect(made.grants).toEqual({ connector: ['n1'], machine: ['m1'], skill: null, model: null })
    // Its maker loses a Connector and a machine: it keeps what it was given.
    value(await fx.agents.setGrants('ada', agent.id, { connector: ['n2'], machine: [] }))
    expect((await helper()).grants).toEqual(made.grants)
    // The person gives it more than its maker has.
    value(await fx.agents.setGrants('ada', made.id, { machine: ['m1', 'm2'], skill: ['s1'] }))
    expect((await helper()).grants).toEqual({
      connector: ['n1'],
      machine: ['m1', 'm2'],
      skill: ['s1'],
      model: null,
    })
    await fx.close()
  })
})

describe('an agent another one made (ADR 0057)', () => {
  test("spends from its maker's budget until the person gives it its own", async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    const maker = value(await fx.agents.create('ada', { name: 'Lead' }))
    const made = value(
      await fx.agents.create(
        'ada',
        { name: 'Helper' },
        { kind: 'agent', conversationId: maker.id },
      ),
    )
    const path = async () =>
      value(await budgetPath(fx.store, value(await fx.agents.get('ada', made.id))))
    expect(await path()).toEqual(quotaPath({ personId: 'ada', agentId: maker.id }))
    value(await fx.agents.setBudget('ada', made.id, { kind: 'amount', amount: 2 }))
    expect(await path()).toEqual(quotaPath({ personId: 'ada', agentId: made.id }))
    expect(value(await fx.agents.get('ada', made.id)).madeBy).toBeNull()
    await fx.close()
  })
})

describe('the webhook address', () => {
  test('queues a request once per idempotency key, and refuses an unknown address', async () => {
    const fx = await agentsFixture({ script: () => reply('noted') })
    const agent = value(await fx.agents.create('ada', { name: 'Hooks' }))
    const token = value(await fx.agents.newWebhook('ada', agent.id))
    const routes = agentsRoutes(fx.agents, () => 'generated')
    const post = (path: string, key?: string) =>
      routes.request(path, {
        method: 'POST',
        body: 'ping',
        headers: key ? { 'idempotency-key': key } : {},
      })
    expect((await post(`/hooks/${token}`, 'k1')).status).toBe(202)
    expect((await post(`/hooks/${token}`, 'k1')).status).toBe(202)
    expect((await post('/hooks/unknown')).status).toBe(404)
    await fx.settle()
    expect((await fx.items(agent.id)).filter((i) => i.kind === 'context')).toHaveLength(1)
    await fx.close()
  })
})

describe('a conversation without agent', () => {
  test('gives one agent, however many times it is given one, and stays as it was', async () => {
    const fx = await agentsFixture({ script: () => reply('Noted.') })
    const conversation = value(await fx.agents.startConversation('ada', 'Tax question'))
    const agent = value(await fx.agents.giveAgent('ada', conversation.id, { name: 'Taxes' }))
    expect(agent).toMatchObject({ agent: 'agent', title: 'Taxes' })
    expect(agent.id).not.toBe(conversation.id)
    const again = await Promise.all([
      fx.agents.giveAgent('ada', conversation.id, { name: 'Taxes' }),
      fx.agents.giveAgent('ada', conversation.id, { name: 'Taxes' }),
    ])
    expect(again.map((r) => r.ok && r.value.id)).toEqual([agent.id, agent.id])
    expect(value(await fx.agents.list('ada')).map((a) => a.id)).toEqual([agent.id])
    expect(value(await fx.agents.get('ada', conversation.id)).agent).toBeNull()
    expect(await fx.agents.giveAgent('ada', agent.id, { name: 'Other' })).toEqual({
      ok: false,
      failure: { _tag: 'HasAgent', conversationId: agent.id },
    })
    await fx.close()
  })

  test('receives one agent when two arrive together, with one copy of the conversation', async () => {
    const fx = await agentsFixture({ script: () => reply('Noted.') })
    const conversation = value(await fx.agents.startConversation('ada', 'Tax question'))
    value(await fx.agents.send('ada', conversation.id, say('What is VAT?')))
    await fx.settle()
    const both = await Promise.all([
      fx.agents.giveAgent('ada', conversation.id, { name: 'Taxes' }),
      fx.agents.giveAgent('ada', conversation.id, { name: 'Taxes' }),
    ])
    const ids = new Set(both.flatMap((r) => (r.ok ? [r.value.id] : [])))
    expect(ids.size).toBe(1)
    expect(value(await fx.agents.list('ada'))).toHaveLength(1)
    const [id] = ids
    expect(texts(await fx.items(id ?? ''))).toEqual(['person: What is VAT?', 'assistant: Noted.'])
    await fx.close()
  })

  test("is listed, found by title, has no timer, and gives the agent's conversation its start", async () => {
    const fx = await agentsFixture({
      script: () => reply('VAT is a tax on sales.'),
    })
    const conversation = value(await fx.agents.startConversation('ada', 'Tax question'))
    value(await fx.agents.send('ada', conversation.id, say('What is VAT?')))
    await fx.settle()
    expect(value(await fx.agents.list('ada'))).toEqual([])
    const listed = value(await fx.log.snapshot(indexStream('ada')))
    expect(listed.entries.map((e) => e.key)).toEqual([`conversation:${conversation.id}`])
    expect(value(await fx.agents.searchConversations('ada', 'tax')).map((t) => t.id)).toEqual([
      conversation.id,
    ])
    expect(await fx.agents.setTimer('ada', conversation.id, { note: 'x', inMinutes: 5 })).toEqual({
      ok: false,
      failure: { _tag: 'NotAnAgent', conversationId: conversation.id },
    })
    const before = await fx.items(conversation.id)
    const agent = value(await fx.agents.giveAgent('ada', conversation.id, { name: 'Taxes' }))
    value(await fx.agents.send('ada', agent.id, say('And the rate?')))
    await fx.settle()
    expect(value(await fx.agents.list('ada')).map((a) => a.id)).toEqual([agent.id])
    // The conversation without agent stays as it was.
    expect(await fx.items(conversation.id)).toEqual(before)
    expect(value(await fx.agents.searchConversations('ada', 'tax')).map((t) => t.id)).toEqual([
      conversation.id,
    ])
    // The agent's conversation opened with Wica's instructions and its tools, then holds the
    // history.
    const items = await fx.items(agent.id)
    const opened = items[0]
    const openedBefore = before[0]
    if (opened?.kind !== 'opened' || openedBefore?.kind !== 'opened') throw new Error('not opened')
    expect(opened.instructions).toStartWith('You are Taxes, a Wicamarade')
    expect(openedBefore.instructions).not.toContain('Wicamarade')
    const toolsBefore = new Set(openedBefore.tools.map((t) => t.name))
    expect(opened.tools.some((t) => !toolsBefore.has(t.name))).toBe(true)
    expect(texts(items)).toEqual([
      'person: What is VAT?',
      'assistant: VAT is a tax on sales.',
      'person: And the rate?',
      'assistant: VAT is a tax on sales.',
    ])
    const asked = fx.model.requests.filter((r) => r.conversationId === agent.id)
    expect(asked.at(-1)?.instructions).toContain('You are Taxes, a Wicamarade')
    const index = value(await fx.log.snapshot(indexStream('ada')))
    expect(index.entries.map((e) => e.key).toSorted()).toEqual(
      [`agent:${agent.id}`, `conversation:${conversation.id}`].toSorted(),
    )
    expect(value(await fx.agents.timers('ada', agent.id))).toEqual([])
    await fx.close()
  })
})

describe("an agent's tools", () => {
  test("a guest's conversation receives no tool, a person's conversation its own", async () => {
    const fx = await agentsFixture({ script: () => reply('Hi.') })
    const guestThread = value(await fx.agents.startConversation('guest:g1', 'Hello'))
    const personThread = value(await fx.agents.startConversation('ada', 'Hello'))
    value(await fx.agents.send('guest:g1', guestThread.id, say('Hi')))
    value(await fx.agents.send('ada', personThread.id, say('Hi')))
    await fx.settle()
    const toolsOf = (conversationId: string) =>
      fx.model.requests.find((r) => r.conversationId === conversationId)?.tools.length
    expect(toolsOf(guestThread.id)).toBe(0)
    expect(toolsOf(personThread.id)).toBeGreaterThan(0)
    await fx.close()
  })

  test("an agent whose person may only talk to it receives none of Wica's own tools", async () => {
    const fx = await agentsFixture({
      script: () => reply('Hi.'),
      toolSources: () => [
        toolsFromPromise({ list: () => [tool('outside')], run: async () => ({ type: 'running' }) }),
      ],
      authorization: {
        may: async (_principal, action) => ({
          ok: true,
          value: action.endsWith('.see') || action === 'conversation.talk',
        }),
        limits: async () => ok({ dailyMessages: null }),
        isGuest: async () => ok(false),
      },
    })
    const agent = value(await fx.agents.create('ada', { name: 'Bare' }))
    value(await fx.agents.send('ada', agent.id, say('Hi')))
    await fx.settle()
    const names = fx.model.requests[0]?.tools.map((t) => t.name) ?? []
    // Wica's own tools and lineage are gated; a source is the platform's to gate.
    expect(names).toEqual(['outside'])
    await fx.close()
  })
})
