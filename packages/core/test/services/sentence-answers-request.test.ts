// A person who writes to an agent while one of its requests waits for them answers that request
// with their sentence (ADR 0096): the wait ends at once, the call is not made, and the agent reads the
// sentence. Whatever it says, the same call made again asks again. What the person must always answer
// themselves still waits for the button. Through a whole Wica, its real rules and a scripted model.

import { afterEach, expect, test } from 'bun:test'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { asPerson } from '../../src/authz/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
let t: Whole
let turn = 0
afterEach(() => t.close())

const wordsOf = (item: unknown) =>
  JSON.stringify((item as { parts?: unknown } | undefined)?.parts ?? '')

/**
 * Wica whose agents, told `SEND <text>`, send `<text>` to “Papers”, told `ERASE`, erase “Papers”
 * (a call that always asks the person), and who, once their request was answered by a sentence,
 * make the same call again when that sentence says AGAIN, another one when it says OTHER, and
 * otherwise answer.
 */
async function open() {
  turn = 0
  t = await whole({
    script: (request) => {
      const message = request.view.findLast((item) => item.kind === 'message')
      const said = wordsOf(message)
      const last = request.view.at(-1)
      const send = (text: string) =>
        callTool(`call_${++turn}`, 'use_wica_tool', {
          tool: 'send_to_conversation',
          input: { conversation: t.other, text },
        })
      if (last?.kind !== 'message') return reply('Done.')
      const sent = /SEND ([^"]+)/u.exec(said)?.[1]
      if (sent !== undefined) return send(sent)
      if (said.includes('AGAIN') || said.includes('OTHER')) {
        const asked = request.view.findLast((item) => item.kind === 'tool_call')
        const was = (asked as { input?: { input?: { text?: string } } } | undefined)?.input?.input
          ?.text
        return send(said.includes('AGAIN') && was !== undefined ? was : 'Something else')
      }
      if (said.includes('ERASE'))
        return callTool(`call_${++turn}`, 'use_wica_tool', {
          tool: 'erase_conversation',
          input: { conversation: t.other },
        })
      return reply('Understood.')
    },
  })
}
const does = async <A>(name: string, input: object) => {
  const result = await t.wica.services.byPerson(ada, name, input)
  expect(result ?? {}).not.toHaveProperty('error')
  return result as A
}
const tell = async (text: string, agent = t.agent) => {
  await does('send_to_conversation', { conversation: agent, text })
  await t.settle()
}
const waiting = async () =>
  (
    await does<{ requests: { caller: string; callId: string }[] }>('list_requests', {})
  ).requests.filter(({ caller }) => caller === `agent:${t.agent}`)
/** The texts Papers was sent, by the calls that ran. */
const received = async () =>
  (
    await does<{ items: { kind: string; text?: string }[] }>('read_messages', {
      conversation: t.other,
    })
  ).items.flatMap((item) => (item.kind === 'message' ? [item.text] : []))

test('a sentence answers the request that waits: the wait ends at once and the agent reads it', async () => {
  await open()
  await tell('SEND Hello')
  expect(await waiting()).toHaveLength(1)
  await tell('Please do not, thanks')
  expect(await waiting()).toHaveLength(0)
  // The call was not made, and the agent answered the sentence.
  expect(await received()).toEqual([])
  const { items } = await does<{ items: { kind: string; text?: string }[] }>('read_messages', {
    conversation: t.agent,
  })
  expect(items.flatMap((item) => (item.kind === 'answer' ? [item.text] : []))).toEqual([
    'Understood.',
  ])
})

test('no sentence allows the call: made again, it asks again, and only the button makes it', async () => {
  await open()
  await tell('SEND Hello')
  // The agent takes each sentence for an agreement, and makes the very same call.
  for (const yes of ['AGAIN, yes go ahead', 'AGAIN, I said yes, I allow it']) {
    const [before] = await waiting()
    await tell(yes)
    const now = await waiting()
    expect(now).toHaveLength(1)
    expect(now[0]!.callId).not.toBe(before!.callId)
    expect(await received()).toEqual([])
  }
  const [asked] = await waiting()
  await does('decide_call', {
    conversation: t.agent,
    callId: asked!.callId,
    decision: { answer: 'allow' },
  })
  await t.settle()
  expect(await received()).toEqual(['Hello'])
  expect(await waiting()).toHaveLength(0)
})

test('a different call after a sentence still asks', async () => {
  await open()
  await tell('SEND Hello')
  await tell('OTHER, yes go ahead')
  expect(await received()).toEqual([])
  expect(await waiting()).toHaveLength(1)
})

test('a call that always needs the person still waits for the button after a sentence', async () => {
  await open()
  await tell('ERASE')
  const asked = await waiting()
  expect(asked).toHaveLength(1)
  await tell('Yes, go ahead')
  // The same request still waits, and Papers is still there.
  expect(await waiting()).toEqual(asked)
  const found = await t.wica.agents.find(t.other)
  expect(found.ok && found.value !== null).toBe(true)
})
