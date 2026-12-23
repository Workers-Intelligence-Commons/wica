// The services of channels (ADR 0057), as an agent and the person call them through Wica: agents
// write to one another and make channels under the default rules, and only the person chooses a
// channel's host and lets agents go on after the limit.

import { afterEach, expect, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
const worlds: Whole[] = []
afterEach(async () => {
  for (const t of worlds.splice(0)) {
    await t.settle()
    await t.close()
  }
})

async function world() {
  const t = await whole()
  worlds.push(t)
  return t
}

const doneValue = (called: unknown) => {
  expect(called).toMatchObject({ type: 'done' })
  return (called as { value: Record<string, unknown> }).value
}

test('an agent writes to another one, under the default rules, in a conversation the person can read', async () => {
  const t = await world()
  const caller = await t.caller(t.agent, 'c1')
  const written = doneValue(
    await t.wica.services.call(caller, 'write_to_agent', {
      agent: t.other,
      text: 'Sort the receipts.',
    }),
  )
  await t.settle()
  const channel = (await t.wica.agents.get('ada', String(written.conversation))) as {
    ok: true
    value: { place: unknown; title: string }
  }
  expect(channel.value.place).toMatchObject({
    kind: 'channel',
    between: true,
    host: t.agent,
    members: [t.agent, t.other],
  })
  expect(channel.value.title).toBe('Vie perso and Papers')
  // The person reads it like any of their conversations.
  const read = await t.wica.services.byPerson(ada, 'read_messages', {
    conversation: written.conversation,
  })
  expect(JSON.stringify(read)).toContain('Sort the receipts.')
})

test('an agent makes a channel it is in, and adds agents, but the person chooses the host', async () => {
  const t = await world()
  const caller = await t.caller(t.agent, 'c1')
  const made = doneValue(
    await t.wica.services.call(caller, 'create_channel', { name: 'Taxes', agents: [t.other] }),
  )
  expect(made).toMatchObject({ agent: 'channel', members: [t.agent, t.other], host: t.agent })
  const host = await t.wica.services.call(await t.caller(t.agent, 'c2'), 'change_channel', {
    conversation: made.id,
    host: t.other,
  })
  expect(host).toMatchObject({ type: 'refused', refusal: { error: 'Forbidden' } })
  const byPerson = await t.wica.services.byPerson(ada, 'change_channel', {
    conversation: made.id,
    host: t.other,
  })
  expect(byPerson).toMatchObject({ host: t.other })
})

test('only the person lets the agents go on after the limit', async () => {
  const t = await world()
  const made = (await t.wica.services.byPerson(ada, 'create_channel', {
    name: 'Taxes',
    agents: [t.agent, t.other],
  })) as { id: string }
  const byAgent = await t.wica.services.call(await t.caller(t.agent, 'c1'), 'let_agents_go_on', {
    conversation: made.id,
  })
  expect(byAgent).toMatchObject({ type: 'refused', refusal: { error: 'Forbidden' } })
  expect(
    await t.wica.services.byPerson(ada, 'let_agents_go_on', { conversation: made.id }),
  ).toMatchObject({ id: made.id, held: false })
})

test('the agent that made another puts it away, which pauses and hides it', async () => {
  const t = await world()
  const caller = await t.caller(t.agent, 'c1')
  const helper = doneValue(await t.wica.services.call(caller, 'create_agent', { name: 'Helper' }))
  const away = doneValue(
    await t.wica.services.call(await t.caller(t.agent, 'c2'), 'put_away_agent', {
      agent: helper.id,
    }),
  )
  expect(away).toMatchObject({ stopped: true, hidden: true })
  // Another agent, which did not make it, waits for the person to allow it.
  const other = await t.wica.services.call(await t.caller(t.other, 'c3'), 'put_away_agent', {
    agent: t.agent,
  })
  expect(other).toMatchObject({ type: 'waiting' })
})

test('an agent stops the reply of an agent it made, and waits for the person for any other', async () => {
  const t = await world()
  const caller = await t.caller(t.agent, 'c1')
  const helper = doneValue(await t.wica.services.call(caller, 'create_agent', { name: 'Helper' }))
  const stop = await t.wica.services.call(await t.caller(t.agent, 'c2'), 'interrupt_conversation', {
    conversation: helper.id,
  })
  expect(stop).toMatchObject({ type: 'done' })
  const other = await t.wica.services.call(
    await t.caller(t.agent, 'c3'),
    'interrupt_conversation',
    {
      conversation: t.other,
    },
  )
  expect(other).toMatchObject({ type: 'waiting' })
})

test('the person arranges their list with a folder, a favorite and hiding', async () => {
  const t = await world()
  const arranged = await t.wica.services.byPerson(ada, 'arrange_conversation', {
    conversation: t.agent,
    folder: 'Home',
    favorite: true,
    hidden: true,
  })
  expect(arranged).toMatchObject({ folder: 'Home', favorite: true, hidden: true })
})

test('an agent finds and reads the channels it is in, and no other, nor what another agent and the person say', async () => {
  const t = await world()
  const channel = async (name: string, agents: string[]) =>
    ((await t.wica.services.byPerson(ada, 'create_channel', { name, agents })) as { id: string }).id
  const shared = await channel('Taxes together', [t.agent, t.other])
  const closed = await channel('Taxes apart', [t.other])
  let n = 0
  const call = async (service: string, input: object) =>
    t.wica.services.call(await t.caller(t.agent, `r${++n}`), service, input)

  const found = doneValue(await call('find_conversations', { query: 'TAXES' }))
  expect((found.conversations as { id: string }[]).map((c) => c.id)).toEqual([shared])
  expect(await call('read_messages', { conversation: shared })).toMatchObject({ type: 'done' })
  for (const conversation of [closed, t.other])
    expect(await call('read_messages', { conversation })).toMatchObject({
      type: 'refused',
      refusal: { error: 'Forbidden' },
    })
  // Their person reads them all.
  expect(
    await t.wica.services.byPerson(ada, 'read_messages', { conversation: closed }),
  ).toHaveProperty('items')
})

test('an agent puts those it makes in a folder without asking, and asks for any other room and for hiding', async () => {
  const t = await world()
  let n = 0
  const call = async (service: string, input: object) =>
    t.wica.services.call(await t.caller(t.agent, `f${++n}`), service, input)
  const made = doneValue(await call('create_agent', { name: 'Ledger', folder: ' Projects ' }))
  const listed = await t.wica.agents.get('ada', String(made.id))
  expect(listed).toMatchObject({ value: { folder: 'Projects' } })
  const moved = { conversation: made.id, folder: 'Code' }
  expect(doneValue(await call('arrange_conversation', moved))).toMatchObject({ folder: 'Code' })
  for (const asked of [
    { conversation: made.id, hidden: true },
    { conversation: t.other, folder: 'Code' },
  ])
    expect(await call('arrange_conversation', asked)).toMatchObject({ type: 'waiting' })
})
