// What waits for the person, as each reader gets it (ADR 0013, ADR 0060), and what "Always allow"
// on an agent's request does (ADR 0040, ADR 0056), through a whole Wica and its real permissions: the
// list of waiting requests never gives a secret, and the YOLO the person gives from a request lets
// the agents' next calls through, never a program's they asked to be asked about, and is offered
// only when nothing they do not choose would still ask.

import { afterEach, expect, test } from 'bun:test'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { HIDDEN, type LastingView } from '@workers-intelligence-commons/wica-client/api'
import { asPerson, type Principal } from '../../src/authz/port.ts'
import { AGENT_TOOLS } from '../../src/agents/tools.ts'
import { MACHINE_TOOLS } from '../../src/machines/tools.ts'
import { callerOfProgram } from '../../src/services.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
/** A secret Wica stores for Ada, such as a Connector's token. */
const SECRET = 'hunter2-very-secret'
/** A value that looks like a key, which Wica does not hold: it passes as written (ADR 0060). */
const TOKEN = 'ghp_abcdefghijklmnopqrstuvwxyz0123'

let t: Whole
let asked: ModelRequest[]
afterEach(() => t.close())

/**
 * Wica whose agents, told `SEND <text>`, send `<text>` to the agent “Papers”, and told `LIST`, list
 * what waits for the person.
 */
async function open() {
  asked = []
  let turn = 0
  t = await whole({
    script: (request) => {
      asked.push(request)
      const last = request.view.at(-1)
      const said = last?.kind === 'message' ? JSON.stringify(last) : ''
      const sent = /SEND ([^"]+)/u.exec(said)?.[1]
      if (sent !== undefined)
        return callTool(`call_${++turn}`, 'use_wica_tool', {
          tool: 'send_to_conversation',
          input: { conversation: t.other, text: sent },
        })
      if (said.includes('LIST'))
        return callTool(`call_${++turn}`, 'use_wica_tool', { tool: 'list_requests', input: {} })
      return reply('Done.')
    },
  })
}
const does = async <A>(name: string, input: object) => {
  const result = await t.wica.services.byPerson(ada, name, input)
  expect(result ?? {}).not.toHaveProperty('error')
  return result as A
}
/** A program with an API key, which Ada asked Wica to ask her about each time. */
async function program(): Promise<{ principal: Principal; token: string }> {
  const made = await does<{ key: { id: string }; token: string }>('create_api_key', {
    name: 'Garden script',
    unasked: 'pending',
  })
  return {
    token: made.token,
    principal: {
      kind: 'person',
      personId: 'ada',
      credential: 'api-key',
      rights: ['wica'],
      program: `key:${made.key.id}`,
    },
  }
}
/** Tells the agent `agent`, “Vie perso” by default, `text`, and gives the call that then waits. */
async function waiting(text: string, agent = t.agent): Promise<string> {
  await does('send_to_conversation', { conversation: agent, text })
  await t.settle()
  const { requests } = await does<{ requests: { caller: string; callId: string }[] }>(
    'list_requests',
    {},
  )
  const found = requests.findLast(({ caller }) => caller === `agent:${agent}`)
  if (found === undefined) throw new Error('nothing waits')
  return found.callId
}
const lasting = (callId: string, agent = t.agent) =>
  does<LastingView>('read_lasting_permission', { conversation: agent, callId })
const send = (principal: Principal, callId: string) =>
  t.wica.services.call(callerOfProgram(principal, callId), 'send_to_conversation', {
    conversation: t.other,
    text: 'Water the beans',
  })

test('no agent, program or page reads a secret in the list of what waits, and the person reads it on asking', async () => {
  await open()
  const kept = await t.secrets.write(
    { owner: { kind: 'person', personId: 'ada' }, name: 'connector:mail' },
    { kind: 'key', key: SECRET },
  )
  expect(kept.ok).toBe(true)
  const callId = await waiting(`SEND Log in with password: ${SECRET} and token ${TOKEN}`)
  const { principal, token } = await program()

  // Another agent lists what waits: its model reads the list without the secret.
  await does('send_to_conversation', { conversation: t.other, text: 'LIST' })
  await t.settle()
  const read = JSON.stringify(asked.at(-1)?.view.at(-1))
  expect(read).toContain('send_to_conversation')
  expect(read).toContain(HIDDEN)
  expect(read).not.toContain(SECRET)
  expect(read).toContain(TOKEN)

  // A program with a key reads the same list, then asks for the call itself.
  const bearer = { authorization: `Bearer ${token}` }
  const listed = await t.wica.app.request('/api/requests', { headers: bearer })
  const list = await listed.text()
  expect([listed.status, list.includes(callId), list.includes(HIDDEN)]).toEqual([200, true, true])
  expect(list).not.toContain(SECRET)
  expect(list).toContain(TOKEN)
  const caller = encodeURIComponent(`agent:${t.agent}`)
  const one = await t.wica.app.request(`/api/requests/${caller}/${callId}`, { headers: bearer })
  expect(one.status).toBe(200)
  expect(await one.text()).not.toContain(SECRET)

  // The person's own page gets the list without it, and the call whole when they ask.
  const theirs = JSON.stringify(await does('list_requests', {}))
  expect(theirs).toContain(HIDDEN)
  expect(theirs).not.toContain(SECRET)
  const shown = await does<{ call: { input: { text: string } } | null }>('read_waiting_request', {
    caller: `agent:${t.agent}`,
    callId,
  })
  expect(shown.call?.input.text).toBe(`Log in with password: ${SECRET} and token ${TOKEN}`)

  // A program's own request is hidden in the list too, and whole for the person alone.
  const said = { conversation: t.other, text: `password: ${SECRET}` }
  expect(
    await t.wica.services.call(callerOfProgram(principal, 'p1'), 'send_to_conversation', said),
  ).toMatchObject({ type: 'waiting' })
  const again = JSON.stringify(await does('list_requests', {}))
  expect(again).not.toContain(SECRET)
  const programCaller = `program:ada:${principal.kind === 'person' ? principal.program : ''}`
  expect(await does('read_waiting_request', { caller: programCaller, callId: 'p1' })).toEqual({
    call: { input: said },
  })
  await t.settle()
})

test('"Always allow" on an agent\'s request lets its next call through, and never a program the person is asked about', async () => {
  await open()
  const { principal } = await program()
  expect(await send(principal, 'p1')).toMatchObject({ type: 'waiting' })

  const first = await waiting('SEND Hello')
  const { allow: on, warned } = await lasting(first)
  expect({ on, warned }).toEqual({ on: { action: 'send_to_conversation' }, warned: false })
  await does('set_permission', { level: 'person', ...on, answer: 'yolo' })
  expect((await lasting(first)).warned).toBe(true)
  await does('decide_call', { conversation: t.agent, callId: first, decision: { answer: 'allow' } })
  await t.settle()

  // The agent's next call goes through without asking.
  await does('send_to_conversation', { conversation: t.agent, text: 'SEND Hello again' })
  await t.settle()
  const { requests } = await does<{ requests: { caller: string }[] }>('list_requests', {})
  expect(requests.map(({ caller }) => caller)).not.toContain(`agent:${t.agent}`)

  // The program's next message still waits for the person.
  expect(await send(principal, 'p2')).toMatchObject({ type: 'waiting' })
  await t.settle()
})

test('"Always allow" is offered only when nothing above the person still asks', async () => {
  await open()
  const free = await waiting('SEND One')
  expect((await lasting(free)).allow).toEqual({ action: 'send_to_conversation' })
  await does('decide_call', {
    conversation: t.agent,
    callId: free,
    decision: { answer: 'deny', reason: 'No.' },
  })
  await t.settle()

  // An agent that works for Acme, whose permissions come between this Wica's and Ada's.
  const { id: acme } = await does<{ id: string }>('create_agent', {
    name: 'Acme helper',
    organizationId: 'acme',
  })
  for (const [level, agent] of [
    ['instance', t.agent],
    ['organization', acme],
  ] as const) {
    const action = 'send_to_conversation'
    await does('set_permission', { level: 'instance', action, answer: 'above' })
    await does('set_permission', {
      level,
      ...(level === 'organization' ? { id: 'acme' } : {}),
      action,
      answer: 'ask',
    })
    const asking = await waiting(`SEND ${level}`, agent)
    const offered = await lasting(asking, agent)
    expect([level, offered.allow]).toEqual([level, null])
    // Ada may still refuse it for good: their No is stricter than what asks above them.
    expect(offered.refuse).toEqual({ action })
    const listed = await does<{ requests: { callId: string; wait: object }[] }>('list_requests', {})
    expect(listed.requests.find(({ callId }) => callId === asking)?.wait).toEqual({
      for: 'agreement',
    })
    await does('decide_call', {
      conversation: agent,
      callId: asking,
      decision: { answer: 'deny', reason: 'No.' },
    })
    await t.settle()
  }
})

const proposed = async (action: string) =>
  t.wica.services.call(await t.caller(t.agent, `p_${action}`), 'propose_change', {
    tool: 'set_permission',
    input: { action, answer: 'no' },
  })

test('"Always refuse" sets No where "Always allow" sets YOLO, and the next call is refused unasked', async () => {
  await open()
  const first = await waiting('SEND Hello')
  const { allow, refuse } = await lasting(first)
  expect(refuse).toEqual(allow)
  await does('set_permission', { level: 'person', ...refuse, answer: 'no' })
  await does('decide_call', {
    conversation: t.agent,
    callId: first,
    decision: { answer: 'deny', reason: 'Refused.' },
  })
  await t.settle()
  await does('send_to_conversation', { conversation: t.agent, text: 'SEND Hello again' })
  await t.settle()
  const { requests } = await does<{ requests: { caller: string }[] }>('list_requests', {})
  expect(requests.map(({ caller }) => caller)).not.toContain(`agent:${t.agent}`)
})

test('a person or their Wicamarade gives an answer for every tool a conversation has', async () => {
  await open()
  for (const { name } of [...AGENT_TOOLS, ...MACHINE_TOOLS])
    expect([
      name,
      await t.wica.services.byPerson(ada, 'set_permission', { action: name, answer: 'no' }),
    ]).not.toEqual([name, expect.objectContaining({ error: expect.anything() })])
  for (const { name } of [...AGENT_TOOLS, ...MACHINE_TOOLS])
    expect([name, await proposed(name)]).toMatchObject([name, { type: 'waiting' }])
  // A name no tool has is said, since it may be a mistake of the one that proposes it.
  expect(await proposed('machines_run')).toMatchObject({
    wait: { says: expect.stringContaining('no tool of Wica has this name') },
  })
})

const goAhead = async () =>
  (await does<{ agents: { id: string; yolo: boolean }[] }>('list_agents', {})).agents
    .filter(({ yolo }) => yolo)
    .map(({ id }) => id)
    .toSorted()

const set = (at: object, answer: string) => does('set_permission', { ...at, answer })

test('the list of Wicamarades says which go ahead without asking, as the levels above allow', async () => {
  await open()
  const both = [t.agent, t.other].toSorted()
  expect(await goAhead()).toEqual([])
  await set({ action: 'set_theme' }, 'yolo')
  expect(await goAhead()).toEqual([])
  await set({ level: 'agent', id: t.agent }, 'yolo')
  expect(await goAhead()).toEqual([t.agent])
  await set({}, 'yolo')
  expect(await goAhead()).toEqual(both)
  await set({ level: 'agent', id: t.agent }, 'ask')
  expect(await goAhead()).toEqual([t.other])
  await set({ level: 'agent', id: t.agent }, 'above')
  await set({ level: 'instance' }, 'ask')
  expect(await goAhead()).toEqual([])
})
