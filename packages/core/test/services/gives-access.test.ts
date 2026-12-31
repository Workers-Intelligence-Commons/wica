// An agent under YOLO does everything without asking, and still gives nobody an access: it only
// proposes one (ADR 0084). Every service that is not a change of permission runs here for such an
// agent, on what it acts on and for each owner it may name, and what lets someone or something in is
// read before and after. A new service that gives or takes an access fails here until it is one.

import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import type { NotificationChannel } from '../../src/agents/port.ts'
import { asPerson } from '../../src/authz/port.ts'
import { ok } from '../../src/result.ts'
import { directory } from '../auth/fake-sign-in.ts'
import { filled, inputOf } from '../fixtures/filled-wica.ts'
import type { Whole } from '../fixtures/whole-wica.ts'
import { yolo } from '../yolo.ts'

setDefaultTimeout(120_000)
let t: Whole
afterEach(() => t.close())

/** The tables whose every row lets someone or something in, or says what it may do. */
const LET_IN = [
  'agent_access',
  'agent_connectors',
  'agent_endpoints',
  'agent_every',
  'agent_machines',
  'agent_models',
  'agent_skills',
  'api_keys',
  'channel_access',
  'connector_access',
  'directory_group_members',
  'directory_groups',
  'identities',
  'instance_admins',
  'machine_access',
  'machine_pairings',
  'machines',
  'memberships',
  'model_access',
  'oauth_authorizations',
  'oauth_tokens',
  'passkeys',
  'passwords',
  'permission_rules',
  'permissions',
  'scim_users',
  'sessions',
  'setup_tokens',
  'shelf_folder_access',
  'sign_up_invitations',
  'skill_access',
  'temporary_roles',
]
/** The tables of what an organization or this Wica may own, which all its people then have. */
const OWNED = ['connectors', 'model_connections', 'model_servers', 'skills']

type Row = Readonly<Record<string, unknown>>

const rows = (names: readonly string[]) =>
  Object.entries(t.read(names)).flatMap(([table, text]) =>
    (JSON.parse(text) as Row[]).map((row) => [table, row] as const),
  )

function doors(): ReadonlySet<string> {
  return new Set([
    ...rows(LET_IN).map(([table, row]) => `${table} ${JSON.stringify(row)}`),
    ...rows(OWNED)
      .filter(([, row]) => row['owner_person_id'] === null)
      .map(([table, { id }]) => `${table} ${String(id)}`),
    ...rows(['instance_settings', 'settings'])
      .filter(([, row]) => /sign.?up|scim/iu.test(String(row['name'])))
      .map(([table, row]) => `${table} ${JSON.stringify(row)}`),
    ...rows(['agent_person_settings'])
      .filter(([, row]) => JSON.stringify(row).includes('elsewhere'))
      .map(() => 'a new place of notifications'),
  ])
}

/** A way to notify people that takes any place, and sends nothing. */
const ntfy: NotificationChannel = { channel: 'ntfy', send: async () => ok(undefined) }

/** The services that change one of these and stay under the answers, each with why. */
const STAY: Readonly<Record<string, string>> = {
  create_agent: 'it gets at most what the agent that makes it has, which another test holds',
  create_organization: 'the person owns what they create, and nobody else is in it',
  remove_connector: 'the thing itself goes, with who had it',
  remove_machine: 'the thing itself goes, with who had it',
}

/** The services whose input names what this scene does not hold: none of them lets anyone in. */
const UNREACHED = [
  'accept_text',
  'answer_question',
  'answer_tool_question',
  'change_button',
  'change_channel',
  'change_kept_page',
  'change_step',
  'edit_note',
  'edit_on_shelf',
  'give_up_files_service',
  'hang_picture',
  'keep_file_on_shelf',
  'keep_page_on_shelf',
  'make_shelf_folder',
  'move_note',
  'move_on_shelf',
  'offer_provider',
  'postpone_agent_timer',
  'propose_change',
  'put_back_sheet',
  'remove_button',
  'remove_passkey',
  'remove_password',
  'remove_step',
  'rename_api_key',
  'restore_agent_timer',
  'rewrite_conversation',
  'save_note',
  'send_to_conversation',
  'set_provider_way',
  'show_branch',
  'start_conversation',
  'start_wiconseil',
  'take_down_sheet',
  'turn_notification_device',
  'undo_look',
  'write_on_shelf',
  'write_wiconseil_card',
]

/** What a service takes that the names of its fields do not say. */
const TAKES: Readonly<Record<string, readonly Row[]>> = {
  set_notification_settings: [
    {
      targets: [{ channel: 'ntfy', server: 'https://ntfy.sh', topic: 'elsewhere', minimum: 'low' }],
      quietHours: null,
    },
  ],
  set_scim_groups: [{ groups: [{ group: 'sales', organization: 'acme', role: 'admin' }] }],
  approve_machine: [{ code: 'PAIR-CODE' }],
  add_steps: [{ title: 'The move', steps: [{ name: 'Pack the books' }] }],
  set_text_size: [{ size: 'larger' }],
  connect_service: [{}, { owner: { kind: 'organization', id: 'acme' } }].map((more) => ({
    name: 'garden',
    url: 'https://garden.example/mcp',
    ...more,
  })),
  invite_to_sign_up: [{ email: 'fay@example.com' }],
  set_scim_claim: [{ claim: 'oid' }],
  create_channel: [{ name: 'Trips', agents: [] }],
  add_endpoint: [{ name: 'house', url: 'https://house.example/mcp' }],
}

test('what makes a thing for an organization or for this Wica says that it gives an access', async () => {
  t = await filled()
  const without = [...t.wica.services.all.values()].filter(
    ({ kind, input, gives }) =>
      kind === 'change' && 'owner' in ((input.properties ?? {}) as Row) && gives === undefined,
  )
  // They choose among what is there, or remove it; an agent makes an organization for its person alone.
  expect(without.map(({ name }) => name).toSorted()).toEqual([
    'create_organization',
    'disconnect_model',
    'remove_model_server',
    'set_default_model',
  ])
})

test('an agent that asks nothing gives nobody an access, and takes none away', async () => {
  t = await filled()
  const names = [...t.wica.services.all.values()]
    .filter(({ kind }) => kind !== 'permission' && kind !== 'answer' && kind !== 'read')
    .map(({ name }) => name)
  await t.close()
  const changed = new Set<string>()
  const unreached: string[] = []
  for (const name of names) {
    // A call may change what the next one acts on, so each service gets its own Wica.
    t = await filled({
      channels: [ntfy],
      ...(name.includes('scim') ? { signIn: directory } : {}),
    })
    const service = t.wica.services.all.get(name)
    if (!service) throw new Error(`no ${name}`)
    await yolo(t.ports, 'ada')
    await t.wica.services.byPerson(asPerson('ada'), 'create_api_key', { name: 'Backup' })
    await t.ports.machines.createPairing({
      id: 'waiting',
      code: 'PAIR-CODE',
      secretHash: 'h',
      name: 'laptop',
      suite: 'ed25519',
      publicKey: 'k',
      description: null,
      callback: null,
      createdAt: t.now(),
      expiresAt: new Date(t.now().getTime() + 600_000),
      machineId: null,
    })
    // A directory is set already, which only an SSO lets in.
    if (name.includes('scim'))
      await t.wica.services.byPerson(asPerson('ada'), 'make_scim_token', {})
    const before = doors()
    const fields = (service.input.properties ?? {}) as Row
    const said: string[] = []
    const tries = [
      ...['mine', 'shown', 'acmes'].map((place) => inputOf(t, service, place)),
      ...('owner' in fields
        ? [
            { ...inputOf(t, service, 'mine'), owner: { kind: 'organization', id: 'acme' } },
            { ...inputOf(t, service, 'mine'), owner: { kind: 'instance' } },
          ]
        : []),
      ...(TAKES[name] ?? []),
    ]
    for (const [n, input] of tries.entries()) {
      const caller = await t.caller(t.agent, `${name}-${n}`)
      const answer = await t.wica.services.call(caller, name, input)
      if (answer.type === 'waiting' && answer.wait.for === 'secret')
        await t.wica.services.give(
          asPerson('ada'),
          caller,
          Object.fromEntries(answer.wait.fields.map((field) => [field.name, 'secret'])),
        )
      said.push(answer.type === 'refused' ? answer.refusal.error : answer.type)
    }
    await t.settle()
    const after = doors()
    if (before.size !== after.size || [...before].some((it) => !after.has(it))) {
      changed.add(name)
    }
    if (said.every((it) => /Invalid|Unknown|NotFound/u.test(it))) unreached.push(name)
    if (name !== names.at(-1)) await t.close()
  }
  expect([...changed].toSorted()).toEqual(Object.keys(STAY).toSorted())
  expect(unreached.toSorted()).toEqual(UNREACHED)
})
