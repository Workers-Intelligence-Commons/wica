import { describe, expect, test } from 'bun:test'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import type { Conversation } from '../../src/agents/port.ts'
import { agentsFixture, texts } from './fixture.ts'

const say = (text: string) => [{ type: 'text' as const, text }]
const DAY = 86_400_000

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

/** A sub-agent of `parent`, as lineage creates it. */
const subAgent = (parent: Conversation, id: string): Conversation => ({
  ...parent,
  id,
  agent: 'sub-agent',
  parentId: parent.id,
  title: `Helper ${id}`,
  webhookToken: null,
})

describe('the trash', () => {
  test('holds a deleted agent, which takes no input and whose timer and address wait until it comes back', async () => {
    const fx = await agentsFixture({ script: () => reply('Done.') })
    const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
    const token = value(await fx.agents.newWebhook('ada', agent.id))
    value(await fx.agents.setTimer('ada', agent.id, { note: 'check the mail', inMinutes: 10 }))
    const trashed = value(await fx.agents.trash('ada', agent.id))
    expect(trashed.deletedAt).toEqual(fx.clock.now)
    expect(value(await fx.agents.list('ada'))).toEqual([])
    expect(value(await fx.agents.trashed('ada')).map((c) => c.id)).toEqual([agent.id])
    expect(await fx.agents.send('ada', agent.id, say('Hello'))).toEqual({
      ok: false,
      failure: { _tag: 'InTrash', conversationId: agent.id },
    })
    expect(value(await fx.agents.receiveWebhook(token, '{}', 'r1'))).toBe(false)
    fx.clock.advance(20 * 60_000)
    value(await fx.agents.tick())
    await fx.settle()
    expect(texts(await fx.items(agent.id))).toEqual([])

    expect(value(await fx.agents.restore('ada', agent.id)).deletedAt).toBeNull()
    expect(value(await fx.agents.trashed('ada'))).toEqual([])
    value(await fx.agents.tick())
    await fx.settle()
    // The timer missed while the agent was in the trash fires once it is back.
    expect(texts(await fx.items(agent.id))).toEqual(['assistant: Done.'])
    expect(value(await fx.agents.receiveWebhook(token, '{}', 'r2'))).toBe(true)
    await fx.close()
  })

  test('takes the sub-agents with their agent, and lists only the agent', async () => {
    const fx = await agentsFixture({ script: () => reply('x') })
    const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
    value(await fx.store.createConversation(subAgent(agent, `${agent.id}/c1`)))
    value(await fx.agents.trash('ada', agent.id))
    expect(value(await fx.agents.trashed('ada')).map((c) => c.id)).toEqual([agent.id])
    expect(value(await fx.store.conversation(`${agent.id}/c1`))?.deletedAt).toEqual(fx.clock.now)
    value(await fx.agents.restore('ada', agent.id))
    expect(value(await fx.store.conversation(`${agent.id}/c1`))?.deletedAt).toBeNull()
    await fx.close()
  })

  test('brings a sub-agent back with the agent above it, so that emptying the trash keeps both', async () => {
    const fx = await agentsFixture({ script: () => reply('x') })
    const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
    const childId = `${agent.id}/c1`
    value(await fx.store.createConversation(subAgent(agent, childId)))
    // Deleted on its own first, the sub-agent shows in the trash beside its agent.
    value(await fx.agents.trash('ada', childId))
    fx.clock.advance(60_000)
    value(await fx.agents.trash('ada', agent.id))
    expect(value(await fx.agents.trashed('ada')).map((c) => c.id)).toEqual([agent.id, childId])
    value(await fx.agents.restore('ada', childId))
    expect(value(await fx.agents.trashed('ada'))).toEqual([])
    expect(value(await fx.store.conversation(agent.id))?.deletedAt).toBeNull()
    fx.clock.advance(31 * DAY)
    value(await fx.agents.tick())
    expect(value(await fx.store.conversation(childId))?.deletedAt).toBeNull()
    expect(value(await fx.store.conversation(agent.id))).not.toBeNull()
    await fx.close()
  })

  test('erases at once only what is in it, with its sub-agents, its journal and the titles of the index', async () => {
    const fx = await agentsFixture({ script: () => reply('The papers are in order.') })
    const agent = value(await fx.agents.create('ada', { name: 'Secret plans' }))
    const child = subAgent(agent, `${agent.id}/c1`)
    value(await fx.store.createConversation(child))
    value(await fx.agents.send('ada', agent.id, say('Sort the papers')))
    await fx.settle()
    expect(await fx.agents.erase('ada', agent.id)).toEqual({
      ok: false,
      failure: { _tag: 'NotInTrash', conversationId: agent.id },
    })
    value(await fx.agents.trash('ada', agent.id))
    expect(await fx.agents.erase('bob', agent.id)).toEqual({
      ok: false,
      failure: { _tag: 'Forbidden', conversationId: agent.id },
    })
    value(await fx.agents.erase('ada', agent.id))
    expect(value(await fx.agents.find(agent.id))).toBeNull()
    expect(value(await fx.agents.find(child.id))).toBeNull()
    expect(await fx.items(agent.id)).toEqual([])
    const index = value(await fx.log.snapshot(indexStream('ada')))
    expect(index.entries).toEqual([])
    // A reader of the index reloads, and the history it would read holds no title any more.
    expect(value(await fx.log.read(indexStream('ada'), 0, 100))).toEqual({ kind: 'reload' })
    await fx.close()
  })

  test('is emptied by the tick after 30 days, which says when it next has something to erase', async () => {
    const fx = await agentsFixture({ script: () => reply('x') })
    const old = value(await fx.agents.startConversation('ada', 'Old'))
    const recent = value(await fx.agents.startConversation('ada', 'Recent'))
    value(await fx.agents.trash('ada', old.id))
    fx.clock.advance(DAY)
    value(await fx.agents.trash('ada', recent.id))
    const recentGoesAt = new Date(fx.clock.now.getTime() + 30 * DAY)
    fx.clock.advance(28 * DAY)
    expect(value(await fx.agents.tick())).toEqual(new Date(recentGoesAt.getTime() - DAY))
    fx.clock.advance(DAY)
    expect(value(await fx.agents.tick())).toEqual(recentGoesAt)
    expect(value(await fx.agents.find(old.id))).toBeNull()
    expect(value(await fx.agents.find(recent.id))).not.toBeNull()
    fx.clock.advance(DAY)
    expect(value(await fx.agents.tick())).toBeNull()
    expect(value(await fx.agents.everything('ada'))).toEqual([])
    await fx.close()
  })
})

describe('a conversation in the trash', () => {
  test('is neither renamed, stopped, rewritten nor given an agent, and no agent reads it', async () => {
    let secretId = ''
    const fx = await agentsFixture({
      script: (request, n) =>
        request.conversationId === secretId
          ? reply('The code is 1234.')
          : n === 1
            ? callTool('c1', 'read_conversation', { id: secretId })
            : reply('Done.'),
    })
    const secret = value(await fx.agents.startConversation('ada', 'Secret'))
    secretId = secret.id
    value(await fx.agents.send('ada', secret.id, say('Keep the code.')))
    await fx.settle()
    const message = (await fx.items(secret.id)).find((i) => i.kind === 'message')
    value(await fx.agents.trash('ada', secret.id))
    const inTrash = { ok: false, failure: { _tag: 'InTrash', conversationId: secret.id } } as const
    const edit = { itemId: message?.id ?? '', parts: say('Changed.') }
    expect(await fx.agents.rewrite('ada', secret.id, edit)).toEqual(inTrash)
    expect(await fx.agents.rewrite('ada', secret.id, { itemId: message?.id ?? '' })).toEqual(
      inTrash,
    )
    expect(await fx.agents.rename('ada', secret.id, 'Other')).toEqual(inTrash)
    expect(await fx.agents.setStopped('ada', secret.id, true)).toEqual(inTrash)
    expect(await fx.agents.giveAgent('ada', secret.id, { name: 'Keeper' })).toEqual(inTrash)
    // Nothing was copied out of the trash.
    expect(value(await fx.agents.everything('ada')).map((c) => c.id)).toEqual([secret.id])

    const reader = value(await fx.agents.create('ada', { name: 'Reader' }))
    value(await fx.agents.send('ada', reader.id, say('Read it.')))
    await fx.settle()
    const result = (await fx.items(reader.id)).find((i) => i.kind === 'tool_result')
    expect(result?.kind === 'tool_result' && result.isError).toBe(true)
    expect(JSON.stringify(await fx.items(reader.id))).not.toContain('1234')
    await fx.close()
  })
})

describe("an owner's erasure", () => {
  test('erases every conversation of the owner, in the trash or not, their settings and their index, and nobody else', async () => {
    const fx = await agentsFixture({ script: () => reply('x') })
    const agent = value(await fx.agents.create('ada', { name: 'Paperwork' }))
    value(await fx.store.createConversation(subAgent(agent, `${agent.id}/c1`)))
    const loose = value(await fx.agents.startConversation('ada', 'Tax'))
    value(await fx.agents.trash('ada', loose.id))
    const bobs = value(await fx.agents.create('bob', { name: 'Garden' }))
    value(await fx.agents.setPermissionRules('ada', [{ tool: 'notion__*', answer: 'allow' }]))
    value(await fx.agents.eraseOwner('ada'))
    await fx.settle()
    expect(value(await fx.agents.everything('ada'))).toEqual([])
    expect(value(await fx.agents.permissionRules('ada'))).toEqual([])
    expect(value(await fx.agents.notificationSettings('ada')).targets).toEqual([])
    expect(value(await fx.log.snapshot(indexStream('ada')))).toEqual({ head: 0, entries: [] })
    expect(value(await fx.agents.everything('bob')).map((c) => c.id)).toEqual([bobs.id])
    // Running it again finds nothing left, and changes nothing.
    value(await fx.agents.eraseOwner('ada'))
    await fx.close()
  })
})
