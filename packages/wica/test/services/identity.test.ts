// A call that arrives again acts once, and is never taken for another one (ADR 0056): after the
// person rewrites the conversation, whose model may number its calls the same way again, and after
// a process stopped in the middle of a call.

import { afterEach, expect, test } from 'bun:test'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { asPerson } from '../../src/authz/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
let t: Whole | undefined
afterEach(async () => {
  await t?.close()
  t = undefined
})

/** What the interface does for Ada. */
const does = async <A>(name: string, input: object) => {
  const result = await t!.wica.services.byPerson(ada, name, input)
  expect(result).not.toHaveProperty('error')
  return result as A
}
const items = async () =>
  (
    await does<{ items: { id: string; kind: string }[] }>('read_messages', {
      conversation: t!.agent,
    })
  ).items
const names = async () =>
  (await does<{ agents: { name: string }[] }>('list_agents', {})).agents
    .map(({ name }) => name)
    .filter((name) => !['Vie perso', 'Papers'].includes(name))
    .toSorted()

test('a model that numbers its calls the same way after a rewrite makes new calls', async () => {
  const wanted = ['One', 'One', 'Two']
  let turn = 0
  t = await whole({
    script: (request) =>
      JSON.stringify(request).slice(-400).includes('GO')
        ? callTool('call_1', 'use_wica_tool', {
            tool: 'create_agent',
            input: { name: wanted[turn++] },
          })
        : reply('Done.'),
  })
  await does('set_rules', { rules: [{ tool: 'create_agent', answer: 'allow' }] })
  await does('send_to_conversation', { conversation: t.agent, text: 'GO' })
  await t.settle()
  expect(await names()).toEqual(['One'])
  // The person erases it, then has the reply made again: the model asks the same thing again.
  const { agents } = await does<{ agents: { id: string; name: string }[] }>('list_agents', {})
  const one = agents.find(({ name }) => name === 'One')?.id
  await does('trash_conversation', { conversation: one })
  await does('erase_conversation', { conversation: one })
  expect(await names()).toEqual([])
  for (const expected of [['One'], ['One', 'Two']]) {
    const message = (await items()).find(({ kind }) => kind === 'message')
    await does('rewrite_conversation', { conversation: t.agent, itemId: message?.id, text: 'GO' })
    await t.settle()
    expect(await names()).toEqual(expected)
  }
})

test('what waited in the part a rewrite removed no longer waits, and the rest goes on', async () => {
  let turn = 0
  t = await whole({
    script: (request) =>
      JSON.stringify(request).slice(-400).includes('GO')
        ? callTool(`call_${++turn}`, 'use_wica_tool', {
            tool: 'create_agent',
            input: { name: `Agent ${turn}` },
          })
        : reply('Done.'),
  })
  const waiting = async () =>
    (await does<{ requests: { callId: string }[] }>('list_requests', {})).requests.map(
      ({ callId }) => callId,
    )
  for (const text of ['GO', 'and GO']) {
    await does('send_to_conversation', { conversation: t.agent, text })
    await t.settle()
  }
  const [first, second] = (await items()).filter(({ kind }) => kind === 'message')
  // The second message answered the first request with its sentence (ADR 0056), so what waits now
  // is the call the agent made after reading it.
  expect(await waiting()).toEqual(['call_2'])
  expect(first?.id).not.toBe(second?.id)
  await does('rewrite_conversation', { conversation: t.agent, itemId: first?.id, text: 'Hello' })
  await t.settle()
  expect(await waiting()).toEqual([])
})

test('a call whose process stopped in the middle never acts a second time', async () => {
  t = await whole()
  await does('set_rules', { rules: [{ tool: 'create_agent', answer: 'allow' }] })
  const caller = await t.caller(t.agent, 'cut')
  const input = { name: 'Cut short' }
  const at = t.now()
  // What the process that stopped left: the call under way, and no result.
  const kept = await t.ports.calls.open({
    caller: caller.caller,
    callId: 'cut',
    person: 'ada',
    rights: null,
    service: 'create_agent',
    input,
    status: 'running',
    wait: null,
    state: null,
    joint: false,
    reason: null,
    result: null,
    createdAt: at,
    updatedAt: at,
  })
  expect(kept.ok).toBe(true)
  for (let i = 0; i < 2; i++)
    expect(await t.wica.services.call(caller, 'create_agent', input)).toMatchObject({
      type: 'refused',
      refusal: { reason: expect.stringContaining('may have acted or not') },
    })
  expect(await names()).toEqual([])
})
