// ADR 0033: the person's edits, regenerations and changes of Connectors rewrite a conversation in
// place, in a new journal that lists the tools again; nothing Wica does alone changes what the
// model already received.

import { EVERY_GRANT } from '../../src/authz/port.ts'
import { describe, expect, test } from 'bun:test'
import {
  type Item,
  type ModelRequest,
  type ToolSpec,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { REWRITE_META, ranNote } from '../../src/agents/rewrite.ts'
import { BLIND } from '../../src/agents/shown.ts'
import { knowing } from '../../src/known-rows.ts'
import { agentsFixture, texts } from './fixture.ts'
import { yolo } from '../yolo.ts'

const toolsOf = (request: ModelRequest | undefined) => request?.tools.map((t) => t.name) ?? []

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

const notes = (items: readonly Item[], note: string) =>
  items.filter((i) => i.kind === 'context' && i.meta?.[REWRITE_META] === note)

/** A conversation of two exchanges with an agent that answers what it was told. */
async function twoExchanges() {
  const fx = await agentsFixture({
    script: (request) => reply(`about: ${lastText(request)}`),
  })
  const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
  value(await fx.agents.send('ada', agent.id, say('first')))
  await fx.settle()
  value(await fx.agents.send('ada', agent.id, say('second')))
  await fx.settle()
  const original = await fx.items(agent.id)
  return { fx, agent, original }
}

describe('editing an earlier message', () => {
  test('rewrites the conversation in place, with its identifier, agent and title', async () => {
    const { fx, agent, original } = await twoExchanges()
    const second = original.filter((i) => i.kind === 'message')[1]
    const edited = value(
      await fx.agents.rewrite('ada', agent.id, {
        itemId: second?.id ?? '',
        parts: say('second, edited'),
        actionId: 'edit-0001',
      }),
    )
    await fx.settle()
    expect(edited).toMatchObject({ id: agent.id, agent: 'agent', title: 'Paperwork' })
    const after = value(await fx.agents.get('ada', agent.id))
    expect(after).toMatchObject({ agent: 'agent', title: 'Paperwork', rewrites: 1 })
    const current = await fx.items(agent.id)
    expect(texts(current)).toEqual([
      'person: first',
      'assistant: about: first',
      'person: second, edited',
      'assistant: about: second, edited',
    ])
    // The new journal opens again with Wica's instructions and the agent's tools, and the earlier one
    // stays stored as it was.
    expect(current[0]?.kind).toBe('opened')
    expect(notes(current, 'opening')).toHaveLength(1)
    expect(notes(current, 'ran')).toEqual([])
    expect(await fx.journalItems(agent.id)).toEqual(original)
    expect(await fx.journalItems(`${agent.id}~1`)).toEqual(current)
    // The model still runs as the agent, with Wica's instructions.
    const last = fx.model.requests.at(-1)
    expect(last?.conversationId).toBe(agent.id)
    expect(last?.instructions).toStartWith('You are Paperwork, a Wicamarade')
    // One conversation, whose index entry names the journal to show.
    expect(value(await fx.agents.list('ada')).map((a) => a.id)).toEqual([agent.id])
    const index = value(await fx.log.snapshot(indexStream('ada')))
    const shown = index.entries.filter((e) => e.key.startsWith('agent:'))
    expect(shown.map((e) => [e.key, (e.value as { journal: string }).journal])).toEqual([
      [`agent:${agent.id}`, `${agent.id}~1`],
    ])
    await fx.close()
  })

  test('keeps the instructions a person wrote for an agent made before Wica wrote them all', async () => {
    const fx = await agentsFixture({
      script: (request) => reply(`about: ${lastText(request)}`),
    })
    // ADR 0035: an agent made before it holds the instructions its person wrote.
    const agent = value(
      await fx.store.createConversation({
        id: 'older',
        owner: 'ada',
        organizationId: null,
        agent: 'agent',
        madeBy: null,
        place: null,
        title: 'Older',
        instructions: 'Answer in verse.',
        model: null,
        reasoning: null,
        toolMode: 'fixed',
        stopped: false,
        webhookToken: null,
        rewrites: 0,
        branch: 0,
        branches: [],
        earlier: [],
        grants: { ...EVERY_GRANT, connector: [] },
        toolsChanged: false,
        folder: null,
        favorite: false,
        hidden: false,
        sheet: null,
        look: null,
        createdAt: fx.clock.now,
        deletedAt: null,
      }),
    )
    value(await fx.agents.send('ada', agent.id, say('first')))
    await fx.settle()
    const first = (await fx.items(agent.id)).find((i) => i.kind === 'message')
    value(
      await fx.agents.rewrite('ada', agent.id, {
        itemId: first?.id ?? '',
        parts: say('first, edited'),
        actionId: 'edit-0002',
      }),
    )
    await fx.settle()
    const opened = (await fx.items(agent.id))[0]
    if (opened?.kind !== 'opened') throw new Error('not opened')
    expect(opened.instructions).toStartWith('You are Older, a Wicamarade')
    expect(opened.instructions).toEndWith('\n\nAnswer in verse.')
    expect(fx.model.requests.at(-1)?.instructions).toContain('Answer in verse.')
    await fx.close()
  })

  test('sent again under the same action, rewrites once', async () => {
    const { fx, agent, original } = await twoExchanges()
    const second = original.filter((i) => i.kind === 'message')[1]
    const edit = { itemId: second?.id ?? '', parts: say('second, edited'), actionId: 'edit-0002' }
    value(await fx.agents.rewrite('ada', agent.id, edit))
    await fx.settle()
    value(await fx.agents.rewrite('ada', agent.id, edit))
    await fx.settle()
    expect(value(await fx.agents.get('ada', agent.id)).rewrites).toBe(1)
    expect(texts(await fx.items(agent.id))).toHaveLength(4)
    await fx.close()
  })

  test('regenerating a reply answers its message again, from any item of the reply', async () => {
    let n = 0
    const fx = await agentsFixture({ script: (request) => reply(`${lastText(request)} #${++n}`) })
    const conversation = value(await fx.agents.startConversation('ada', 'Hi'))
    value(await fx.agents.send('ada', conversation.id, say('first')))
    await fx.settle()
    value(await fx.agents.send('ada', conversation.id, say('second')))
    await fx.settle()
    const original = await fx.items(conversation.id)
    const answer = original.filter((i) => i.kind === 'text')[1]
    const again = value(
      await fx.agents.rewrite('ada', conversation.id, { itemId: answer?.id ?? '' }),
    )
    await fx.settle()
    expect(again).toMatchObject({ id: conversation.id, agent: null, title: 'Hi' })
    expect(texts(await fx.items(conversation.id))).toEqual([
      'person: first',
      'assistant: first #1',
      'person: second',
      'assistant: second #3',
    ])
    // An item before the person's first message answers nothing.
    const opened = original.find((i) => i.kind === 'opened')
    expect(await fx.agents.rewrite('ada', conversation.id, { itemId: opened?.id ?? '' })).toEqual({
      ok: false,
      failure: {
        _tag: 'UnknownMessage',
        conversationId: conversation.id,
        itemId: opened?.id ?? '',
      },
    })
    await fx.close()
  })

  test("refuses an item that is no message of the person, someone else's conversation and a stopped one", async () => {
    const fx = await agentsFixture({ script: () => reply('Hello.') })
    const conversation = value(await fx.agents.startConversation('ada', 'Hi'))
    value(await fx.agents.send('ada', conversation.id, say('Hi')))
    await fx.settle()
    const items = await fx.items(conversation.id)
    const answer = items.find((i) => i.kind === 'text')
    for (const itemId of [answer?.id ?? '', 'nothing'])
      expect(await fx.agents.rewrite('ada', conversation.id, { itemId, parts: say('x') })).toEqual({
        ok: false,
        failure: { _tag: 'UnknownMessage', conversationId: conversation.id, itemId },
      })
    expect(
      await fx.agents.rewrite('bob', conversation.id, { itemId: 'x', parts: say('x') }),
    ).toEqual({ ok: false, failure: { _tag: 'Forbidden', conversationId: conversation.id } })
    value(await fx.agents.setStopped('ada', conversation.id, true))
    const message = items.find((i) => i.kind === 'message')
    expect(await fx.agents.rewrite('ada', conversation.id, { itemId: message?.id ?? '' })).toEqual({
      ok: false,
      failure: { _tag: 'AgentStopped', conversationId: conversation.id },
    })
    await fx.close()
  })

  test('writes a note of the tool calls that ran in the part it cut', async () => {
    let called = false
    const fx = await agentsFixture({
      script: (request) => {
        const said = lastText(request)
        if (said === 'second' && !called) {
          called = true
          return callTool('c1', 'look_up', { query: 'tax form' })
        }
        return reply(`about: ${said}`)
      },
      toolSources: () => [
        toolsFromPromise({
          list: () => [tool('look_up')],
          run: async () => ({ type: 'done', output: say('form 2042 found') }),
        }),
      ],
    })
    await yolo(fx, 'ada', 'look_up')
    const agent = value(await fx.agents.create('ada', { name: 'Taxes' }))
    value(await fx.agents.send('ada', agent.id, say('first')))
    await fx.settle()
    value(await fx.agents.send('ada', agent.id, say('second')))
    await fx.settle()
    const second = (await fx.items(agent.id)).filter((i) => i.kind === 'message')[1]
    value(
      await fx.agents.rewrite('ada', agent.id, {
        itemId: second?.id ?? '',
        parts: say('never mind'),
      }),
    )
    await fx.settle()
    const current = await fx.items(agent.id)
    const [note] = notes(current, 'ran')
    const text = note?.kind === 'context' ? note.parts.map((p) => ('text' in p ? p.text : '')) : []
    expect(text.join('')).toContain('- look_up {"query":"tax form"} returned: form 2042 found')
    // The note comes right before the edited message, and the model reads it.
    const kinds = current.slice(-3).map((i) => i.kind)
    expect(kinds).toEqual(['context', 'message', 'text'])
    expect(JSON.stringify(fx.model.requests.at(-1)?.view)).toContain('look_up')
    expect(texts(current)).toEqual([
      'person: first',
      'assistant: about: first',
      'person: never mind',
      'assistant: about: never mind',
    ])
    await fx.close()
  })

  test('erasing the conversation erases every journal it holds', async () => {
    const { fx, agent, original } = await twoExchanges()
    const first = original.find((i) => i.kind === 'message')
    value(await fx.agents.rewrite('ada', agent.id, { itemId: first?.id ?? '', parts: say('x') }))
    await fx.settle()
    value(await fx.agents.trash('ada', agent.id))
    value(await fx.agents.erase('ada', agent.id))
    for (const journal of [agent.id, `${agent.id}~1`]) {
      expect(value(await fx.log.snapshot(`conversation:${journal}`)).entries).toEqual([])
      expect(await fx.journal.read(journal)).toEqual([])
    }
    await fx.close()
  })
})

describe("an agent's Connectors", () => {
  test('reach the agent at the next message after the person changes them, and not before', async () => {
    const listed = ['calendar']
    const fx = await agentsFixture({
      script: (request) => reply(`about: ${lastText(request)}`),
      toolSources: () => [
        toolsFromPromise({
          list: () => listed.map(tool),
          run: async () => ({ type: 'done', output: say('ok') }),
        }),
      ],
    })
    await knowing(fx.db, { connectors: { c1: 'ada', c2: 'ada' } })
    const agent = value(await fx.agents.create('ada', { name: 'Planner', connectors: ['c1'] }))
    expect(agent.grants.connector).toEqual(['c1'])
    value(await fx.agents.send('ada', agent.id, say('one')))
    await fx.settle()
    expect(toolsOf(fx.model.requests.at(-1))).toContain('calendar')
    // A tool that appears on its own does not reach the open conversation.
    listed.push('notion')
    value(await fx.agents.send('ada', agent.id, say('two')))
    await fx.settle()
    expect(toolsOf(fx.model.requests.at(-1))).not.toContain('notion')
    // The same list changes nothing; another one rewrites at the person's next message.
    expect(
      value(await fx.agents.setGrants('ada', agent.id, { connector: ['c1'] })).toolsChanged,
    ).toBe(false)
    const changed = value(await fx.agents.setGrants('ada', agent.id, { connector: ['c1', 'c2'] }))
    expect(changed).toMatchObject({ toolsChanged: true, rewrites: 0 })
    expect(changed.grants.connector).toEqual(['c1', 'c2'])
    value(await fx.agents.send('ada', agent.id, say('three')))
    await fx.settle()
    expect(toolsOf(fx.model.requests.at(-1))).toContain('notion')
    expect(value(await fx.agents.get('ada', agent.id))).toMatchObject({
      rewrites: 1,
      toolsChanged: false,
    })
    expect(texts(await fx.items(agent.id))).toEqual([
      'person: one',
      'assistant: about: one',
      'person: two',
      'assistant: about: two',
      'person: three',
      'assistant: about: three',
    ])
    await fx.close()
  })

  test('change no journal of an agent whose tools are listed at each call', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    await knowing(fx.db, { connectors: { c1: 'ada', c2: 'ada' } })
    const agent = value(await fx.agents.create('ada', { name: 'Open', toolMode: 'open' }))
    const set = value(await fx.agents.setGrants('ada', agent.id, { connector: ['c1'] }))
    expect(set.toolsChanged).toBe(false)
    expect(set.grants.connector).toEqual(['c1'])
    const conversation = value(await fx.agents.startConversation('ada', 'Hi'))
    expect(await fx.agents.setGrants('ada', conversation.id, { connector: ['c1'] })).toEqual({
      ok: false,
      failure: { _tag: 'NotAnAgent', conversationId: conversation.id },
    })
    expect(conversation.grants).toEqual(EVERY_GRANT)
    await fx.close()
  })
})

describe('the note of a rewrite', () => {
  const at = '2026-12-09T10:00:00.000Z'
  test('lists the calls that ran, failed or still run, and leaves out those refused', () => {
    const items: Item[] = [
      {
        id: '1',
        at,
        kind: 'tool_call',
        callId: 'a',
        tool: 'notion__create_page',
        input: { title: 'Plan' },
        mode: 'awaited',
      },
      { id: '2', at, kind: 'permission', callId: 'a', answer: 'allow', decidedBy: 'wica' },
      { id: '3', at, kind: 'tool_result', callId: 'a', output: say('Created.') },
      {
        id: '4',
        at,
        kind: 'tool_call',
        callId: 'b',
        tool: 'shell',
        input: { cmd: 'rm x' },
        mode: 'awaited',
      },
      {
        id: '5',
        at,
        kind: 'permission',
        callId: 'b',
        answer: 'deny',
        reason: 'no',
        decidedBy: 'person',
      },
      { id: '6', at, kind: 'tool_result', callId: 'b', output: say('Denied: no'), isError: true },
      {
        id: '7',
        at,
        kind: 'tool_call',
        callId: 'c',
        tool: 'mail__send',
        input: {},
        mode: 'background',
      },
      { id: '8', at, kind: 'permission', callId: 'c', answer: 'allow', decidedBy: 'person' },
      { id: '9', at, kind: 'tool_result', callId: 'c', output: say('started'), receipt: true },
      {
        id: '10',
        at,
        kind: 'tool_call',
        callId: 'd',
        tool: 'fetch',
        input: 'x'.repeat(500),
        mode: 'awaited',
      },
      { id: '11', at, kind: 'permission', callId: 'd', answer: 'allow', decidedBy: 'wica' },
      { id: '12', at, kind: 'tool_result', callId: 'd', output: say('timeout'), isError: true },
    ]
    const note = ranNote(items, BLIND)?.split('\n') ?? []
    expect(note.slice(1, 3)).toEqual([
      '- notion__create_page {"title":"Plan"} returned: Created.',
      '- mail__send {} still running in the background',
    ])
    expect(note[3]).toStartWith('- fetch "xxx')
    expect(note[3]).toEndWith('… failed: timeout')
    expect(note).toHaveLength(4)
    expect(ranNote(items.slice(3, 6), BLIND)).toBeNull()
  })
})
