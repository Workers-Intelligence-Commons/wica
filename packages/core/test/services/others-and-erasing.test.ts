// Two facts of a call are decided once, from what it really touches (ADR 0017, 0056): whether it
// concerns other people than the person or runs an organization or this Wica, which no editor
// answers for, and whether it erases something nothing brings back, which asks the person even with YOLO.
// Both are held here on every service, against what the authorization is asked and what the
// storage loses.

import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
import type { Action, Resource } from '../../src/authz/port.ts'
import type { Principal } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { filled, inputOf, PLACES } from '../fixtures/filled-wica.ts'
import { yolo } from '../yolo.ts'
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
    await t.ports.permissions.set({ kind: 'instance' }, {}, 'ask')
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

/** What erases for ever, which the owner decided asks whatever is answered. */
const ERASES_FOR_EVER = [
  'delete_my_account',
  'delete_skill',
  'erase_account',
  'erase_conversation',
  'erase_from_shelf',
]
/**
 * The other services that end or take away something, each with why it erases nothing of the
 * person's for ever. A new one is added here once somebody asked themself that question.
 */
const ENDS: Readonly<Record<string, string>> = {
  cancel_agent_timer: "a timer is the agent's own, which sets it again",
  disconnect_everything_else: 'the person signs in again and connects each program again',
  disconnect_model: 'the person gives the key or signs in again',
  give_up_files_service: 'its files stay in the service, and setting it again finds them',
  leave_files_service: 'its files stay in the service, and setting it again finds them',
  remove_connector: 'the service keeps everything, and connecting it again finds it',
  remove_connector_account: 'the service keeps everything, and signing in again finds it',
  remove_connector_client: 'the administrator gives the client again',
  remove_email: 'the administrator sets the server of messages again',
  remove_endpoint: 'an address to give again',
  remove_history_search: 'the administrator sets the search again',
  remove_instance_model: 'the administrator gives the key again',
  remove_linked_billing: 'the administrator sets the billing again',
  remove_local_server: 'a declaration to make again',
  remove_machine: 'the machine keeps everything, and pairing it again finds it',
  remove_model_server: 'an address to give again',
  remove_notification_device: 'the device is turned on again',
  remove_passkey: 'the person makes another one',
  remove_password: 'the person sets another one',
  remove_proxy: 'the administrator sets the proxy again',
  remove_scim: 'the administrator sets the directory again',
  sign_out_connector_account: 'the person signs in again',
  update_connector: 'a new address signs the accounts out, and the person signs in again',
  withdraw_invitation: 'the administrator invites again',
}
const NAMED_LIKE_ONE =
  /^(remove|delete|erase|disconnect|sign_out|withdraw|cancel|forget|clear|leave|give_up)_/u

test('with YOLO, what erases for ever still asks, and nothing else does', async () => {
  t = await filled()
  const services = [...t.wica.services.all.values()]
  await t.close()
  const asks: string[] = []
  const ends = new Set<string>()
  for (const { name, kind } of services) {
    if (kind === 'permission' || kind === 'answer') continue
    // A call may change what the next one acts on, so each service gets its own Wica.
    t = await filled()
    await yolo(t.ports, 'ada')
    const service = t.wica.services.all.get(name)!
    const fields = Object.keys((service.input.properties ?? {}) as object)
    const rows = () =>
      Object.entries(t.read()).flatMap(([table, text]) =>
        (JSON.parse(text) as Record<string, unknown>[]).map((row) => identity(table, row)),
      )
    const before = rows()
    let call = 0
    for (const more of [
      {},
      ...(fields.includes('url') ? [{ url: 'https://else.example/mcp' }] : []),
    ]) {
      const caller = await t.caller(t.agent, `${name}-${++call}`)
      const input = { ...inputOf(t, service, 'mine'), ...more }
      const answer = await t.wica.services.call(caller, name, input)
      // A secret to type and a sign-in to finish are the person's to do, and no question.
      if (answer.type === 'waiting' && answer.wait.for === 'agreement') asks.push(name)
    }
    await t.settle()
    const after = new Set(rows())
    if (NAMED_LIKE_ONE.test(name) || before.some((row) => !after.has(row))) ends.add(name)
    if (name !== services.at(-1)?.name) await t.close()
  }
  expect(asks.toSorted()).toEqual(ERASES_FOR_EVER)
  expect([...ends].filter((name) => !ERASES_FOR_EVER.includes(name)).toSorted()).toEqual(
    Object.keys(ENDS).toSorted(),
  )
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
