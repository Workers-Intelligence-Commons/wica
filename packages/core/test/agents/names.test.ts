// ADR 0034: two agents of the same person never share a name, case and surrounding spaces
// ignored, whoever made them (ADR 0057), and the trash frees a name.

import { describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { agentsFixture } from './fixture.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

const taken = (name: string) => ({ ok: false, failure: { _tag: 'NameTaken', name } }) as const

describe("an agent's name", () => {
  test('is refused at creation when another agent of the person has it', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    const first = value(await fx.agents.create('ada', { name: '  Taxes ' }))
    expect(first.title).toBe('Taxes')
    expect(await fx.agents.create('ada', { name: 'taxes' })).toEqual(taken('taxes'))
    expect(await fx.agents.create('ada', { name: ' TAXES  ' })).toEqual(taken('TAXES'))
    // Another person, and another name, are free.
    value(await fx.agents.create('bob', { name: 'Taxes' }))
    value(await fx.agents.create('ada', { name: 'Taxes 2024' }))
    await fx.close()
  })

  test('is refused when a conversation is given an agent of a name taken', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    value(await fx.agents.create('ada', { name: 'a' }))
    const conversation = value(await fx.agents.startConversation('ada', 'Question'))
    expect(await fx.agents.giveAgent('ada', conversation.id, { name: 'A' })).toEqual(taken('A'))
    await fx.close()
  })

  test('is refused at renaming, except for the agent itself', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    value(await fx.agents.create('ada', { name: 'Taxes' }))
    const other = value(await fx.agents.create('ada', { name: 'Mail' }))
    expect(await fx.agents.rename('ada', other.id, 'taxes')).toEqual(taken('taxes'))
    expect(value(await fx.agents.rename('ada', other.id, 'MAIL ')).title).toBe('MAIL')
    // A conversation without agent takes any title.
    const conversation = value(await fx.agents.startConversation('ada', 'x'))
    expect(value(await fx.agents.rename('ada', conversation.id, 'Taxes')).title).toBe('Taxes')
    await fx.close()
  })

  test('counts the agents another agent made, as any other (ADR 0057)', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    const maker = value(await fx.agents.create('ada', { name: 'Boss' }))
    const byBoss = { kind: 'agent', conversationId: maker.id } as const
    const helper = value(await fx.agents.create('ada', { name: 'Helper' }, byBoss))
    expect(helper).toMatchObject({ agent: 'agent', madeBy: maker.id })
    expect(await fx.agents.create('ada', { name: 'helper' })).toEqual(taken('helper'))
    expect(await fx.agents.create('ada', { name: 'BOSS' }, byBoss)).toEqual(taken('BOSS'))
    await fx.close()
  })

  test('is freed by the trash, and asked again when restoring into a clash', async () => {
    const fx = await agentsFixture({ script: () => reply('ok') })
    const old = value(await fx.agents.create('ada', { name: 'Taxes' }))
    value(await fx.agents.trash('ada', old.id))
    const fresh = value(await fx.agents.create('ada', { name: 'taxes' }))
    expect(await fx.agents.restore('ada', old.id)).toEqual(taken('Taxes'))
    expect(await fx.agents.restore('ada', old.id, 'TAXES')).toEqual(taken('TAXES'))
    // Nothing came back.
    expect(value(await fx.agents.get('ada', old.id)).deletedAt).not.toBeNull()
    const back = value(await fx.agents.restore('ada', old.id, ' Old taxes '))
    expect(back).toMatchObject({ title: 'Old taxes', deletedAt: null })
    expect(value(await fx.agents.list('ada')).map((a) => a.title)).toEqual(['Old taxes', 'taxes'])
    expect(fresh.title).toBe('taxes')
    await fx.close()
  })
})
