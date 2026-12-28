// Everything a person can do is a tool their agents can use (ADR 0056), held on the whole of Wica
// with every module turned on: each route reaches a service or says here why it has none, each
// service asks the authorization before it does anything, and no agent changes a permission,
// whatever the rules on tool calls allow.

import { expect, test } from 'bun:test'
import { createInstanceSettings } from '../../src/platform/settings.ts'
import type { Hono } from 'hono'
import { asPerson } from '../../src/authz/port.ts'
import { SERVED } from '../../src/services/http.ts'
import { cloudflareFront } from '../../src/platform/cloudflare.ts'
import { Refusal } from '../../src/services/port.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'
import { closed } from '../auth/fake-sign-in.ts'

/** Each route as `GET /path`, with the service it reaches. */
const routesOf = (app: Hono) =>
  app.routes
    .filter(({ method, path }) => method !== 'ALL' || !path.includes('*'))
    .map(({ method, path, handler }) => ({
      route: `${method} ${path}`,
      service: (handler as { [SERVED]?: string })[SERVED],
    }))

/** The routes that reach no service, each with why no agent has a tool for it. */
const WITHOUT_SERVICE: Readonly<Record<string, string>> = {
  'GET /health': 'tells whether the server runs, to anyone',
  'GET /machines/suites': 'what a machine asks before it pairs',
  'POST /machines/pairings': 'what a machine asks before it pairs',
  'GET /machines/pairings/:id': 'what a machine asks while it pairs',
  'DELETE /machines/pairings/:id': 'what a machine asks while it pairs',
  'GET /machines/connect/:machineId': "a machine's own connection",
  'POST /agents/hooks/:token': 'an outside service wakes an agent',
  'GET /auth/callback': "a Connector's sign-in comes back, then finish_connector_sign_in",
  'GET /api/models/sign-ins/callback': "a provider's sign-in comes back",
  'GET /api/models/sign-ins/back': "a provider's sign-in comes back",
  'GET /api/streams/:stream': 'what a screen shows as it changes',
  'GET /api/streams/:stream/socket': 'what a screen shows as it changes',
  'GET /api/conversations/:conversation/files': 'the files of a conversation, no tool of an agent',
  'POST /api/conversations/:conversation/files': 'the bytes of a file pass as a stream',
  'GET /api/files/:file': 'the bytes of a file pass as a stream',
  'DELETE /api/files/:file': 'the files of a conversation, no tool of an agent',
  'ALL /mcp': 'the Wica MCP, whose tools reach the services',
  'GET /auth/way': 'signing in',
  'GET /auth/session': 'signing in',
  'DELETE /auth/session': 'signing out',
  'POST /auth/guests': 'starting as a guest',
  'GET /.well-known/oauth-authorization-server': 'a program signs in',
  'GET /.well-known/oauth-protected-resource': 'a program signs in',
  'POST /oauth/register': 'a program signs in',
  'GET /oauth/authorize': 'a program signs in',
  'GET /oauth/requests/:id': 'a program signs in',
  'POST /oauth/requests/:id': 'a program signs in',
  'POST /oauth/token': 'a program signs in',
  'POST /oauth/revoke': 'a program signs out',
}

/** The services no route reaches, each with why. */
const WITHOUT_ROUTE: Readonly<Record<string, string>> = {
  propose_change: 'only an agent proposes',
  write_to_agent: 'only an agent writes to another one; the person writes in its conversation',
  sign_in_connector_account: "the page's button signs in at once, with start_connector_sign_in",
}

test('every route reaches a service, or says why no agent has a tool for it', async () => {
  const t = await whole()
  const served = new Map<string, string | undefined>()
  // A middleware comes under the same path as the route it guards, without a service.
  for (const { route, service } of routesOf(t.wica.app))
    served.set(route, served.get(route) ?? service)
  const without = [...served].filter(([, service]) => service === undefined).map(([it]) => it)
  expect(without.toSorted()).toEqual(Object.keys(WITHOUT_SERVICE).toSorted())

  const reached = new Set(served.values())
  const unreached = [...t.wica.services.all.keys()].filter((name) => !reached.has(name))
  expect(unreached.toSorted()).toEqual(Object.keys(WITHOUT_ROUTE).toSorted())
  await t.close()
})

test("on Cloudflare, every route of a service is answered where the person's agents live", async () => {
  const t = await whole()
  const forwarded: string[] = []
  const front = cloudflareFront({
    db: t.db,
    auth: { mode: { kind: 'sign-in', signIn: closed } },
    settings: createInstanceSettings({ store: t.ports.settings, now: t.now }),
    now: t.now,
    machines: {
      objects: { get: () => ({ fetch: async () => new Response(null, { status: 404 }) }) },
    },
    forward: async (personId) => {
      forwarded.push(personId)
      return new Response('there')
    },
  })
  const cookie = await signedIn(t.ports.auth, 'ada')
  for (const { route, service } of routesOf(t.wica.app)) {
    if (service === undefined) continue
    const [method = '', path = ''] = route.split(' ')
    const answer = await front.request(path.replaceAll(/:[a-z]+/giu, 'x'), {
      method,
      headers: cookie,
    })
    expect([route, await answer.text()]).toEqual([route, 'there'])
  }
  expect(new Set(forwarded)).toEqual(new Set(['ada']))
  await t.close()
})

test('every service has a name of its own, words, and what it changes when it is a permission', async () => {
  const t = await whole()
  const sent = await t.wica.agents.send('ada', t.agent, [{ type: 'text', text: 'Hello.' }])
  expect(sent.ok).toBe(true)
  await t.settle()
  const given = (t.model.requests[0]?.tools ?? []).map(({ name }) => name)
  expect(given).toContain('use_wica_tool')
  for (const service of t.wica.services.all.values()) {
    expect(service.name).toMatch(/^[a-z]+(_[a-z]+)*$/u)
    expect([service.name, service.description.length > 10]).toEqual([service.name, true])
    if (service.kind === 'permission')
      expect([service.name, typeof service.says]).toEqual([service.name, 'function'])
    // The tools a conversation has over itself answer before the services, so none bears the
    // name of a service, unless it is that service, given as a tool of its own (ADR 0058).
    expect([service.name, given.includes(service.name)]).toEqual([
      service.name,
      service.direct === true,
    ])
  }
  await t.close()
})

/** What a service takes, as far as its schema tells, naming what the world holds. */
function sampleOf(t: Whole, schema: any, name = ''): unknown {
  if (schema?.enum) return schema.enum[0]
  const known: Record<string, unknown> = {
    agent: t.agent,
    conversation: t.agent,
    id: t.agent,
    organization: 'acme',
    person: 'bob',
    role: 'admin',
    level: 'person',
    rule: { tool: 'send_to_conversation', answer: 'allow' },
    rules: [{ tool: 'send_to_conversation', answer: 'allow' }],
    grants: { connectors: null, machines: null, skills: null, models: null },
    email: 'bob@example.com',
    cap: { kind: 'amount', amount: 5 },
    budget: { kind: 'amount', amount: 5 },
    parts: [{ type: 'text', text: 'Hello.' }],
    until: undefined,
    service: 'add_administrator',
    input: { person: 'bob' },
    catalogId: 'notion',
    url: 'https://example.com/mcp',
    at: undefined,
    theme: 'dark',
    owner: undefined,
    visibility: { level: 'private' },
  }
  if (name in known) return known[name]
  if (schema?.type === 'object')
    return Object.fromEntries(
      Object.entries(schema.properties ?? {})
        .map(([key, value]) => [key, sampleOf(t, value, key)] as const)
        .filter(([, value]) => value !== undefined),
    )
  if (schema?.type === 'array') return [sampleOf(t, schema.items)]
  if (schema?.type === 'boolean') return true
  if (schema?.type === 'number' || schema?.type === 'integer') return 5
  return 'something'
}

const INTERFACE = {
  kind: 'person',
  personId: 'ada',
  credential: 'session',
  rights: ['wica'],
} as const

test('no service does or tells anything to whom the authorization refuses', async () => {
  const t = await whole()
  t.refuseAll()
  // Only the refused call is kept, so that the same call sent again gets the same answer.
  const before = t.read()
  for (const service of t.wica.services.all.values()) {
    const input = sampleOf(t, service.input)
    const { name } = service
    const asked = await t.wica.services.byPerson(INTERFACE, name, input)
    expect([name, asked instanceof Refusal]).toEqual([name, true])
    const caller = await t.caller(t.agent, `refused-${name}`)
    const called = await t.wica.services.call(caller, name, input)
    expect([name, called.type]).toEqual([name, 'refused'])
  }
  expect({ ...t.read(), service_calls: '' }).toEqual({ ...before, service_calls: '' })
  await t.close()
})

test('no agent changes a permission, whatever the rules allow', async () => {
  const t = await whole()
  const all = [{ tool: '*', answer: 'allow' }] as never
  expect((await t.ports.rules.setRules('instance', all, t.now())).ok).toBe(true)
  const state = async () => [
    t.read(['permission_rules', 'temporary_roles', 'instance_admins', 'api_keys']),
    // An organization an agent creates belongs to its person; the roles of the others stay.
    await t.ports.orgs.members('acme'),
    t.columns('conversations', [
      'connectors',
      'machines',
      'skills',
      'models',
      'temporary_grants',
      'rules',
    ]),
  ]
  const before = await state()
  for (const service of t.wica.services.all.values()) {
    await t.wica.services.call(
      await t.caller(t.agent, `any-${service.name}`),
      service.name,
      sampleOf(t, service.input),
    )
    expect([service.name, await state()]).toEqual([service.name, before])
  }
  await t.settle()
  await t.close()
})

test('what an agent always asks is what the decision lists, with a rule that allows all', async () => {
  // ADR 0056: "Deleting the account, erasing something for good, rewriting a conversation and
  // accepting a legal text always need the person."
  const always = {
    'deleting the account': ['delete_my_account', 'erase_account'],
    'erasing for good': [
      'erase_conversation',
      'erase_from_shelf',
      'delete_skill',
      'remove_machine',
      'remove_endpoint',
      'remove_local_server',
      'remove_connector',
      'remove_connector_account',
      'sign_out_connector_account',
      'disconnect_model',
      'remove_model_server',
      'remove_passkey',
      'remove_password',
      'disconnect_everything_else',
      'withdraw_invitation',
      'remove_notification_device',
      // Its saved secret goes with it.
      'remove_instance_model',
      'remove_linked_billing',
      'remove_connector_client',
      'remove_email',
      'remove_history_search',
      // ADR 0080: "Going on without files that are missing, or forgetting a place that holds some
      // alone, always needs the administrator."
      'change_place_without_missing_files',
      'leave_files_service',
      'give_up_files_service',
    ],
    // ADR 0081: "Letting a directory say who has access, and which roles its groups give, always needs
    // the administrator."
    'letting a directory decide': [
      'make_scim_token',
      'set_scim_groups',
      'set_scim_claim',
      'remove_scim',
    ],
    // ADR 0081: "Saying where Wica reads the address of visitors always needs the administrator."
    'saying who sent a request': ['set_proxy', 'remove_proxy'],
    'rewriting a conversation': ['rewrite_conversation'],
    'accepting a legal text': ['accept_text'],
    // ADR 0080: "What sends something of the people to another service, and what declares that the
    // terms of a provider are met, always needs the administrator."
    'sending elsewhere, or declaring terms met': [
      'set_instance_model',
      'set_provider_way',
      'set_linked_billing',
      'set_connector_client',
      'set_email',
      'set_history_search',
      'set_files_service',
    ],
  }
  const t = await whole()
  const all = [{ tool: '*', answer: 'allow' }] as never
  expect((await t.ports.rules.setRules('instance', all, t.now())).ok).toBe(true)
  const thing = await t.wica.services.byPerson(asPerson('ada'), 'write_on_shelf', {
    conversation: t.agent,
    name: 'Letter',
    text: 'Dear all',
  })
  const input = {
    thing: (thing as { id: string }).id,
    conversation: t.other,
    itemId: 'i',
    person: 'bob',
    text: 'terms',
    version: '1',
  }
  for (const name of Object.values(always).flat()) {
    const service = t.wica.services.all.get(name)
    const taken = Object.keys((service?.input.properties ?? {}) as object)
    const given = Object.fromEntries(Object.entries(input).filter(([key]) => taken.includes(key)))
    const call = await t.wica.services.call(await t.caller(t.agent, name), name, given)
    // Agreeing and typing a secret are both only the person's to do.
    const waits = { for: expect.stringMatching(/^(?:agreement|secret)$/u) }
    expect([name, call]).toMatchObject([name, { type: 'waiting', wait: waits }])
  }
  // A new one comes here, under what the decision says of it.
  const kinds = [...t.wica.services.all.values()].filter(({ kind }) => kind === 'always')
  expect(kinds.map(({ name }) => name).toSorted()).toEqual(Object.values(always).flat().toSorted())
  await t.close()
})

test('each service that runs an organization or Wica says so, so that no editor answers for it', async () => {
  const RUNS = ['instance.administer', 'organization.administer', 'organization.own', 'quota.set']
  // They tell the person about themself, what they administer included, and `list_requests` the
  // names of their organizations.
  const TELL = ['read_account', 'export_my_data', 'list_requests']
  const t = await whole()
  const found: [string, boolean][] = []
  for (const service of t.wica.services.all.values()) {
    // An editor answers for neither of these kinds.
    if (['permission', 'answer'].includes(service.kind)) continue
    const caller = await t.caller(t.agent, `runs-${service.name}`)
    const input = sampleOf(t, service.input) as Record<string, unknown>
    const secrets =
      typeof service.secrets === 'function'
        ? await service.secrets({ principal: caller.principal, person: 'ada' }, input)
        : (service.secrets ?? [])
    for (const { name } of secrets) delete input[name]
    t.asked.length = 0
    await t.wica.services.call(caller, service.name, input)
    const runs = !TELL.includes(service.name) && t.asked.some((action) => RUNS.includes(action))
    found.push([service.name, runs])
  }
  expect(
    found.map(([name]) => [name, t.wica.services.all.get(name)?.administers === true]),
  ).toEqual(found)
  await t.settle()
  await t.close()
})
