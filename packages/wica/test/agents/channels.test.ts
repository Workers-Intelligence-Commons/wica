// ADR 0057: a channel gathers the person and several agents, each of which keeps its own journal
// of it; two agents talk in a conversation of their own; and agents that answer each other stop
// at a limit that only the person lifts.

import { describe, expect, test } from 'bun:test'
import type { Item, ModelRequest } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { namedIn, recipients, REPLY_LIMIT, seatId } from '../../src/agents/channels.ts'
import { messageOf, passageIn } from '@workers-intelligence-commons/wica-client/passage'
import { STAY_SILENT } from '@workers-intelligence-commons/wica-client/api'
import type { Conversation } from '../../src/agents/port.ts'
import { agentsFixture } from './fixture.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const say = (text: string) => [{ type: 'text' as const, text }]

const lastText = (request: ModelRequest) => {
  const last = request.view.at(-1)
  if (!last || !('parts' in last)) return ''
  return last.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')
}

/** The agent a model request runs as: the seat's agent, after the channel's identifier. */
const runsAs = (request: ModelRequest) => request.conversationId.split(':').at(-1) ?? ''

/** What the channel shows: who said what, in order. */
const said = (items: readonly Item[], names: Record<string, string>) =>
  items.flatMap((item) =>
    item.kind === 'message'
      ? [`person: ${item.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}`]
      : item.kind === 'agent_message'
        ? [
            `${names[item.agent] ?? item.agent}: ${item.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}`,
          ]
        : [],
  )

describe('whom a message of a channel goes to', () => {
  const members = [
    { id: 'a', name: 'Gardener' },
    { id: 'b', name: 'Mary Ann' },
  ]
  test('names an agent by its whole name, case ignored, with or without @', () => {
    expect(namedIn('gardener, look', members)).toEqual(['a'])
    expect(namedIn('@Mary Ann and GARDENER', members)).toEqual(['a', 'b'])
    expect(namedIn('Gardeners and Mary', members)).toEqual([])
  })

  test("the person's message goes to whom it names, else to the host", () => {
    const place = { members: ['a', 'b'], host: 'a', between: false }
    expect(recipients(place, null, ['b'])).toEqual({ wake: ['b'], told: ['a'] })
    expect(recipients(place, null, [])).toEqual({ wake: ['a'], told: ['b'] })
    expect(recipients({ ...place, host: null }, null, [])).toEqual({ wake: [], told: ['a', 'b'] })
  })

  test("the person's message that names nobody goes to the only agent whose request waits, else to the host (ADR 0063)", () => {
    const place = { members: ['a', 'b', 'c'], host: 'a', between: false }
    expect(recipients(place, null, [], ['b'])).toEqual({ wake: ['b'], told: ['a', 'c'] })
    // One that names an agent goes to it, whoever waits.
    expect(recipients(place, null, ['c'], ['b'])).toEqual({ wake: ['c'], told: ['a', 'b'] })
    // Several wait, or none: the host answers, as before.
    expect(recipients(place, null, [], ['b', 'c'])).toEqual({ wake: ['a'], told: ['b', 'c'] })
    expect(recipients(place, null, [], [])).toEqual({ wake: ['a'], told: ['b', 'c'] })
    // An agent's message does not answer the person's request.
    expect(recipients(place, 'a', [], ['b'])).toEqual({ wake: [], told: ['b', 'c'] })
  })

  test("an agent's message wakes whom it names, and in a conversation of two the other one", () => {
    const place = { members: ['a', 'b', 'c'], host: 'a', between: false }
    expect(recipients(place, 'a', ['c'])).toEqual({ wake: ['c'], told: ['b'] })
    expect(recipients(place, 'a', ['a'])).toEqual({ wake: [], told: ['b', 'c'] })
    expect(recipients(place, 'a', [])).toEqual({ wake: [], told: ['b', 'c'] })
    expect(recipients({ members: ['a', 'b'], host: 'a', between: true }, 'b', [])).toEqual({
      wake: ['a'],
      told: [],
    })
  })
})

/** Two agents of Ada in a channel; each answers with its name and what it last read. */
async function meeting(host?: 'first' | 'second') {
  const fx = await agentsFixture({
    script: (request) => reply(`${names[runsAs(request)]} on: ${lastText(request)}`),
  })
  const gardener = value(await fx.agents.create('ada', { name: 'Gardener' }))
  const cook = value(await fx.agents.create('ada', { name: 'Cook' }))
  const names: Record<string, string> = { [gardener.id]: 'Gardener', [cook.id]: 'Cook' }
  const channel = value(
    await fx.agents.createChannel('ada', {
      name: 'Kitchen garden',
      members: [gardener.id, cook.id],
      ...(host === 'second' ? { host: cook.id } : {}),
    }),
  )
  await fx.settle()
  const seat = (agent: Conversation) => seatId(channel.id, agent.id)
  return { fx, gardener, cook, names, channel, seat }
}

describe('a channel (ADR 0057)', () => {
  test('has the host answer a message that names nobody, and the agent named answer one that names it', async () => {
    const { fx, gardener, cook, names, channel, seat } = await meeting()
    value(await fx.agents.send('ada', channel.id, say('What do we plant?')))
    await fx.settle()
    value(await fx.agents.send('ada', channel.id, say('Cook, what do you need?')))
    await fx.settle()
    expect(said(await fx.items(channel.id), names)).toEqual([
      'person: What do we plant?',
      'Gardener: Gardener on: What do we plant?',
      'person: Cook, what do you need?',
      'Cook: Cook on: Cook, what do you need?',
    ])
    // Each agent answered once: the model ran once for each.
    const calls = fx.model.requests.map(runsAs)
    expect(calls.filter((id) => id === gardener.id)).toHaveLength(1)
    expect(calls.filter((id) => id === cook.id)).toHaveLength(1)
    // Each keeps its own journal, where the others' words are read, never their reasoning.
    const cooks = await fx.items(seat(cook))
    const read = cooks
      .filter((i) => i.kind === 'context')
      .map((i) => (i.kind === 'context' ? i.parts : []))
    expect(JSON.stringify(read)).toContain(
      'Gardener wrote in the channel: Gardener on: What do we plant?',
    )
    expect(cooks.some((i) => i.kind === 'reasoning' || i.kind === 'tool_call')).toBe(false)
    await fx.close()
  })

  test('gives the host a comment on a passage that names another agent (ADR 0073)', async () => {
    const { fx, names, channel } = await meeting()
    const about = passageIn(
      'Cook brings the soup.',
      { start: 0, end: 21 },
      { thing: 't', name: 'Who brings what', version: 1 },
    )
    const message = messageOf([{ about, text: 'Is it enough?' }])
    value(await fx.agents.send('ada', channel.id, say(message)))
    await fx.settle()
    const answers = said(await fx.items(channel.id), names).filter((it) => !it.startsWith('person'))
    // The agent reads the passage and the comment as the person sent them.
    expect(answers).toEqual([`Gardener: Gardener on: ${message}`])
    await fx.close()
  })

  test('takes the words of an agent of it as its own, and refuses those of a program or an agent outside it', async () => {
    const { fx, gardener, names, channel } = await meeting()
    const baker = value(await fx.agents.create('ada', { name: 'Baker' }))
    const refused = {
      ok: false,
      failure: { _tag: 'Forbidden', conversationId: channel.id },
    } as const
    expect(
      await fx.agents.send('ada', channel.id, say('Hi'), { from: { kind: 'program', name: 'x' } }),
    ).toEqual(refused)
    expect(
      await fx.agents.send('ada', channel.id, say('Hi'), {
        from: { kind: 'agent', agentId: baker.id, trust: 'known' },
      }),
    ).toEqual(refused)
    value(
      await fx.agents.send('ada', channel.id, say('Done here.'), {
        from: { kind: 'agent', agentId: gardener.id, trust: 'known' },
      }),
    )
    expect(said(await fx.items(channel.id), names)).toEqual(['Gardener: Done here.'])
    await fx.close()
  })

  test('lets the person change the host', async () => {
    const { fx, cook, names, channel } = await meeting()
    value(await fx.agents.changeChannel('ada', channel.id, { host: cook.id }))
    value(await fx.agents.send('ada', channel.id, say('Anyone?')))
    await fx.settle()
    expect(said(await fx.items(channel.id), names)).toEqual([
      'person: Anyone?',
      'Cook: Cook on: Anyone?',
    ])
    await fx.close()
  })

  test('gives an agent that joins what was said before it came', async () => {
    const { fx, channel, names, seat } = await meeting()
    value(await fx.agents.send('ada', channel.id, say('The beans are in.')))
    await fx.settle()
    const baker = value(await fx.agents.create('ada', { name: 'Baker' }))
    names[baker.id] = 'Baker'
    value(await fx.agents.changeChannel('ada', channel.id, { add: [baker.id] }))
    await fx.settle()
    const welcome = JSON.stringify(await fx.items(seat(baker)))
    expect(welcome).toContain('The person: The beans are in.')
    expect(welcome).toContain('Gardener: Gardener on: The beans are in.')
    value(await fx.agents.send('ada', channel.id, say('Baker, bread?')))
    await fx.settle()
    expect(said(await fx.items(channel.id), names).at(-1)).toBe('Baker: Baker on: Baker, bread?')
    await fx.close()
  })

  test("rewrites every agent's journal when the person changes a message, and shows their own again with the earlier branch", async () => {
    const { fx, gardener, cook, names, channel, seat } = await meeting()
    value(await fx.agents.send('ada', channel.id, say('Plant beans.')))
    await fx.settle()
    const first = (await fx.items(channel.id)).find((i) => i.kind === 'message')!
    value(
      await fx.agents.rewrite('ada', channel.id, { itemId: first.id, parts: say('Plant peas.') }),
    )
    await fx.settle()
    expect(said(await fx.items(channel.id), names)).toEqual([
      'person: Plant peas.',
      'Gardener: Gardener on: Plant peas.',
    ])
    for (const agent of [gardener, cook]) {
      const journal = JSON.stringify(await fx.items(seat(agent)))
      expect(journal).toContain('Plant peas.')
      expect(journal).not.toContain('Plant beans.')
    }
    // The earlier version of the channel shows each agent's earlier journal again.
    value(await fx.agents.chooseBranch('ada', channel.id, 0))
    await fx.settle()
    expect(said(await fx.items(channel.id), names)[0]).toBe('person: Plant beans.')
    for (const agent of [gardener, cook])
      expect(JSON.stringify(await fx.items(seat(agent)))).toContain('Plant beans.')
    await fx.close()
  })

  test('stays when an agent of it is erased, and another agent becomes its host', async () => {
    const { fx, gardener, cook, channel } = await meeting()
    value(await fx.agents.trash('ada', gardener.id))
    value(await fx.agents.erase('ada', gardener.id))
    const kept = value(await fx.agents.get('ada', channel.id))
    expect(kept.place).toMatchObject({ kind: 'channel', members: [cook.id], host: cook.id })
    await fx.close()
  })
})

describe('agents that talk to each other (ADR 0057)', () => {
  test('talk in a conversation of their own, whose host began it, and stop at the limit until the person lets them go on', async () => {
    const fx = await agentsFixture({
      script: (request) => reply(`and ${lastText(request)}`.slice(0, 60)),
    })
    const lead = value(await fx.agents.create('ada', { name: 'Lead' }))
    const helper = value(await fx.agents.create('ada', { name: 'Helper' }))
    const between = value(
      await fx.agents.writeToAgent(
        'ada',
        lead.id,
        helper.id,
        say('Can you sort the seeds?'),
        'known',
      ),
    )
    await fx.settle()
    expect(between.place).toMatchObject({ kind: 'channel', between: true, host: lead.id })
    const channel = value(await fx.agents.get('ada', between.id))
    const place = channel.place?.kind === 'channel' ? channel.place : null
    // They answered each other until the limit, and the last reply waits for the person.
    expect(place?.replies).toBe(REPLY_LIMIT)
    expect(place?.held?.to).toEqual([place?.held?.from === lead.id ? helper.id : lead.id])
    const before = fx.model.requests.length
    expect(before).toBe(REPLY_LIMIT - 1)
    // Writing to the same agent again goes on in the same conversation.
    const again = value(
      await fx.agents.writeToAgent('ada', lead.id, helper.id, say('Thanks'), 'known'),
    )
    expect(again.id).toBe(between.id)
    // The message of an agent is never the person's: the helper read it as the lead's.
    const helperSeat = await fx.items(seatId(between.id, helper.id))
    const first = helperSeat.find((i) => i.kind === 'agent_message' || i.kind === 'message')
    expect(first).toMatchObject({ kind: 'agent_message', agent: lead.id, trust: 'known' })
    await fx.close()
  })

  test('end their exchange when the agent that receives a message chooses not to answer it', async () => {
    const fx = await agentsFixture({
      script: (request, n) => {
        const last = request.view.at(-1)
        // The helper reads the lead's message and, on its own, stays silent; the words it writes
        // after that are for its own conversation, not for the lead.
        if (last?.kind === 'tool_result') return reply('Nothing to add, so I leave it there.')
        return n === 0 ? callTool('c1', STAY_SILENT) : reply('and on')
      },
    })
    const lead = value(await fx.agents.create('ada', { name: 'Lead' }))
    const helper = value(await fx.agents.create('ada', { name: 'Helper' }))
    const between = value(
      await fx.agents.writeToAgent('ada', lead.id, helper.id, say('Thanks, that is all.'), 'known'),
    )
    await fx.settle()
    const names = { [lead.id]: 'Lead', [helper.id]: 'Helper' }
    // The exchange ended there: no reply was posted, and the lead was not woken again.
    expect(said(await fx.items(between.id), names)).toEqual(['Lead: Thanks, that is all.'])
    expect(fx.model.requests.map(runsAs).every((id) => id === helper.id)).toBe(true)
    const place = value(await fx.agents.get('ada', between.id)).place
    expect(place).toMatchObject({ kind: 'channel', held: null })
    await fx.close()
  })

  test('still answer the person, who waits for an answer, when the agent asks to stay silent', async () => {
    const fx = await agentsFixture({
      script: (request, n) =>
        n === 0 ? callTool('c1', STAY_SILENT) : reply(`Here: ${lastText(request).slice(0, 30)}`),
    })
    const lead = value(await fx.agents.create('ada', { name: 'Lead' }))
    const helper = value(await fx.agents.create('ada', { name: 'Helper' }))
    const channel = value(
      await fx.agents.createChannel('ada', {
        name: 'Seeds',
        members: [lead.id, helper.id],
        host: lead.id,
      }),
    )
    await fx.settle()
    value(await fx.agents.send('ada', channel.id, say('Lead, what do we sow?')))
    await fx.settle()
    const lines = said(await fx.items(channel.id), { [lead.id]: 'Lead', [helper.id]: 'Helper' })
    expect(lines).toHaveLength(2)
    expect(lines[1]).toStartWith('Lead: Here:')
    await fx.close()
  })

  test('tell the agent it may stay silent, in its tools and where it joins', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    const lead = value(await fx.agents.create('ada', { name: 'Lead' }))
    const helper = value(await fx.agents.create('ada', { name: 'Helper' }))
    const between = value(
      await fx.agents.writeToAgent('ada', lead.id, helper.id, say('Hi'), 'known'),
    )
    await fx.settle()
    const request = fx.model.requests.find((r) => runsAs(r) === helper.id)
    expect(request?.tools.map((t) => t.name)).toContain(STAY_SILENT)
    const joined = (await fx.items(seatId(between.id, helper.id))).filter(
      (i) => i.kind === 'context',
    )
    expect(JSON.stringify(joined)).toContain(STAY_SILENT)
    // An agent that talks to the person alone has no message of another agent to leave unanswered.
    const alone = value(await fx.agents.create('ada', { name: 'Alone' }))
    value(await fx.agents.send('ada', alone.id, say('hello')))
    await fx.settle()
    const own = fx.model.requests.find((r) => r.conversationId === alone.id)
    expect(own?.tools.map((t) => t.name)).not.toContain(STAY_SILENT)
    await fx.close()
  })

  test('go on once the person lets them', async () => {
    const fx = await agentsFixture({ script: () => reply('and on') })
    const lead = value(await fx.agents.create('ada', { name: 'Lead' }))
    const helper = value(await fx.agents.create('ada', { name: 'Helper' }))
    const between = value(
      await fx.agents.writeToAgent('ada', lead.id, helper.id, say('Go'), 'known'),
    )
    await fx.settle()
    const held = fx.model.requests.length
    value(await fx.agents.letGoOn('ada', between.id))
    await fx.settle()
    // They went on for another round of replies, up to the limit again.
    expect(fx.model.requests.length).toBe(held + REPLY_LIMIT)
    await fx.close()
  })
})

describe('how the person arranges their list (ADR 0057)', () => {
  test('puts a conversation in a folder, among the favorites, or hides it, and nothing else changes', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    const agent = value(await fx.agents.create('ada', { name: 'Papers' }))
    const arranged = value(
      await fx.agents.arrange('ada', agent.id, { folder: ' Home ', favorite: true }),
    )
    expect(arranged).toMatchObject({ folder: 'Home', favorite: true, hidden: false })
    const hidden = value(await fx.agents.arrange('ada', agent.id, { hidden: true, folder: '' }))
    expect(hidden).toMatchObject({ folder: null, favorite: true, hidden: true })
    expect({ ...hidden, folder: null, favorite: false, hidden: false } as unknown).toEqual(agent)
    expect(await fx.agents.arrange('bob', agent.id, { hidden: true })).toMatchObject({
      ok: false,
      failure: { _tag: 'Forbidden' },
    })
    await fx.close()
  })
})
