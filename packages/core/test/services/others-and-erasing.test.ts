// Two facts of a call are decided once, from what it really touches (ADR 0017, 0056): whether it
// concerns other people than the person or runs an organization or this Wica, which no editor
// answers for, and whether it erases something nothing brings back, which always asks the person.
// Both are held here on every service, against what the authorization is asked and what the
// storage loses.

import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
import type { Action, Resource } from '../../src/authz/port.ts'
import type { Principal } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { filled, inputOf, PLACES } from '../fixtures/filled-wica.ts'
import type { Whole } from '../fixtures/whole-wica.ts'

setDefaultTimeout(120_000)
let t: Whole
afterEach(() => t.close())

const RUNS: readonly Action[] = [
  'instance.administer',
  'organization.administer',
  'organization.own',
  'quota.set',
]
/** Whether a question to the authorization is about more people than Ada. */
const beyondAda = ({ action, resource }: { action: Action; resource: Resource }): boolean => {
  if (RUNS.includes(action)) return true
  if (!('placement' in resource) || !(action === 'resource.place' || action.endsWith('.manage')))
    return false
  const { owner, visibility } = resource.placement
  return owner.kind !== 'person' || owner.personId !== 'ada' || visibility.level !== 'private'
}

/** They answer with the person's own account, which says whether they administer this Wica. */
const TELL = ['finish_setup']

const SHARED = [
  {},
  { owner: { kind: 'organization', id: 'acme' } },
  { owner: { kind: 'instance' } },
  { visibility: { level: 'instance' } },
  { visibility: { level: 'organization', organizationId: 'acme' } },
  { level: 'instance' },
  { level: 'organization', organizationId: 'acme' },
  { level: 'private' },
]

const editor: Principal = {
  kind: 'person',
  personId: 'ada',
  credential: 'oauth',
  rights: ['wica'],
  program: `client:${COMMAND_LINE_CLIENT}`,
}

test('an editor answers for a call only when it concerns the person alone', async () => {
  const allowed = new Set<string>()
  const refused = new Set<string>()
  t = await filled()
  const services = [...t.wica.services.all.values()].filter(({ kind }) => kind === 'change')
  await t.close()
  for (const { name } of services) {
    // A call may change what the next one acts on, so each service gets its own Wica.
    t = await filled()
    await t.ports.rules.setRules('instance', [{ tool: '*', answer: 'pending' }] as never, t.now())
    const service = t.wica.services.all.get(name)!
    const fields = Object.keys((service.input.properties ?? {}) as object)
    let call = 0
    for (const place of Object.keys(PLACES))
      for (const shared of SHARED) {
        if (Object.keys(shared).some((field) => !fields.includes(field))) continue
        const input = { ...inputOf(t, service, place), ...shared }
        const id = `${name}-${++call}`
        const caller = await t.caller(t.agent, id)
        const asked = await t.wica.services.call(caller, name, input)
        if (asked.type !== 'waiting') continue
        const answer = await t.wica.services.decide(editor, caller, { answer: 'allow' })
        if (answer instanceof Refusal) {
          refused.add(name)
          continue
        }
        allowed.add(`${name} ${place}`)
        t.questions.length = 0
        await t.wica.services.call(caller, name, input)
        if (!TELL.includes(name))
          expect([name, input, t.questions.filter(beyondAda)]).toEqual([name, input, []])
      }
    await t.settle()
    if (name !== services.at(-1)?.name) await t.close()
  }
  // What is the person's alone stays in reach of their editor, and the rest does not.
  for (const name of ['create_skill', 'update_skill', 'connect_service', 'update_connector'])
    expect([name, allowed.has(`${name} mine`), refused.has(name)]).toEqual([name, true, true])
  expect(allowed).toContain('share_machine mine')
  expect(allowed).toContain('set_theme mine')
})

/** The services that end something an agent may end alone, each with why it is no erasing. */
const ENDS: Readonly<Record<string, string>> = {
  cancel_agent_timer: "a timer is the agent's own, which sets it again",
}
const ERASES = /^(remove|delete|erase|disconnect|sign_out|withdraw|cancel|forget|clear)_/u

test('what erases for good always asks the person, whatever the rules allow', async () => {
  t = await filled()
  const services = [...t.wica.services.all.values()]
  await t.close()
  for (const { name, kind } of services) {
    if (kind === 'permission' || kind === 'answer' || name in ENDS) continue
    t = await filled()
    await t.ports.rules.setRules('instance', [{ tool: '*', answer: 'allow' }] as never, t.now())
    const service = t.wica.services.all.get(name)!
    const fields = Object.keys((service.input.properties ?? {}) as object)
    const rows = () =>
      Object.entries(t.read()).flatMap(([table, text]) =>
        (JSON.parse(text) as Record<string, unknown>[]).map((row) => identity(table, row)),
      )
    const before = rows()
    let waits = false
    let call = 0
    for (const more of [
      {},
      ...(fields.includes('url') ? [{ url: 'https://else.example/mcp' }] : []),
    ]) {
      const caller = await t.caller(t.agent, `${name}-${++call}`)
      const input = { ...inputOf(t, service, 'mine'), ...more }
      const answer = await t.wica.services.call(caller, name, input)
      waits ||= answer.type === 'waiting'
    }
    await t.settle()
    const after = new Set(rows())
    expect([name, before.filter((row) => !after.has(row))]).toEqual([name, []])
    if (ERASES.test(name)) expect([name, waits]).toEqual([name, true])
    if (name !== services.at(-1)?.name) await t.close()
  }
})

/** What tells a row from the others of its table, whatever else changes in it. */
const identity = (table: string, row: Record<string, unknown>) =>
  `${table} ${JSON.stringify(
    Object.fromEntries(
      Object.entries(row).filter(
        ([column]) =>
          /^(id|name|owner|owner_key|person_id|provider|subject|email|key)$/u.test(column) &&
          !(column === 'name' && row.id !== undefined),
      ),
    ),
  )}`
