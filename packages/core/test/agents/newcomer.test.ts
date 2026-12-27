// The conversation in which a person makes a new Wicamarade by talking with it before it exists
// (ADR 0074), through the whole of Wica with a scripted model: nothing is made before the person
// accepts, whatever the rules allow, and one conversation makes one Wicamarade at most, whatever is
// pressed twice, repeated or cut.

import type { Database } from 'bun:sqlite'
import { afterEach, expect, test } from 'bun:test'
import type { ModelRequest } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import type { ConversationView, RequestView } from '@workers-intelligence-commons/wica-client'
import { upgradeWebSocket } from 'hono/bun'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { asPerson } from '../../src/authz/port.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { sqliteAgentsStorage } from '../../src/platform/sqlite.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'
import { closed } from '../auth/fake-sign-in.ts'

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
async function open(proposed: object = PROPOSED, on: 'sqlite' | 'postgres' = 'sqlite') {
  asked = []
  let calls = 0
  t = await whole({
    on,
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
/** What the sheet of `request` shows, for whom the conversation works now. */
const shown = async (id: string, { input }: RequestView) => {
  const found = await t.wica.agents.find(id)
  if (!found.ok || found.value === null) throw new Error('no conversation')
  return { input, organizationId: found.value.organizationId }
}
/** Presses the button of the sheet that waits. */
const yes = async (id: string, changes?: object) => {
  const [request] = await waiting()
  return answer(id, request!.callId, {
    answer: 'allow',
    shown: await shown(id, request!),
    ...(changes ? { changes } : {}),
  })
}
/** Writes in front of the sheet that waits, as the page sends it. */
const tellSheet = async (id: string, text: string, changes?: object) => {
  const [request] = await waiting()
  return does('send_to_conversation', {
    conversation: id,
    text,
    answers: {
      callId: request!.callId,
      shown: await shown(id, request!),
      ...(changes ? { changes } : {}),
    },
  })
}
const tellSheetRaw = (id: string, text: string, answers: object) =>
  does('send_to_conversation', { conversation: id, text, answers })
/** Wica, whose crab answers the last words of the person by `says`, and otherwise with its sheet. */
async function crab(says: Readonly<Record<string, (sheet: number) => ReturnType<typeof reply>>>) {
  asked = []
  let calls = 0
  t = await whole({
    script: (request) => {
      if (!isCrab(request)) return reply('Hello, I am new here.')
      asked.push(request)
      const words = lastWords(request)
      const said = Object.keys(says).find((key) => words.includes(key))
      return said === undefined
        ? callTool(`c${++calls}`, 'create_agent', PROPOSED)
        : says[said]!(++calls)
    },
  })
}
const sheet =
  (more: object = {}) =>
  (n: number) =>
    callTool(`c${n}`, 'create_agent', { ...PROPOSED, ...more })
const births = () =>
  t.model.requests.filter((it) => it.instructions.includes('This is your birth:'))
const agents = async (who = 'bob') => {
  const found = await t.wica.agents.list(who)
  if (!found.ok) throw new Error('no list')
  return found.value
}
const names = async () => (await agents()).map((agent) => agent.title)
/** Of which conversations of the person Wica keeps what they saw. */
const marked = async () =>
  (await t.keysOf(indexStream('bob'))).filter((key) => key.startsWith('seen:agent-'))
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

  await yes(id)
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
    shown: await shown(id, request!),
    changes: { organizationId: 'acme' },
  })
  expect(refused).toMatchObject({ error: 'InvalidRequest' })
  expect(await names()).toEqual([])
  await yes(id, { name: 'Pain perdu', folder: 'Work' })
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
  await crab({ OTHER: sheet({ name: 'Levain' }), YES: sheet({ agreed: true }) })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await tellSheet(id, 'OTHER name please')
  expect(await names()).toEqual([])
  const [request] = await waiting()
  expect(request?.input).toMatchObject({ name: 'Levain' })
  await answer(id, request!.callId, { answer: 'deny', reason: 'Not this one.' })
  await tell(id, 'My papers')
  await tellSheet(id, 'YES')
  expect(await names()).toEqual(['Fournil'])
})

test('taken out of the folder the crab chose, it is made in none, and a change it could not take is refused at once', async () => {
  await open({ ...PROPOSED, folder: 'Maison' })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  for (const changes of [{ name: 5 }, { name: ' ' }, { connectors: 'mail' }])
    expect(await yes(id, changes)).toMatchObject({ error: 'InvalidRequest' })
  await yes(id, { folder: '' })
  expect((await agents()).map(({ title, folder }) => ({ title, folder }))).toEqual([
    { title: 'Fournil', folder: null },
  ])
})

test('what the person changed on the sheet holds when they agree with a sentence', async () => {
  // The crab puts in its call what it reads they changed, as its instructions say.
  await crab({ YES: sheet({ agreed: true, name: 'Miche' }) })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await tellSheet(id, 'YES', { name: 'Miche' })
  expect(JSON.stringify(asked.at(-1)?.view)).toContain('Miche')
  expect(await names()).toEqual(['Miche'])
})

test('a sentence about a changed proposal does not make it as it was before', async () => {
  await crab({ YES: sheet({ agreed: true }) })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await tellSheet(id, 'YES', { name: 'Miche' })
  // The crab called with its first name again: the person never agreed to that one.
  expect(await names()).toEqual([])
  expect((await waiting()).map(({ input }) => input)).toEqual([{ ...PROPOSED, agreed: true }])
})

test('one conversation makes one Wicamarade, however often it is asked for', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const [request] = await waiting()
  // Pressed twice at once, as by a double click or two pages.
  const allow = { answer: 'allow', shown: await shown(id, request!) }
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

test.each(['sqlite', 'postgres'] as const)(
  'on %s, asked for twice at once, it is born once, with what the person told, and nothing of it is seen',
  async (on) => {
    await open(PROPOSED, on)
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
    expect(births()).toHaveLength(1)
    expect(JSON.stringify(births()[0]?.view)).toContain(CONTEXT)
    expect(await marked()).toEqual((await agents()).map((it) => `seen:${it.id}`))
  },
)

test('a page loaded again after the birth finds the one it made, and begins no other', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await yes(id)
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
  await yes(first)

  const both = await Promise.all([start(), start()])
  const next = both[0].conversation.id
  expect(both[1].conversation.id).toBe(next)
  expect(next).not.toBe(first)
  expect(await said(next)).not.toContain('My papers')
  expect(await t.wica.agents.find(first)).toEqual({ ok: true, value: null })
  // The Wicamarade it made stays, and the next conversation makes another.
  await tell(next, 'OTHER')
  await yes(next)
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
  await yes(id)
  expect(await agents()).toMatchObject([{ title: 'Fournil', organizationId: 'acme' }])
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
    auth: { mode: { kind: 'sign-in', signIn: closed } },
    now: t.now,
    quotas: { kind: 'none' },
  })
  const opened = await bare.agents.openNewcomer('bob', { organizationId: null })
  expect(opened.ok && opened.value.talks).toBe(false)
  await bare.close()
})

test('a question about the sheet, then asking to see it again, makes nothing', async () => {
  await crab({ 'How much': () => reply('Nothing. Shall I show it again?'), again: sheet() })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await tellSheet(id, 'How much does it cost?')
  await tell(id, 'Yes, show it again, I want to change your name')
  expect(await names()).toEqual([])
  expect(await waiting()).toHaveLength(1)
})

test('showing the sheet again in the very reply to a question makes nothing', async () => {
  await crab({ 'How much': sheet() })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await tellSheet(id, 'How much does it cost?')
  expect(await names()).toEqual([])
  expect(await waiting()).toHaveLength(1)
})

test('a sentence allows the immediate reply of the crab alone, even when it says the person agreed', async () => {
  await crab({ 'How much': () => reply('Nothing. Shall I?'), again: sheet({ agreed: true }) })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await tellSheet(id, 'How much does it cost?')
  await tell(id, 'Show it again')
  expect(await names()).toEqual([])
  expect(await waiting()).toHaveLength(1)
  // Nor does it make one the person never saw.
  await t.close()
  await crab({ 'My papers': sheet({ agreed: true }) })
  const other = (await start()).conversation.id
  await tell(other, 'My papers')
  expect(await names()).toEqual([])
  expect(await waiting()).toHaveLength(1)
})

test('two sentences in a row leave the last word to the sheet', async () => {
  await crab({ 'No, wait': sheet({ agreed: true }), 'Yes, go': sheet({ agreed: true }) })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const [request] = await waiting()
  const answers = { callId: request!.callId, shown: await shown(id, request!) }
  await Promise.all([tellSheetRaw(id, 'Yes, go', answers), tellSheetRaw(id, 'No, wait', answers)])
  await t.settle()
  expect(await names()).toEqual([])
})

test('a yes to a question of the crab, after the person wrote, is not a yes to the sheet', async () => {
  await crab({
    'How much': (n) =>
      n === 2
        ? callTool('q1', 'ask_user', {
            kind: 'choice',
            question: 'Shall I show it again?',
            options: [{ label: 'Yes' }, { label: 'No' }],
          })
        : callTool(`c${n}`, 'create_agent', { ...PROPOSED, agreed: true }),
  })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await tellSheet(id, 'How much does it cost?')
  await does('answer_question', {
    conversation: id,
    callId: 'q1',
    answer: { kind: 'choice', label: 'Yes' },
  })
  expect(await names()).toEqual([])
  expect(await waiting()).toHaveLength(1)
})

test('a conversation of an organization the person may no longer work for comes back to them, and says so', async () => {
  for (const leave of [
    () => t.ports.orgs.setMember('acme', { personId: 'bob', role: 'viewer' }),
    () => t.ports.orgs.removeMember('acme', 'bob'),
  ]) {
    await open()
    const { id } = (await start({ organizationId: 'acme' })).conversation
    await tell(id, 'My papers')
    await leave()
    const back = await start({ organizationId: 'acme', of: id })
    expect(back).toMatchObject({
      conversation: { id, organizationId: null },
      talks: true,
      returned: { organizationId: 'acme', name: 'Acme' },
    })
    // Said again to a page loaded again, until it is so no more.
    expect(await start({ of: id })).toMatchObject({ returned: { name: 'Acme' } })
    // The sheet that waited is theirs to accept, for themselves.
    await yes(id)
    expect(await agents()).toMatchObject([{ title: 'Fournil', organizationId: null }])
    // The next one never worked for it.
    expect(await start({})).not.toHaveProperty('returned')
    // Chosen, the organization is refused as before.
    expect(await start({ organizationId: 'acme', chosen: true })).toMatchObject({
      error: 'NotAMember',
    })
    await t.close()
  }
  await open()
})

test('a yes is refused when what the sheet showed has changed, and nothing is made', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const [request] = await waiting()
  const before = await shown(id, request!)
  await start({ organizationId: 'acme', chosen: true })
  const late = { answer: 'allow', shown: before }
  expect(await answer(id, request!.callId, late)).toMatchObject({ error: 'Changed' })
  // Nor is one that does not say what was shown, or shows another proposal.
  expect(await answer(id, request!.callId, { answer: 'allow' })).toMatchObject({ error: 'Changed' })
  const other = { input: { ...PROPOSED, name: 'Levain' }, organizationId: 'acme' }
  expect(await answer(id, request!.callId, { answer: 'allow', shown: other })).toMatchObject({
    error: 'Changed',
  })
  expect(await names()).toEqual([])
  expect(await waiting()).toHaveLength(1)
  await yes(id)
  expect(await agents()).toMatchObject([{ title: 'Fournil', organizationId: 'acme' }])
})

test('a sentence about a sheet that showed another payer makes nothing', async () => {
  await crab({ 'Yes, go': sheet({ agreed: true }) })
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const [request] = await waiting()
  const before = await shown(id, request!)
  await start({ organizationId: 'acme', chosen: true })
  await tellSheetRaw(id, 'Yes, go', { callId: request!.callId, shown: before })
  expect(await names()).toEqual([])
  expect(await waiting()).toHaveLength(1)
})

test('one that moves between the yes and the making is not made for the other payer', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  await start({ organizationId: 'acme', chosen: true })
  const maker = { kind: 'agent', conversationId: id } as const
  const made = await t.wica.agents.create('bob', { ...PROPOSED, organizationId: null }, maker)
  expect(made).toMatchObject({ ok: false, failure: { _tag: 'OutsidePlace' } })
  expect(await names()).toEqual([])
})

test('cut as it is made, it is made whole at the next try: born once, with what the person told', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const client = (t.db as unknown as { $client: Database }).$client
  // The storage fails as the first wake-up of the new one is written.
  client.run(
    `CREATE TRIGGER cut BEFORE INSERT ON agent_queue WHEN NEW.agent_id LIKE 'agent-%' BEGIN SELECT RAISE(ABORT, 'cut'); END`,
  )
  const maker = { kind: 'agent', conversationId: id } as const
  expect(await t.wica.agents.create('bob', PROPOSED, maker)).toMatchObject({ ok: false })
  client.run('DROP TRIGGER cut')
  // Not over: no one was born, so the page goes on with it.
  expect(await start({ of: id })).not.toHaveProperty('made')
  const again = await Promise.all([
    t.wica.agents.create('bob', PROPOSED, maker),
    t.wica.agents.create('bob', PROPOSED, maker),
  ])
  await t.settle()
  expect(again.every((it) => it.ok)).toBe(true)
  expect(await names()).toEqual(['Fournil'])
  expect(births()).toHaveLength(1)
  expect(JSON.stringify(births()[0]?.view)).toContain(CONTEXT)
  expect(await start({ of: id })).toHaveProperty('made')
  // What it says before the person looks counts as new.
  expect(await marked()).toEqual((await agents()).map((it) => `seen:${it.id}`))
})

test('cut once it is stored, before the conversation wrote it down, it is finished as one never cut', async () => {
  await open()
  const { id } = (await start()).conversation
  await tell(id, 'My papers')
  const client = (t.db as unknown as { $client: Database }).$client
  client.run(
    `CREATE TRIGGER cut BEFORE UPDATE ON conversations WHEN NEW.place LIKE '%"made":"agent-%' BEGIN SELECT RAISE(ABORT, 'cut'); END`,
  )
  const maker = { kind: 'agent', conversationId: id } as const
  expect(await t.wica.agents.create('bob', PROPOSED, maker)).toMatchObject({ ok: false })
  client.run('DROP TRIGGER cut')
  const [born] = await agents()
  expect(await start({ of: id })).toMatchObject({ made: born!.id })
  expect(births()).toHaveLength(1)
  expect(JSON.stringify(births()[0]?.view)).toContain(CONTEXT)
  expect(await marked()).toEqual([`seen:${born!.id}`])
})

test('what the sheet does not show is refused, and the crab is told what to leave out', async () => {
  for (const [more, word] of [
    [{ model: 'test/tools' }, 'model'],
    [{ machines: ['m1'] }, 'machines'],
    [{ skills: null }, 'skills'],
    [{ toolMode: 'open' }, 'toolMode'],
    [{ organizationId: 'acme' }, 'organizationId'],
    [{ connectors: ['calendar'] }, 'calendar'],
    [{ context: '  ' }, 'context'],
  ] as const) {
    await crab({ 'My papers': (n) => (n === 1 ? sheet(more)(n) : reply('Let me see.')) })
    const { id } = (await start()).conversation
    await tell(id, 'My papers')
    expect(await waiting()).toEqual([])
    const read = JSON.stringify(asked.at(-1)?.view.findLast((it) => it.kind === 'tool_result'))
    expect(read).toContain(word)
    expect(await names()).toEqual([])
    await t.close()
  }
  await open()
})
