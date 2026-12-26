// The conversation in which a person makes a new Wicamarade by talking with it before it exists
// (ADR 0074), through the whole of Wica with a scripted model: nothing is made before the person
// accepts, whatever the rules allow, and one conversation makes one Wicamarade at most, whatever is
// pressed twice, repeated or cut.

import { afterEach, expect, test } from 'bun:test'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import type { ConversationView, RequestView } from '@workers-intelligence-commons/wica-client'
import { upgradeWebSocket } from 'hono/bun'
import { asPerson } from '../../src/authz/port.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { sqliteAgentsStorage } from '../../src/platform/sqlite.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'

const CONTEXT = 'It keeps the papers of a bakery. The person speaks French.'
const PROPOSED = { name: 'Fournil', context: CONTEXT }

let t: Whole
let asked: ModelRequest[]
afterEach(() => t.close())

/** Whether the request is one of the crab with no name, rather than of a Wicamarade. */
const isCrab = (request: ModelRequest) =>
  request.instructions.includes('You are a Wicamarade that does not exist yet')
const lastWords = (request: ModelRequest) =>
  JSON.stringify(request.view.findLast((item) => item.kind === 'message') ?? '')

/**
 * Wica, whose crab with no name proposes `Fournil` at the first message, proposes it again as it
 * was when the person writes YES, and under another name when they write OTHER.
 */
async function open(proposed: object = PROPOSED) {
  asked = []
  let calls = 0
  t = await whole({
    script: (request) => {
      if (!isCrab(request)) return reply('Hello, I am new here.')
      asked.push(request)
      const words = lastWords(request)
      const last = request.view.at(-1)?.kind
      if (words.includes('OTHER'))
        return callTool(`c${++calls}`, 'create_agent', { ...proposed, name: 'Levain' })
      if (last === 'message' || words.includes('YES'))
        return callTool(`c${++calls}`, 'create_agent', proposed)
      return reply('As you like.')
    },
  })
}
type Opened = { readonly conversation: ConversationView; readonly talks: boolean }
const does = async <A>(name: string, input: object, who = 'bob') => {
  const result = await t.wica.services.byPerson(asPerson(who), name, input)
  await t.settle()
  return result as A
}
const start = async (input: object = {}, who = 'bob') =>
  does<Opened>('open_new_agent_conversation', input, who)
const tell = (id: string, text: string) => does('send_to_conversation', { conversation: id, text })
const waiting = async () => (await does<{ requests: RequestView[] }>('list_requests', {})).requests
const answer = (id: string, callId: string, decision: object) =>
  does('decide_call', { conversation: id, callId, decision })
const agents = async (who = 'bob') => {
  const found = await t.wica.agents.list(who)
  if (!found.ok) throw new Error('no list')
  return found.value
}
const names = async () => (await agents()).map((agent) => agent.title)
const said = async (id: string) => JSON.stringify(await does('read_messages', { conversation: id }))

test('the crab asks first in the language of the browser, makes nothing before the person accepts, and then is over', async () => {
  await open()
  const { conversation, talks } = await start({ language: 'fr-CA' })
  const { id } = conversation
  expect(talks).toBe(true)
  expect(await said(id)).toContain('Bonjour.')
  // Wica wrote it: no model was called, and nothing was spent.
  expect(asked).toHaveLength(0)

  await tell(id, 'Les papiers de ma boulangerie')
  const [request] = await waiting()
  expect(request).toMatchObject({ service: 'create_agent', input: PROPOSED })
  // One answer for one Wicamarade: nothing offers to accept the next ones too.
  expect(request?.wait).toEqual({ for: 'agreement' })
  expect(await names()).toEqual([])

  await answer(id, request!.callId, { answer: 'allow' })
  const [born] = await agents()
  expect(born).toMatchObject({ title: 'Fournil', madeBy: null, organizationId: null })
  // It was born with what the crab learned, in a conversation of its own.
  const birth = t.model.requests.find((it) => it.instructions.includes('This is your birth:'))
  expect(JSON.stringify(birth?.view)).toContain(CONTEXT)
  // The conversation is over: whoever pays pays for no other answer there.
  const answered = asked.length
  await tell(id, 'Still there?')
  expect(asked).toHaveLength(answered)
})

test('the person changes the name, the Connectors and the folder as they accept, and nothing else', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const [request] = await waiting()
  const refused = await answer(id, request!.callId, {
    answer: 'allow',
    changes: { organizationId: 'acme' },
  })
  expect(refused).toMatchObject({ error: 'InvalidRequest' })
  expect(await names()).toEqual([])
  await answer(id, request!.callId, {
    answer: 'allow',
    changes: { name: 'Pain perdu', folder: 'Work' },
  })
  expect(await agents()).toMatchObject([{ title: 'Pain perdu', folder: 'Work' }])
})

test('no rule spares the person the question, even one that allows every call', async () => {
  await open()
  await t.ports.rules.setRules('instance', [{ tool: '*', answer: 'allow' }] as never, t.now())
  await does('set_rules', { level: 'person', rules: [{ tool: 'create_agent', answer: 'allow' }] })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  expect(await names()).toEqual([])
  expect(await waiting()).toHaveLength(1)
})

test('a sentence answers: agreeing makes it, and asking for something else asks again', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await tell(id, 'OTHER name please')
  expect(await names()).toEqual([])
  const [request] = await waiting()
  expect(request?.input).toMatchObject({ name: 'Levain' })
  await answer(id, request!.callId, { answer: 'deny', reason: 'Not this one.' })
  await tell(id, 'My papers')
  await tell(id, 'YES')
  expect(await names()).toEqual(['Fournil'])
})

test('taken out of the folder the crab chose, it is made in none, and a change it could not take is refused at once', async () => {
  await open({ ...PROPOSED, folder: 'Maison' })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const [request] = await waiting()
  for (const changes of [{ name: 5 }, { name: ' ' }, { connectors: 'mail' }])
    expect(await answer(id, request!.callId, { answer: 'allow', changes })).toMatchObject({
      error: 'InvalidRequest',
    })
  await answer(id, request!.callId, { answer: 'allow', changes: { folder: '' } })
  expect((await agents()).map(({ title, folder }) => ({ title, folder }))).toEqual([
    { title: 'Fournil', folder: null },
  ])
})

test('what the person changed on the sheet holds when they agree with a sentence', async () => {
  // The crab takes the changes its call was answered with, as its instructions say.
  asked = []
  let calls = 0
  t = await whole({
    script: (request) => {
      if (!isCrab(request)) return reply('Hello, I am new here.')
      asked.push(request)
      const renamed = JSON.stringify(request.view).includes('Miche')
      return callTool(`c${++calls}`, 'create_agent', {
        ...PROPOSED,
        ...(renamed ? { name: 'Miche' } : {}),
      })
    },
  })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const [request] = await waiting()
  await does('send_to_conversation', {
    conversation: id,
    text: 'Yes, go ahead',
    changed: { callId: request!.callId, changes: { name: 'Miche' } },
  })
  expect(await names()).toEqual(['Miche'])
})

test('a sentence about a changed proposal does not make it as it was before', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const [request] = await waiting()
  await does('send_to_conversation', {
    conversation: id,
    text: 'YES',
    changed: { callId: request!.callId, changes: { name: 'Miche' } },
  })
  // The crab called with its first name again: the person never agreed to that one.
  expect(await names()).toEqual([])
  expect((await waiting()).map(({ input }) => input)).toEqual([PROPOSED])
})

test('one conversation makes one Wicamarade, however often it is asked for', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const [request] = await waiting()
  // Pressed twice at once, as by a double click or two pages.
  const allow = { answer: 'allow' }
  await Promise.all([answer(id, request!.callId, allow), answer(id, request!.callId, allow)])
  expect(await names()).toEqual(['Fournil'])
  // The model that lost the answer calls again, under another name.
  const maker = { kind: 'agent', conversationId: id } as const
  const [made] = await agents()
  for (const again of [
    await t.wica.agents.create('bob', { name: 'Fournil' }, maker),
    await t.wica.agents.create('bob', { name: 'Another' }, maker),
  ])
    expect(again.ok && again.value.id).toBe(made!.id)
  expect(await names()).toEqual(['Fournil'])
})

test('what was cut while it was made is finished, and never made again', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const maker = { kind: 'agent', conversationId: id } as const
  const both = await Promise.all([
    t.wica.agents.create('bob', PROPOSED, maker),
    t.wica.agents.create('bob', PROPOSED, maker),
  ])
  await t.settle()
  expect(both.every((it) => it.ok)).toBe(true)
  expect(await names()).toEqual(['Fournil'])
  // Born once.
  const births = t.model.requests.filter((it) => it.instructions.includes('This is your birth:'))
  expect(births).toHaveLength(1)
})

test('a page loaded again after the birth finds the one it made, and begins no other', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await answer(id, (await waiting())[0]!.callId, { answer: 'allow' })
  const [born] = await agents()
  expect(await start({ of: id })).toMatchObject({ conversation: { id }, made: born!.id })
  expect(await start({ of: 'cnv_unknown' })).not.toHaveProperty('made')
})

test('left before the end, it waits where it was; once over, the next one is fresh and the last is erased', async () => {
  await open()
  const first = (await start()).conversation.id
  await tell(first, 'My papers')
  expect((await start()).conversation.id).toBe(first)
  expect(await waiting()).toHaveLength(1)
  await answer(first, (await waiting())[0]!.callId, { answer: 'allow' })

  const both = await Promise.all([start(), start()])
  const next = both[0].conversation.id
  expect(both[1].conversation.id).toBe(next)
  expect(next).not.toBe(first)
  expect(await said(next)).not.toContain('My papers')
  expect(await t.wica.agents.find(first)).toEqual({ ok: true, value: null })
  // The Wicamarade it made stays, and the next conversation makes another.
  await tell(next, 'OTHER')
  await answer(next, (await waiting())[0]!.callId, { answer: 'allow' })
  expect((await names()).toSorted()).toEqual(['Fournil', 'Levain'])
})

test('it is in no list and no search, for the person and for their Wicamarades', async () => {
  await open()
  const { id } = (await start({}, 'ada')).conversation
  const found = await does('find_conversations', { query: 'New Wicamarade' }, 'ada')
  expect(JSON.stringify(found)).not.toContain(id)
  const called = await t.wica.services.call(await t.caller(t.agent, 'r'), 'read_messages', {
    conversation: id,
  })
  expect(called).toMatchObject({ type: 'refused' })
})

test('it works and spends for whom the Wicamarade will work for, which the person changes there', async () => {
  await open()
  const opened = await start({ organizationId: 'acme' })
  const { id } = opened.conversation
  expect(opened.conversation.organizationId).toBe('acme')
  // Nothing was said yet: it follows where the person asks from.
  expect((await start()).conversation.organizationId).toBeNull()
  await tell(id, 'My papers')
  // Now it is theirs to move, by choosing.
  expect((await start({ organizationId: 'acme' })).conversation.organizationId).toBeNull()
  const chosen = await start({ organizationId: 'acme', chosen: true })
  expect(chosen.conversation).toMatchObject({ id, organizationId: 'acme' })
  await answer(id, (await waiting())[0]!.callId, { answer: 'allow' })
  expect(await agents()).toMatchObject([{ title: 'Fournil', organizationId: 'acme' }])
  // Where they may make none, they may not ask for one either.
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'viewer' })
  expect(await start({ organizationId: 'acme' })).toMatchObject({ error: 'NotAMember' })
})

test('the crab has the tools to ask and to make, and no others', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  expect(asked[0]?.tools.map((tool) => tool.name).toSorted()).toEqual([
    'ask_user',
    'create_agent',
    'list_agents',
    'list_what_to_give',
  ])
})

test('where only the Test provider would answer, nothing is said and the page is told so', async () => {
  await open()
  const bare = assembleWica({
    ports: t.ports,
    agentsStorage: sqliteAgentsStorage(t.db),
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', methods: [] } },
    now: t.now,
    quotas: { kind: 'none' },
  })
  const opened = await bare.agents.openNewcomer('bob', { organizationId: null })
  expect(opened.ok && opened.value.talks).toBe(false)
  await bare.close()
})
