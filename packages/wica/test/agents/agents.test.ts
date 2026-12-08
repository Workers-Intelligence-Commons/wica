import { describe, expect, test } from 'bun:test'
import {
  type ItemOf,
  type ModelRequest,
  type ToolSpec,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { MODEL_CALL_META } from '@workers-intelligence-commons/wica-client/api'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { memoryBlock } from '../../src/agents/compaction.ts'
import { agentsRoutes } from '../../src/agents/routes.ts'
import { WAKE_META } from '../../src/agents/wakes.ts'
import { agentsFixture, texts } from './fixture.ts'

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
    expect(index.entries.map((e) => e.key)).toEqual([`agent:${agent.id}`])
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
      [MODEL_CALL_META]: { model: null, durationMs: 0 },
    })
    expect(items.find((i) => i.kind === 'message')?.meta).not.toHaveProperty(MODEL_CALL_META)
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
    value(await fx.agents.setPermissionRules('ada', [{ tool: 'look_up', answer: 'allow' }]))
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
    value(await fx.agents.setPermissionRules('ada', [{ tool: 'long_job', answer: 'allow' }]))
    agentId = value(await fx.agents.create('ada', { name: 'Builder' })).id
    value(await fx.agents.send('ada', agentId, say('build it')))
    await fx.settle()
    const items = await fx.items(agentId)
    expect(items.map((i) => i.kind)).toContain('interrupted')
    const result = items.find((i): i is ItemOf<'tool_result'> => i.kind === 'tool_result')
    expect(result?.output).toEqual(say('Interrupted.'))
    expect(value(await fx.store.takeStop(agentId))).toBe(false)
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
    await fx.settle()
    expect(ran).toEqual([])
    expect(fx.channel.sent.map((n) => n.title)).toEqual(['Cleaner waits for you'])
    value(await fx.agents.decide('ada', agent.id, 'c1', { answer: 'allow' }))
    await fx.settle()
    expect(ran).toEqual(['c1'])
    expect(texts(await fx.items(agent.id)).at(-1)).toBe('assistant: deleted')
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
    await fx.settle()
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
    await fx.settle()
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
    value(await fx.agents.setMemory('ada', agent.id, 'Ada prefers short answers.'))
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

  test('drops a wake-up past its daily limit and tells the person', async () => {
    const fx = await agentsFixture({ script: () => reply('ok'), wakeLimit: 0 })
    const agent = value(await fx.agents.create('ada', { name: 'Watcher' }))
    value(await fx.agents.mcpNotification(agent.id, 'mail', 'new mail', 'n1'))
    await fx.settle()
    expect(fx.model.requests).toHaveLength(0)
    expect(fx.channel.sent.map((n) => n.title)).toEqual(['Watcher reached its wake-ups'])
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
    await fx.settle()
    expect(fx.model.requests).toHaveLength(1)
    expect(fx.channel.sent.map((n) => n.title)).not.toContain('Watcher reached its wake-ups')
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

  test('starts sub-agents that Wica shows under it', async () => {
    const fx = await agentsFixture({
      script: (request, n) => {
        if (request.conversationId.includes('/')) return reply('child at work')
        return n === 0
          ? callTool('c1', 'create_child', { name: 'helper', task: 'add 2 and 2' })
          : reply('waiting')
      },
    })
    const agent = value(await fx.agents.create('ada', { name: 'Lead' }))
    value(await fx.agents.send('ada', agent.id, say('delegate')))
    await fx.settle()
    const children = value(await fx.agents.children('ada', agent.id))
    expect(children.map((c) => [c.id, c.agent, c.parentId, c.title])).toEqual([
      [`${agent.id}/c1`, 'sub-agent', agent.id, 'helper'],
    ])
    expect(value(await fx.agents.list('ada')).map((a) => a.id)).toEqual([agent.id])
    const childItems = await fx.items(`${agent.id}/c1`)
    const task = childItems.find((i) => i.kind === 'agent_message')
    expect(task?.meta?.[WAKE_META]).toEqual({ kind: 'agent', agentId: agent.id })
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
    const fx = await agentsFixture({ script: () => reply('VAT is a tax on sales.') })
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
    const agent = value(
      await fx.agents.giveAgent('ada', conversation.id, {
        name: 'Taxes',
        instructions: 'Answer tax questions.',
      }),
    )
    value(await fx.agents.send('ada', agent.id, say('And the rate?')))
    await fx.settle()
    expect(value(await fx.agents.list('ada')).map((a) => a.id)).toEqual([agent.id])
    // The conversation without agent stays as it was.
    expect(await fx.items(conversation.id)).toEqual(before)
    expect(value(await fx.agents.searchConversations('ada', 'tax')).map((t) => t.id)).toEqual([
      conversation.id,
    ])
    // The agent's conversation opened with its instructions and its tools, then holds the history.
    const items = await fx.items(agent.id)
    const opened = items[0]
    const openedBefore = before[0]
    if (opened?.kind !== 'opened' || openedBefore?.kind !== 'opened') throw new Error('not opened')
    expect(opened.instructions).toContain('Answer tax questions.')
    const toolsBefore = new Set(openedBefore.tools.map((t) => t.name))
    expect(opened.tools.some((t) => !toolsBefore.has(t.name))).toBe(true)
    expect(texts(items)).toEqual([
      'person: What is VAT?',
      'assistant: VAT is a tax on sales.',
      'person: And the rate?',
      'assistant: VAT is a tax on sales.',
    ])
    const asked = fx.model.requests.filter((r) => r.conversationId === agent.id)
    expect(asked.at(-1)?.instructions).toContain('Answer tax questions.')
    const index = value(await fx.log.snapshot(indexStream('ada')))
    expect(index.entries.map((e) => e.key).toSorted()).toEqual(
      [`agent:${agent.id}`, `conversation:${conversation.id}`].toSorted(),
    )
    expect(value(await fx.agents.timers('ada', agent.id))).toEqual([])
    await fx.close()
  })
})

describe('editing an earlier message', () => {
  test('makes a branch without agent that copies the journal up to it, and runs', async () => {
    const fx = await agentsFixture({
      script: (request) => reply(`about: ${lastText(request)}`),
    })
    const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
    value(await fx.agents.send('ada', agent.id, say('first')))
    await fx.settle()
    value(await fx.agents.send('ada', agent.id, say('second')))
    await fx.settle()
    const original = await fx.items(agent.id)
    const second = original.filter((i) => i.kind === 'message')[1]
    const branch = value(
      await fx.agents.branch('ada', agent.id, {
        itemId: second?.id ?? '',
        parts: say('second, edited'),
        actionId: 'edit-0001',
      }),
    )
    await fx.settle()
    expect(branch).toMatchObject({
      agent: null,
      title: 'Paperwork',
      branchedFrom: { conversationId: agent.id, itemId: second?.id },
    })
    expect(texts(await fx.items(branch.id))).toEqual([
      'person: first',
      'assistant: about: first',
      'person: second, edited',
      'assistant: about: second, edited',
    ])
    // The original is as it was, and the edit sent again finds the same branch.
    expect(await fx.items(agent.id)).toEqual(original)
    const again = value(
      await fx.agents.branch('ada', agent.id, {
        itemId: second?.id ?? '',
        parts: say('second, edited'),
        actionId: 'edit-0001',
      }),
    )
    await fx.settle()
    expect(again.id).toBe(branch.id)
    expect(texts(await fx.items(branch.id))).toHaveLength(4)
    expect(value(await fx.agents.list('ada')).map((a) => a.id)).toEqual([agent.id])
    const index = value(await fx.log.snapshot(indexStream('ada')))
    expect(index.entries.map((e) => e.key)).toEqual([
      `agent:${agent.id}`,
      `conversation:${branch.id}`,
    ])
    await fx.close()
  })

  test('regenerating a reply makes a branch that answers its message again, from any item of the reply', async () => {
    let n = 0
    const fx = await agentsFixture({ script: (request) => reply(`${lastText(request)} #${++n}`) })
    const conversation = value(await fx.agents.startConversation('ada', 'Hi'))
    value(await fx.agents.send('ada', conversation.id, say('first')))
    await fx.settle()
    value(await fx.agents.send('ada', conversation.id, say('second')))
    await fx.settle()
    const original = await fx.items(conversation.id)
    const message = original.filter((i) => i.kind === 'message')[1]
    const answer = original.filter((i) => i.kind === 'text')[1]
    const branch = value(
      await fx.agents.branch('ada', conversation.id, { itemId: answer?.id ?? '' }),
    )
    await fx.settle()
    expect(branch.branchedFrom).toEqual({
      conversationId: conversation.id,
      itemId: message?.id ?? '',
    })
    expect(texts(await fx.items(branch.id))).toEqual([
      'person: first',
      'assistant: first #1',
      'person: second',
      'assistant: second #3',
    ])
    expect(await fx.items(conversation.id)).toEqual(original)
    // An item before the person's first message answers nothing.
    const opened = original.find((i) => i.kind === 'opened')
    expect(await fx.agents.branch('ada', conversation.id, { itemId: opened?.id ?? '' })).toEqual({
      ok: false,
      failure: {
        _tag: 'UnknownMessage',
        conversationId: conversation.id,
        itemId: opened?.id ?? '',
      },
    })
    await fx.close()
  })

  test('refuses an item that is no message of the person', async () => {
    const fx = await agentsFixture({ script: () => reply('Hello.') })
    const conversation = value(await fx.agents.startConversation('ada', 'Hi'))
    value(await fx.agents.send('ada', conversation.id, say('Hi')))
    await fx.settle()
    const answer = (await fx.items(conversation.id)).find((i) => i.kind === 'text')
    for (const itemId of [answer?.id ?? '', 'nothing'])
      expect(await fx.agents.branch('ada', conversation.id, { itemId, parts: say('x') })).toEqual({
        ok: false,
        failure: { _tag: 'UnknownMessage', conversationId: conversation.id, itemId },
      })
    expect(
      await fx.agents.branch('bob', conversation.id, { itemId: 'x', parts: say('x') }),
    ).toEqual({ ok: false, failure: { _tag: 'Forbidden', conversationId: conversation.id } })
    await fx.close()
  })

  test("a branch of an agent's conversation runs without the agent's instructions", async () => {
    const fx = await agentsFixture({ script: () => reply('done') })
    const agent = value(
      await fx.agents.create('ada', { name: 'Pirate', instructions: 'Speak like a pirate.' }),
    )
    value(await fx.agents.send('ada', agent.id, say('first')))
    await fx.settle()
    const first = (await fx.items(agent.id)).find((i) => i.kind === 'message')
    const branch = value(
      await fx.agents.branch('ada', agent.id, { itemId: first?.id ?? '', parts: say('edited') }),
    )
    await fx.settle()
    expect(branch.instructions).toBe('')
    const asked = fx.model.requests.filter((r) => r.conversationId === branch.id)
    expect(asked.length).toBeGreaterThan(0)
    for (const request of asked) expect(request.instructions).not.toContain('pirate')
    await fx.close()
  })

  test("a branch of an agent's conversation runs none of the agent's own tools", async () => {
    const fx = await agentsFixture({
      script: (request) =>
        request.conversationId.startsWith('branch-') && lastText(request) === 'edited'
          ? callTool('c1', 'read_memory')
          : reply('done'),
    })
    const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
    value(await fx.agents.setMemory('ada', agent.id, 'secret notes'))
    value(await fx.agents.send('ada', agent.id, say('first')))
    await fx.settle()
    const first = (await fx.items(agent.id)).find((i) => i.kind === 'message')
    const branch = value(
      await fx.agents.branch('ada', agent.id, {
        itemId: first?.id ?? '',
        parts: say('edited'),
        actionId: 'edit-0002',
      }),
    )
    await fx.settle()
    const result = (await fx.items(branch.id)).find((i) => i.kind === 'tool_result')
    expect(result?.kind === 'tool_result' && result.isError).toBe(true)
    expect(JSON.stringify(result)).not.toContain('secret notes')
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

  test("an agent whose person may use nothing receives none of Wica's own tools", async () => {
    const fx = await agentsFixture({
      script: () => reply('Hi.'),
      toolSources: () => [
        toolsFromPromise({ list: () => [tool('outside')], run: async () => ({ type: 'running' }) }),
      ],
      authorization: {
        may: async (_principal, action) => ({ ok: true, value: action.endsWith('.see') }),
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
