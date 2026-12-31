// The person who answers a waiting call reads the names of what it is about (ADR 0056), and of
// nothing they may not see.

import { afterEach, expect, test } from 'bun:test'
import type { RequestView } from '@workers-intelligence-commons/wica-client/api'
import { asPerson } from '../../src/authz/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
let t: Whole
afterEach(() => t.close())

const skill = { name: 'tidy', description: 'Tidies a text.', body: 'Make it short.' }
const created = async (who: string, input: object) =>
  ((await t.wica.services.byPerson(asPerson(who), 'create_skill', input)) as { id: string }).id

/** What waits, as it reaches the person: as JSON. */
const asked = async () => {
  const listed = await t.wica.services.byPerson(ada, 'list_requests', {})
  return (JSON.parse(JSON.stringify(listed)) as { requests: RequestView[] }).requests
}

test('a waiting call names the organization, the skill and the agent it gives by identifier', async () => {
  t = await whole()
  const mine = await created('ada', skill)
  const theirs = await created('bob', { ...skill, name: 'secret-plan' })
  const ask = async (callId: string, service: string, input: object) =>
    t.wica.services.call(await t.caller(t.agent, callId), service, input)
  await ask('c1', 'set_spending_limit', { organization: 'acme', cap: null })
  await ask('c2', 'update_skill', { skill: mine, body: 'Shorter.' })
  await ask('c3', 'send_to_conversation', { conversation: t.other, text: theirs })
  const requests = await asked()
  const names = Object.fromEntries(requests.map((it) => [it.callId, it.names]))
  expect(names).toEqual({
    c1: { acme: 'Acme' },
    c2: { [mine]: 'tidy' },
    c3: { [t.other]: 'Papers' },
  })
})

test('a call that connects a known service by its catalog id names it as the person reads it', async () => {
  t = await whole()
  await t.wica.services.call(await t.caller(t.agent, 'k1'), 'connect_service', {
    catalogId: 'notion',
  })
  const requests = await asked()
  expect(requests.find((it) => it.callId === 'k1')?.names).toEqual({ notion: 'Notion' })
})
