import { expect, test } from 'bun:test'
import { asPerson, rightsOf } from '../../src/authz/port.ts'
import { guestThrough, linkTo } from '../fixtures/guests.ts'
import { whole } from '../fixtures/whole-wica.ts'

// The services a guest may call and that change something, without a model answering for it: each
// name here is one somebody looked at. A new one is either added here or declares `modelAnswers`,
// by which it counts in the guest's day (ADR 0087).
// Only an agent writes to another one or proposes a change.
const NO_ANSWER = [
  'ask_for_account',
  'interrupt_conversation',
  'mark_seen',
  'pass_page_request',
  'propose_change',
  'read_my_account_request',
  'read_page',
  'show_branch',
  'write_to_agent',
]

test('a service a guest may call counts in their day, unless no model answers for it', async () => {
  const t = await whole({})
  const base = 'http://localhost'
  const { token } = await linkTo(t.ports, t.agent, 'ada')
  await guestThrough((request) => t.wica.app.fetch(request), base, token)
  const came = await t.ports.access.of('agent', t.agent)
  const to = came.ok ? came.value[0]?.to : undefined
  if (to?.kind !== 'person') throw new Error('no guest')
  const principal = asPerson(to.personId)
  const call = { principal, person: to.personId }
  const input = { conversation: t.agent, agent: t.agent, thing: { kind: 'agent', id: t.agent } }
  const { denyOwn } = rightsOf(t.ports.authorization, t.ports.orgs)
  const open: string[] = []
  for (const { name, kind, right, modelAnswers } of t.wica.services.all.values()) {
    if (kind === 'read' || modelAnswers !== undefined) continue
    const refusal =
      typeof right === 'function' ? await right(call, input) : await denyOwn(principal, right)
    if (refusal === null) open.push(name)
  }
  expect(open.toSorted()).toEqual(NO_ANSWER)
  await t.close()
})
