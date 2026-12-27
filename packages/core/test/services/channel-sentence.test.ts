// A sentence of the person answers the request of a Wicamarade that waits in a channel as it does
// in a room (ADR 0063): the sentence goes to the Wicamarade that asks, named or the only one that
// waits, the request ends at once, and that Wicamarade reads the sentence. Through a whole Wica,
// its real rules and a scripted model.

import { afterEach, expect, test } from 'bun:test'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { asPerson } from '../../src/authz/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
let t: Whole
let channel = ''
let turn = 0
afterEach(() => t.close())

const wordsOf = (item: unknown) =>
  JSON.stringify((item as { parts?: unknown } | undefined)?.parts ?? '')

/**
 * A channel of “Vie perso”, its host, and “Papers”. Told `SEND <text>`, either sends `<text>` to the
 * other one, a call that asks the person; told anything else, it answers.
 */
async function open() {
  turn = 0
  t = await whole({
    script: (request) => {
      const last = request.view.at(-1)
      const said = wordsOf(request.view.findLast((item) => item.kind === 'message'))
      const sent = /SEND ([^"]+)/u.exec(said)?.[1]
      const seat = request.conversationId
      const to = seat.endsWith(`:${t.agent}`) ? t.other : t.agent
      if (last?.kind === 'message' && sent !== undefined)
        return callTool(`call_${++turn}`, 'use_wica_tool', {
          tool: 'send_to_conversation',
          input: { conversation: to, text: sent },
        })
      return reply(last?.kind === 'message' ? 'Understood.' : 'Done.')
    },
  })
  const made = await t.wica.agents.createChannel('ada', {
    name: 'Kitchen garden',
    members: [t.agent, t.other],
    host: t.agent,
  })
  if (!made.ok) throw new Error('no channel')
  channel = made.value.id
  await t.settle()
}
const does = async <A>(name: string, input: object) => {
  const result = await t.wica.services.byPerson(ada, name, input)
  expect(result ?? {}).not.toHaveProperty('error')
  return result as A
}
const tell = async (text: string) => {
  await does('send_to_conversation', { conversation: channel, text })
  await t.settle()
}
/** The agents whose seat of the channel asks the person now. */
const asking = async () =>
  (await does<{ requests: { caller: string }[] }>('list_requests', {})).requests
    .map(({ caller }) => caller)
    .filter((caller) => caller.startsWith(`agent:${channel}:`))
    .map((caller) => caller.split(':').at(-1))
    .toSorted()
/** How many times the model ran as the agent's seat of the channel. */
const ran = (agent: string) =>
  t.model.requests.filter((request) => request.conversationId === `${channel}:${agent}`).length
/** Whether the model, running as the agent's seat of the channel, read `words` as a message. */
const read = (agent: string, words: string) =>
  t.model.requests.some(
    (request) =>
      request.conversationId === `${channel}:${agent}` &&
      request.view.some((item) => item.kind === 'message' && wordsOf(item).includes(words)),
  )

test('a sentence that names nobody answers the request of the only Wicamarade that waits, and it reads it, not the host', async () => {
  await open()
  await tell('Papers, SEND hello')
  expect(await asking()).toEqual([t.other])
  const hostRan = ran(t.agent)
  await tell('Yes, go ahead')
  // The request ended at once, and the one that asked read the sentence.
  expect(await asking()).toEqual([])
  expect(read(t.other, 'Yes, go ahead')).toBe(true)
  // The host did not answer a sentence that was for another.
  expect(ran(t.agent)).toBe(hostRan)
  expect(read(t.agent, 'Yes, go ahead')).toBe(false)
})

test('a sentence that names the one that asks answers its request', async () => {
  await open()
  await tell('Papers, SEND hello')
  await tell('Papers, yes go ahead')
  expect(await asking()).toEqual([])
  expect(read(t.other, 'Papers, yes go ahead')).toBe(true)
})

test('a sentence that names nobody answers none when several wait: the person says which', async () => {
  await open()
  await tell('Papers, SEND hello')
  await tell('Vie perso, SEND hi')
  expect(await asking()).toEqual([t.agent, t.other].toSorted())
  await tell('Yes, go ahead')
  expect(await asking()).toEqual([t.agent, t.other].toSorted())
})
