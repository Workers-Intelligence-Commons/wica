import { knowing } from '../../src/known-rows.ts'
// What the person answers from their editor (ADR 0017, 0056): the calls of the conversation they
// write in there, never what always needs the person, what runs an organization or this Wica, nor
// a program's call. So a program that takes the command line's name gets no more than that.

import { afterEach, expect, test } from 'bun:test'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
import { asPerson, type Principal } from '../../src/authz/port.ts'
import { callerOfProgram } from '../../src/services.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
const editor: Principal = {
  kind: 'person',
  personId: 'ada',
  credential: 'oauth',
  rights: ['wica'],
  program: `client:${COMMAND_LINE_CLIENT}`,
}
let t: Whole
afterEach(() => t.close())

/** Wica whose agents make the call a message spells, `<tool> <input>`. */
async function open() {
  let turn = 0
  t = await whole({
    script: (request) => {
      const last = request.view.at(-1)
      const said = last && 'parts' in last ? JSON.stringify(last.parts) : ''
      const asked = /CALL (\w+) (.*) END/u.exec(JSON.parse(said || '[]')[0]?.text ?? '')
      return asked
        ? callTool(`call_${++turn}`, 'use_wica_tool', {
            tool: asked[1]!,
            input: JSON.parse(asked[2]!),
          })
        : reply('Done.')
    },
  })
  await knowing(t.db, { clients: [COMMAND_LINE_CLIENT, 'notes', 'other'] })
}
const by = async (principal: Principal, name: string, input: object) => {
  const result = await t.wica.services.byPerson(principal, name, input)
  await t.settle()
  return result
}
const say = async (principal: Principal, conversation: string, tool: string, input: object) =>
  expect(
    await by(principal, 'send_to_conversation', {
      conversation,
      text: `CALL ${tool} ${JSON.stringify(input)} END`,
    }),
  ).not.toBeInstanceOf(Refusal)
const waiting = async () => {
  const found = await t.ports.calls.waiting('ada')
  if (!found.ok) throw new Error('no calls')
  return found.value
}
const decide = (principal: Principal, conversation: string, callId: string) =>
  by(principal, 'decide_call', { conversation, callId, decision: { answer: 'allow' } })

test('the person allows in their editor a call of the conversation they write in there', async () => {
  await open()
  await say(editor, t.agent, 'set_theme', { theme: 'dark' })
  const [call] = await waiting()
  expect(await decide(editor, t.agent, call!.callId)).not.toBeInstanceOf(Refusal)
  const person = await t.ports.auth.people.get('ada')
  expect(person.ok && person.value?.theme).toBe('dark')
})

test('an editor answers nothing in a conversation that goes on elsewhere', async () => {
  await open()
  await say(editor, t.other, 'set_theme', { theme: 'light' })
  await say(ada, t.agent, 'set_theme', { theme: 'dark' })
  const call = (await waiting()).find(({ caller }) => caller.endsWith(t.agent))
  expect(await decide(editor, t.agent, call!.callId)).toBeInstanceOf(Refusal)
  // Nor once a timer or a program woke it since, after the person wrote in Wica.
  for (const name of ['answer_question', 'answer_tool_question'])
    expect(
      await by(editor, name, {
        conversation: t.agent,
        callId: call!.callId,
        answer: name === 'answer_question' ? { kind: 'text', text: 'yes' } : {},
      }),
    ).toBeInstanceOf(Refusal)
  expect((await waiting()).map(({ callId }) => callId)).toContain(call!.callId)
  expect(await decide(ada, t.agent, call!.callId)).not.toBeInstanceOf(Refusal)
})

test('an editor never answers what always needs the person, nor what runs an organization or Wica', async () => {
  await open()
  await t.wica.services.byPerson(ada, 'trash_conversation', { conversation: t.other })
  const acmes = (await t.wica.services.byPerson(
    ada,
    'create_skill',
    skillOf({ kind: 'organization', id: 'acme' }),
  )) as { readonly id: string }
  for (const [tool, input] of [
    ['erase_conversation', { conversation: t.other }],
    ['erase_account', { person: 'bob' }],
    ['set_spending_limit', { organization: 'acme', cap: null }],
    ['create_organization', { id: 'mine', name: 'Mine' }],
    ['update_skill', { skill: acmes.id, body: 'Tidy more.' }],
  ] as const) {
    await say(editor, t.agent, tool, input)
    const call = (await waiting()).find(({ service }) => service === tool)
    expect([tool, call?.wait]).toMatchObject([tool, { for: 'agreement' }])
    expect([tool, await decide(editor, t.agent, call!.callId)]).toEqual([
      tool,
      new Refusal('Forbidden', 'Answer this one in Wica.'),
    ])
    await by(ada, 'decide_call', {
      conversation: t.agent,
      callId: call!.callId,
      decision: { answer: 'deny', reason: 'No.' },
    })
  }
})
const skillOf = (owner: object) => ({
  name: 'tidy',
  description: 'Tidies.',
  body: 'Tidy.',
  owner,
})

test("an editor answers no program's call, its own included", async () => {
  await open()
  const caller = callerOfProgram(editor, 'p')
  const asked = await t.wica.services.call(caller, 'rename_person', { name: 'Eve' })
  expect(asked.type).toBe('waiting')
  const answer = { caller: caller.caller, callId: 'p', decision: { answer: 'allow' } }
  expect(await t.wica.services.byPerson(editor, 'answer_request', answer)).toBeInstanceOf(Refusal)
  const again = await t.wica.services.call(callerOfProgram(editor, 'q'), 'answer_request', answer)
  expect(again.type).toBe('refused')
  expect((await waiting()).map(({ callId }) => callId)).toContain('p')
})

test('an editor allows no call that holds what Wica hides, which the person answers in Wica (ADR 0060)', async () => {
  await open()
  // A secret Wica stores for Ada, such as a Connector's token.
  const kept = await t.secrets.write(
    { owner: { kind: 'person', personId: 'ada' }, name: 'connector:mail' },
    { kind: 'key', key: 'hunter2-very-secret' },
  )
  expect(kept.ok).toBe(true)
  await say(editor, t.agent, 'send_to_conversation', {
    conversation: t.other,
    text: 'Log in with password: hunter2-very-secret',
  })
  const [call] = await waiting()
  expect(await decide(editor, t.agent, call!.callId)).toEqual(
    new Refusal('Forbidden', 'Answer this one in Wica.'),
  )
  expect((await waiting()).map(({ callId }) => callId)).toContain(call!.callId)
  expect(await decide(ada, t.agent, call!.callId)).not.toBeInstanceOf(Refusal)
})
