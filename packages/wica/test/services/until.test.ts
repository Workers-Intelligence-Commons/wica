// A change of permission that ends by itself leaves what it covers as it was (ADR 0056), whatever
// its kind and however many overlap, and never leaves an organization or Wica without who runs it.

import { expect, test } from 'bun:test'
import type { ToolRule } from '@workers-intelligence-commons/wica-client/api'
import { asPerson } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
const at = (t: Whole, minutes: number) =>
  new Date(t.now().getTime() + minutes * 60_000).toISOString()
const change = async (t: Whole, service: string, input: object) => {
  const made = await t.wica.services.byPerson(ada, service, input)
  return made instanceof Refusal ? made.error : 'done'
}
const rename = async (t: Whole, callId: string) =>
  (
    await t.wica.services.call(await t.caller(t.agent, callId), 'rename_person', {
      name: `Ada ${callId}`,
    })
  ).type

test('a rule added for an hour leaves the lasting one it repeats', async () => {
  const t = await whole()
  const rule: ToolRule = { tool: 'rename_person', answer: 'allow' }
  expect(await change(t, 'add_rule', { rule })).toBe('done')
  expect(await change(t, 'add_rule', { rule, until: at(t, 60) })).toBe('done')
  expect(await rename(t, 'during')).toBe('done')
  t.later(61)
  expect(await rename(t, 'after')).toBe('done')
  await t.close()
})

test('rules that overlap end one by one, the last one added first', async () => {
  const t = await whole()
  const tool = 'rename_person'
  await change(t, 'add_rule', { rule: { tool, answer: 'allow' } })
  await change(t, 'add_rule', { rule: { tool, answer: 'deny', reason: 'No.' }, until: at(t, 60) })
  await change(t, 'add_rule', { rule: { tool, answer: 'pending' }, until: at(t, 30) })
  expect(await rename(t, 'first')).toBe('waiting')
  t.later(31)
  expect(await rename(t, 'second')).toBe('refused')
  t.later(30)
  expect(await rename(t, 'third')).toBe('done')
  await t.close()
})

test('a rule set aside comes back, and a shorter time never brings it back sooner', async () => {
  const t = await whole()
  const rule: ToolRule = { tool: 'rename_person', answer: 'deny', reason: 'No.' }
  await change(t, 'add_rule', { rule })
  expect(await change(t, 'remove_rule', { rule, until: at(t, 60) })).toBe('done')
  expect(await change(t, 'remove_rule', { rule, until: at(t, 10) })).toBe('InvalidRequest')
  expect(await rename(t, 'aside')).toBe('waiting')
  t.later(11)
  expect(await rename(t, 'still')).toBe('waiting')
  t.later(50)
  expect(await rename(t, 'back')).toBe('refused')
  await t.close()
})

test('removing a rule that ends keeps the lasting one it repeats', async () => {
  const t = await whole()
  const rule: ToolRule = { tool: 'rename_person', answer: 'allow' }
  const until = at(t, 60)
  await change(t, 'add_rule', { rule })
  await change(t, 'add_rule', { rule, until })
  expect(await change(t, 'remove_rule', { rule: { ...rule, until } })).toBe('done')
  expect(await rename(t, 'kept')).toBe('done')
  await t.close()
})

const roleOfBob = async (t: Whole) => {
  const members = await t.ports.orgs.members('acme')
  return members.ok ? (members.value.find((it) => it.personId === 'bob')?.role ?? null) : undefined
}

test('roles that overlap end one by one, down to the lasting one', async () => {
  const t = await whole()
  const bob = { organization: 'acme', person: 'bob' }
  expect(await change(t, 'set_member_role', { ...bob, role: 'admin', until: at(t, 60) })).toBe(
    'done',
  )
  expect(await change(t, 'set_member_role', { ...bob, role: 'owner', until: at(t, 30) })).toBe(
    'done',
  )
  expect(await change(t, 'remove_member', { ...bob, until: at(t, 10) })).toBe('done')
  expect(await roleOfBob(t)).toBeNull()
  t.later(11)
  expect(await roleOfBob(t)).toBe('owner')
  t.later(20)
  expect(await roleOfBob(t)).toBe('admin')
  t.later(30)
  expect(await roleOfBob(t)).toBe('member')
  await t.close()
})

test('what is given and taken back for a while ends one by one, down to what lasts', async () => {
  const t = await whole()
  const made = (await t.wica.services.byPerson(ada, 'create_skill', {
    name: 'hello',
    description: 'Says hello.',
    body: 'Say hello.',
  })) as { id: string }
  expect((await t.wica.agents.setGrants('ada', t.agent, { skill: [] })).ok).toBe(true)
  const one = { agent: t.agent, kind: 'skill', resource: made.id }
  const has = async () => {
    const may = await t.ports.authorization.may(
      (await t.caller(t.agent, 'x')).principal,
      'skill.use',
      {
        kind: 'skill',
        id: made.id,
        placement: {
          owner: { kind: 'person', personId: 'ada' },
          visibility: { level: 'private' },
        },
      },
    )
    return may.ok && may.value
  }
  expect(await has()).toBe(false)
  expect(await change(t, 'give_to_agent', { ...one, until: at(t, 60) })).toBe('done')
  expect(await change(t, 'take_from_agent', { ...one, until: at(t, 10) })).toBe('done')
  expect(await has()).toBe(false)
  t.later(11)
  expect(await has()).toBe(true)
  t.later(50)
  expect(await has()).toBe(false)
  await t.close()
})

test('an organization has an owner at every moment to come', async () => {
  const t = await whole()
  const acme = { organization: 'acme' }
  // Bob owns it for ten minutes: Ada cannot be set aside for longer, nor leave for good.
  await change(t, 'set_member_role', { ...acme, person: 'bob', role: 'owner', until: at(t, 10) })
  const aside = (minutes: number) =>
    change(t, 'set_member_role', { ...acme, person: 'ada', role: 'member', until: at(t, minutes) })
  expect(await aside(100)).toBe('LastOwner')
  expect(await aside(5)).toBe('done')
  expect(await change(t, 'remove_member', { ...acme, person: 'ada' })).toBe('LastOwner')
  expect(await change(t, 'leave_organization', acme)).toBe('LastOwner')
  await t.close()
})

test('an owner who is set aside later is not the one an organization counts on', async () => {
  const t = await whole()
  const acme = { organization: 'acme' }
  await change(t, 'set_member_role', { ...acme, person: 'bob', role: 'owner' })
  await change(t, 'set_member_role', { ...acme, person: 'ada', role: 'member', until: at(t, 60) })
  // Ada is set aside for an hour: Bob is the only one left until then.
  expect(await change(t, 'set_member_role', { ...acme, person: 'bob', role: 'member' })).toBe(
    'LastOwner',
  )
  expect(await roleOfBob(t)).toBe('owner')
  await t.close()
})

test('Wica has an administrator at every moment to come', async () => {
  const t = await whole()
  await change(t, 'add_administrator', { person: 'bob', until: at(t, 10) })
  expect(await change(t, 'remove_administrator', { person: 'ada', until: at(t, 100) })).toBe(
    'LastAdministrator',
  )
  expect(await change(t, 'remove_administrator', { person: 'ada' })).toBe('LastAdministrator')
  expect(await change(t, 'remove_administrator', { person: 'ada', until: at(t, 5) })).toBe('done')
  await t.close()
})

test('the administrators say who is one, or is set aside, only until a moment', async () => {
  const t = await whole()
  const until = at(t, 60)
  await change(t, 'add_administrator', { person: 'bob', until })
  expect(await t.wica.services.byPerson(ada, 'list_administrators', {})).toEqual({
    admins: expect.arrayContaining(['ada', 'bob']),
    temporary: [{ personId: 'bob', administrator: true, until }],
  })
  t.later(61)
  expect(await t.wica.services.byPerson(ada, 'list_administrators', {})).toEqual({
    admins: ['ada'],
    temporary: [],
  })
  await t.close()
})
