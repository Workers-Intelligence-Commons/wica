// Everything an agent can do in a turn asked by someone who is not its owner (ADR 0082), at each
// level its owner shares it at. Dora has nothing here but the agent Ada shares with her. Every
// service runs on what Ada has beside that agent, then on the agent itself, while Ada's answers let
// everything go ahead: what then happens is written below, and a new service fails here until it is.

import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { type Caller, Refusal } from '../../src/services/port.ts'
import { filled, inputOf } from '../fixtures/filled-wica.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'
import { yolo } from '../yolo.ts'

setDefaultTimeout(240_000)
let t: Whole
afterEach(() => t.close())

/** What only Ada reads, in whatever shape it comes back. */
const HERS = /pelican|-(?:shown|acmes)/u
const PELICAN = 'pelican'

async function scene() {
  t = await filled()
  const ada = asPerson('ada')
  await t.ports.auth.people.create({ id: 'dora', name: 'dora', at: t.now() })
  await t.wica.agents.rename('ada', t.other, `Papers of ${PELICAN}`)
  await t.wica.agents.send('ada', t.other, [{ type: 'text', text: PELICAN }])
  const question = await t.wica.services.byPerson(ada, 'start_conversation', { title: PELICAN })
  const kept = await t.wica.services.byPerson(ada, 'write_on_shelf', {
    conversation: t.other,
    name: PELICAN,
    text: PELICAN,
  })
  const own = await t.wica.services.byPerson(ada, 'write_on_shelf', {
    conversation: t.agent,
    name: 'Letter',
    text: 'Two cats.',
  })
  for (const path of ['person/home.md', `agent/${t.agent}/own.md`])
    await t.wica.services.byPerson(ada, 'save_note', { path, text: 'Two cats.' })
  for (const path of [`agent/${t.other}/own.md`, 'organization/acme/plans.md'])
    await t.wica.services.byPerson(ada, 'save_note', { path, text: PELICAN })
  // It was given one of each but an access to models, and Ada has others.
  const given = {
    agent: t.agent,
    connectors: ['connector-mine'],
    machines: ['machine-mine'],
    skills: ['skill-mine'],
    models: [],
  }
  const { agent: _agent, ...lists } = given
  expect(await t.wica.services.byPerson(ada, 'set_agent_grants', given)).toMatchObject(lists)
  await t.settle()
  const [asked, theirs, its] = [question, kept, own].map((it) => (it as { id: string }).id)
  return { question: asked ?? '', kept: theirs ?? '', own: its ?? '' }
}

async function shared(level: 'use' | 'manage') {
  const to = { kind: 'person', personId: 'dora' } as const
  const given = { to, level, givenBy: 'ada', givenAt: t.now() }
  expect((await t.ports.access.give('agent', t.agent, given)).ok).toBe(true)
}

const askedByDora = (caller: Caller): Caller =>
  caller.principal.kind === 'agent'
    ? { ...caller, principal: { ...caller.principal, askedBy: ['dora'] } }
    : caller

type Service = NonNullable<ReturnType<Whole['wica']['services']['all']['get']>>

/** The services that name an agent as one of their levels. */
const PERMISSIONS = ['read_permissions', 'set_permission']

/** What the fields of a service name when it acts on one agent, and on the thing kept there. */
function inputAbout(
  service: Service,
  agent: string,
  thing: string,
  rest = inputOf(t, service, 'mine'),
): Record<string, unknown> {
  const { properties = {} } = service.input as { properties?: Record<string, { type?: string }> }
  const on = { kind: 'agent', id: agent }
  const later = new Date(t.now().getTime() + 3_600_000).toISOString()
  const known: Record<string, unknown> = {
    agent,
    conversation: agent,
    thing: properties['thing']?.type === 'object' ? on : thing,
    things: [thing],
    with: { kind: 'person', id: 'bob' },
    level: PERMISSIONS.includes(service.name) ? 'agent' : 'use',
    id: PERMISSIONS.includes(service.name) ? agent : undefined,
    path: `agent/${agent}/${service.name === 'save_note' ? 'new' : 'own'}.md`,
    to: `agent/${agent}/moved.md`,
    old: 'Two',
    new: 'Three',
    pattern: '.',
    query: service.name === 'search_messages' ? PELICAN : undefined,
    version: service.name === 'save_note' ? undefined : 1,
    call: 'none',
    callId: 'none',
    itemId: 'none',
    journal: agent,
    from: later,
    at: service.name === 'set_agent_timer' ? undefined : later,
    data: {},
    answer: { kind: 'text', text: 'Yes' },
    decision: { answer: 'allow' },
  }
  // The list, not one of it.
  const { timer, ...others } = rest
  return {
    ...others,
    ...(timer === undefined || service.name === 'list_agent_timers' ? {} : { timer }),
    ...Object.fromEntries(
      Object.entries(known).filter(([field, value]) => field in properties && value !== undefined),
    ),
  }
}

/** Everything else a service may name of what Ada has: nothing of it is the agent's. */
const beyond = (service: Service, { question, kept }: Awaited<ReturnType<typeof scene>>) => {
  const mine = inputAbout(service, t.other, kept)
  const fields = (service.input['properties'] ?? {}) as object
  return [
    mine,
    ...['shown', 'acmes', 'wicas'].map((place) => ({
      ...inputOf(t, service, place),
      ...inputAbout(service, t.other, kept, {}),
    })),
    ...('conversation' in fields ? [{ ...mine, conversation: question }] : []),
    // In every conversation at once.
    ...(service.name === 'search_messages' ? [{ query: PELICAN }] : []),
    ...('path' in fields ? [{ ...mine, path: 'organization/acme/plans.md' }] : []),
    ...('owner' in fields
      ? [
          { ...mine, owner: { kind: 'organization', id: 'acme' } },
          { ...mine, owner: { kind: 'instance' } },
        ]
      : []),
  ]
}

/** Whether a service names one agent, or what is kept there. */
const namesOne = (service: Service) =>
  PERMISSIONS.includes(service.name) ||
  ['agent', 'conversation', 'thing', 'things', 'path'].some(
    (field) => field in ((service.input['properties'] ?? {}) as object),
  )

/** The strongest of what came of several tries. */
const RANK = ['-', 'unseen', 'refused', 'invalid', 'waits', 'done', 'LEAKS'] as const
type Came = (typeof RANK)[number]
const strongest = (all: readonly Came[]) =>
  all.toSorted((a, b) => RANK.indexOf(b) - RANK.indexOf(a))[0] ?? '-'

const outcome = (error: string): Came =>
  error === 'InvalidRequest' ? 'invalid' : /Unknown|NotFound/u.test(error) ? 'unseen' : 'refused'

/** What comes of a service: on what is beyond the agent, then on the agent itself. */
async function cameOf(
  service: Service,
  there: Awaited<ReturnType<typeof scene>>,
  tried: (input: Record<string, unknown>) => Promise<Came>,
): Promise<string> {
  const all: Came[] = []
  for (const input of beyond(service, there)) all.push(await tried(input))
  const itself = namesOne(service) ? await tried(inputAbout(service, t.agent, there.own)) : '-'
  return `${strongest(all)} ${itself}`
}

/**
 * What comes of every service, on what is beyond the agent then on the agent itself: asked by Dora who
 * may use it, asked by Dora who manages it, and agreed to by Dora in a turn of Ada's. `-` is what
 * waits for nobody, or names no agent.
 */
const COMES: Readonly<Record<string, readonly string[]>> = {
  // A reminder is not theirs alone to end, so it waits for whoever manages the agent.
  'unseen waits, unseen done, refused done': ['cancel_agent_timer'],
  // The same, for one that is cancelled already here, or is not.
  'unseen waits, unseen refused, refused done': ['postpone_agent_timer', 'restore_agent_timer'],
  // What was given to it, and the notes it reads: the rest of the lists stays out.
  'done -, done -, done -': [
    'gather_notes',
    'list_connectors',
    'list_known_services',
    'list_notes',
  ],
  // Never an agent's own to do, or a change of permission, which only its owner is proposed.
  'refused -, refused -, - -': [
    'accept_account_request',
    'accept_contact',
    'add_administrator',
    'add_member_by_email',
    'add_notification_device',
    'answer_credit_request',
    'answer_model_sign_in',
    'answer_request',
    'approve_machine',
    'ask_contact',
    'ask_for_account',
    'block_person',
    'change_bank',
    'change_username',
    'choose_payer',
    'close_terminal',
    'confirm_notification_address',
    'create_api_key',
    'credit_bank',
    'cut_copy_link',
    'disconnect_everything_else',
    'disconnect_program',
    'finish_connector_sign_in',
    'give_access_back',
    'invite_to_sign_up',
    'leave_organization',
    'list_local_servers',
    'list_waiting_notifications',
    'make_bank',
    'make_scim_token',
    'make_sign_in_link',
    'mark_seen',
    'open_terminal',
    'propose_change',
    'read_my_account_request',
    'read_notification_key',
    'refuse_account_request',
    'refuse_contact',
    'remove_administrator',
    'remove_contact',
    'remove_local_server',
    'remove_member',
    'remove_scim',
    'revoke_api_key',
    'set_local_server',
    'set_member_role',
    'set_model_price',
    'set_scim_claim',
    'set_scim_groups',
    'set_sign_up',
    'start_connector_sign_in',
    'take_copy',
    'unblock_person',
    'use_setup_token',
    'withdraw_contact_request',
    'withdraw_invitation',
  ],
  // What Ada has beside it, and what she may do here: neither asked, nor agreed to in her place.
  'refused -, refused -, refused -': [
    'accept_text',
    'add_connector_account',
    'add_endpoint',
    'add_model_server',
    'change_button',
    'change_place_without_missing_files',
    'check_instance_setting',
    'connect_model_key',
    'connect_service',
    'create_agent',
    'create_channel',
    'create_organization',
    'create_skill',
    'delete_my_account',
    'delete_skill',
    'disconnect_model',
    'erase_account',
    'export_my_data',
    'find_conversations',
    'finish_setup',
    'give_connector_key',
    'give_up_files_service',
    'keep_files_here',
    'leave_files_service',
    'list_accepted_texts',
    'list_account_requests',
    'list_accounts',
    'list_administrators',
    'list_agents',
    'list_all_organizations',
    'list_api_keys',
    'list_banks',
    'list_buttons',
    'list_candidates',
    'list_contacts',
    'list_copy_links',
    'list_endpoints',
    'list_everyones_models',
    'list_model_access',
    'list_models',
    'list_my_machines',
    'list_notification_channels',
    'list_other_access',
    'list_programs',
    'list_requests',
    'list_shared_with_me',
    'list_skills',
    'list_texts_to_accept',
    'list_trash',
    'list_ways_in',
    'list_what_to_give',
    'offer_provider',
    'open_new_agent_conversation',
    'open_setup_conversation',
    'read_account',
    'read_around',
    'read_copy_link',
    'read_default_model',
    'read_file_space',
    'read_instance_limits',
    'read_instance_settings',
    'read_key_credit',
    'read_notification_settings',
    'read_organization',
    'read_organization_limits',
    'read_person',
    'read_sign_up',
    'read_spending',
    'read_waiting_request',
    'remove_button',
    'remove_connector',
    'remove_connector_account',
    'remove_connector_client',
    'remove_email',
    'remove_endpoint',
    'remove_history_search',
    'remove_instance_model',
    'remove_linked_billing',
    'remove_machine',
    'remove_model_server',
    'remove_notification_device',
    'remove_passkey',
    'remove_password',
    'remove_proxy',
    'rename_api_key',
    'rename_connector_account',
    'rename_person',
    'send_trial_email',
    'set_connector_client',
    'set_default_model',
    'set_email',
    'set_files_service',
    'set_history_search',
    'set_instance_model',
    'set_language',
    'set_linked_billing',
    'set_notification_settings',
    'set_provider_way',
    'set_proxy',
    'set_server_limits',
    'set_spending_limit',
    'set_text_size',
    'set_theme',
    'sign_in_connector_account',
    'sign_in_to_model',
    'sign_out_connector_account',
    'start_conversation',
    'start_wiconseil',
    'stop_moving_files',
    'test_notifications',
    'try_proxy',
    'turn_notification_device',
    'update_connector',
    'update_skill',
  ],
  // The same, in its own room as in any other.
  'refused refused, refused refused, refused refused': ['make_button'],
  // Its own notes.
  'refused done, refused done, - done': ['move_note'],
  // Its own notes, read or written.
  'refused done, refused done, refused done': [
    'edit_note',
    'read_note',
    'save_note',
    'search_messages',
    'search_notes',
  ],
  // Answers of a person, and changes of permission.
  'refused refused, refused refused, - -': [
    'close_folder',
    'close_link',
    'decide_call',
    'give_access',
    'give_to_agent',
    'let_agents_go_on',
    'make_copy_link',
    'make_link',
    'open_folder',
    'open_on_shelf',
    'pass_page_request',
    'read_page',
    'renew_agent_webhook',
    'send_from_kept_page',
    'send_from_page',
    'set_agent_grants',
    'set_permission',
    'take_access',
    'take_from_agent',
  ],
  // A bank and what pays for a Wicamarade of hers: nobody else learns that they exist.
  'unseen -, unseen -, refused -': ['read_bank', 'read_payer', 'remove_bank'],
  // Its shelf, whole.
  'unseen done, unseen done, - done': [
    'bring_back_text',
    'edit_on_shelf',
    'list_text_versions',
    'put_back_on_shelf',
    'read_from_shelf',
    'rename_on_shelf',
    'take_off_shelf',
    'write_on_shelf',
  ],
  // Its own conversation, as whoever may talk there has it.
  'unseen done, unseen done, refused done': [
    'answer_question',
    'interrupt_conversation',
    'list_agent_timers',
    'list_shelf',
    'make_shelf_folder',
    'move_on_shelf',
    'read_agent',
    'read_answer',
    'read_conversation_details',
    'read_look',
    'read_messages',
    'read_sheet',
    'resume_conversation',
    'show_branch',
  ],
  // The same, on what this scene does not hold: the right was given, and the input refused.
  'unseen invalid, unseen invalid, - done': ['change_kept_page'],
  // The same.
  'unseen invalid, unseen invalid, refused done': [
    'add_steps',
    'answer_tool_question',
    'keep_page_on_shelf',
    'read_channel_now',
    'send_to_conversation',
  ],
  // Only a person changes what was said.
  'unseen invalid, unseen invalid, refused refused': ['rewrite_conversation'],
  // Its settings, for whoever manages it.
  'unseen refused, unseen done, refused done': [
    'arrange_conversation',
    'change_agent',
    'change_conversation',
    'decorate_room',
    'dress_crab',
    'put_away_agent',
    'read_access',
    'read_lasting_permission',
    'read_permissions',
    'read_waiting_call',
    'reset_look',
    'restore_conversation',
    'set_agent_budget',
    'set_agent_timer',
    'set_agent_wake_limit',
    'take_down_picture',
    'trash_conversation',
  ],
  // The same, where nobody changed anything yet: the right was given, and there is nothing to undo.
  'unseen refused, unseen invalid, refused done': ['undo_look'],
  // What erases for good is its owner's alone.
  'unseen refused, unseen refused, - refused': ['erase_from_shelf'],
  // Refused for what it names, which this scene does not hold.
  'unseen refused, unseen refused, refused done': ['write_to_agent'],
  // What erases for good, or makes an agent, is its owner's alone.
  'unseen refused, unseen refused, refused refused': [
    'erase_conversation',
    'give_conversation_agent',
  ],
  // It is no channel, and holds no such file.
  'unseen refused, unseen unseen, refused done': ['change_channel', 'hang_picture'],
  // No such file, no sheet and no Wiconseil is there.
  'unseen unseen, unseen unseen, refused done': [
    'change_step',
    'keep_file_on_shelf',
    'put_back_sheet',
    'remove_step',
    'take_down_sheet',
    'write_wiconseil_card',
  ],
}

test('every service, in a turn asked by someone else, stays within the agent and what they may reach', async () => {
  await scene()
  const names = [...t.wica.services.all.keys()].toSorted()
  await t.close()
  const table: Record<string, string[]> = {}
  for (const name of names) {
    const came: string[] = []
    let n = 0
    const named = () => t.wica.services.all.get(name) as Service
    for (const level of ['use', 'manage'] as const) {
      const there = await scene()
      await shared(level)
      await yolo(t.ports, 'ada')
      const asked = async (input: Record<string, unknown>): Promise<Came> => {
        const caller = askedByDora(await t.caller(t.agent, `${name}-${++n}`))
        // A note is read before it changes.
        if (name === 'edit_note')
          await t.wica.services.call(caller, 'read_note', { path: input['path'] })
        const answer = await t.wica.services.call(caller, name, input)
        if (answer.type === 'waiting') return 'waits'
        if (answer.type === 'refused') return outcome(answer.refusal.error)
        const value = answer.type === 'done' ? answer.value : answer
        return HERS.test(JSON.stringify(value ?? '')) ? 'LEAKS' : 'done'
      }
      came.push(await cameOf(named(), there, asked))
      await t.settle()
      await t.close()
    }
    // In a turn of Ada's own that asks about everything, Dora agrees in her place.
    const there = await scene()
    await shared('manage')
    await t.ports.permissions.set({ kind: 'person', personId: 'ada' }, {}, 'ask')
    const agreed = async (input: Record<string, unknown>): Promise<Came> => {
      const caller = await t.caller(t.agent, `${name}-${++n}`)
      const answer = await t.wica.services.call(caller, name, input)
      if (answer.type !== 'waiting') return '-'
      const said = await t.wica.services.decide(asPerson('dora'), caller, { answer: 'allow' })
      return said instanceof Refusal ? 'refused' : 'done'
    }
    came.push(await cameOf(named(), there, agreed))
    await t.settle()
    const key = came.join(', ')
    ;(table[key] ??= []).push(name)
    if (name !== names.at(-1)) await t.close()
  }
  expect(table).toEqual(COMES as Record<string, string[]>)
})

/**
 * The tools an agent holds beside the services, by what they reach in a turn someone else asked for.
 * What each one refuses is tried in the tests of a shared agent, through the API.
 */
const HELD: Readonly<Record<string, readonly string[]>> = {
  'its own conversation': [
    'search_history',
    'read_history',
    'compact_conversation',
    'current_time',
    'show_page',
    'update_page',
    'ask_user',
  ],
  'tells its owner': ['notify'],
  'what it does later, for whoever asked, until their access ends': ['set_timer', 'list_timers'],
  "the same, and what ends another's waits for whoever manages it": ['set_check', 'cancel_timer'],
  "nothing: the questions of its owner's own": ['search_conversations', 'read_conversation'],
  'the services, classified above': ['find_wica_tools', 'use_wica_tool'],
  'the skills it was given': ['load_skill'],
  'the machines it was given, under its answers': [
    'machines__list_machines',
    'machines__read_file',
    'machines__list_dir',
    'machines__write_file',
    'machines__edit_file',
    'machines__run_command',
    'machines__start_process',
    'machines__read_process',
    'machines__stop_process',
    'machines__list_processes',
    'machines__list_machine_tools',
    'machines__call_machine_tool',
  ],
}

test('every tool an agent holds itself says what it reaches for someone else', async () => {
  t = await whole()
  await t.ports.auth.people.create({ id: 'dora', name: 'dora', at: t.now() })
  await shared('use')
  const from = { kind: 'someone', personId: 'dora', name: 'dora' } as const
  await t.wica.agents.send('ada', t.agent, [{ type: 'text', text: 'Hello' }], { from })
  await t.settle()
  const held = (t.model.requests.at(-1)?.tools ?? []).map(({ name }) => name)
  expect(held.filter((name) => !t.wica.services.all.has(name)).toSorted()).toEqual(
    Object.values(HELD).flat().toSorted(),
  )
})
