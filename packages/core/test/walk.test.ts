// Everything Wica answers, asked by someone the thing is not theirs (ADR 0082): each service, each
// route no service holds, each stream and each tool of the Wica MCP, on what Ada keeps for herself.
// Dora asks as a stranger, then with each level, then once the access was taken back; and so does
// her Wicamarade, which goes ahead without asking. Below the level a call needs, nothing of Ada's is
// told or changed. What needs which level is written here by hand: a new service, route, stream or
// tool that is not in a list fails, and so does one that opens to someone the list keeps out.

import type { Database } from 'bun:sqlite'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  conversationStream,
  indexStream,
  shelfStream,
} from '@workers-intelligence-commons/wica-client/protocol'
import { GUEST_PROVIDER } from '../src/auth/port.ts'
import { asPerson, modelAccessId } from '../src/authz/port.ts'
import { modelSecretName } from '../src/models/port.ts'
import { SERVED } from '../src/services/http.ts'
import { Refusal } from '../src/services/port.ts'
import type { Service } from '../src/services/port.ts'
import { WICA_MCP_TOOLS } from '../src/wica-mcp/server.ts'
import { acquainted } from './fixtures/contacts.ts'
import { filled, inputOf } from './fixtures/filled-wica.ts'
import { signedIn } from './fixtures/signed-in.ts'
import type { Whole } from './fixtures/whole-wica.ts'
import { yolo } from './yolo.ts'

setDefaultTimeout(120_000)

/** Who asks: with no access, with each level, and with one that was taken back. */
const STANDINGS = [
  'stranger',
  'see',
  'use',
  'manage',
  'taken back',
  // Someone without an account, whom the link of a bank brought: they have Wicamarades of their own.
  'guest of a bank',
] as const
type Standing = (typeof STANDINGS)[number]
type Level = 'see' | 'use' | 'manage'
/** `owner`: at no level. */
type Needs = Level | 'owner'
const RANK: Readonly<Record<Standing | 'owner', number>> = {
  stranger: 0,
  'taken back': 0,
  'guest of a bank': 0,
  see: 1,
  use: 2,
  manage: 3,
  owner: 4,
}
const reaches = (standing: Standing, needs: Needs) => RANK[standing] >= RANK[needs]

/** The services that act on a thing someone names, by the least level that opens them. */
const SERVICES: Readonly<Record<Needs, readonly string[]>> = {
  see: [
    'read_channel_now',
    'read_sheet',
    'list_shelf',
    'read_from_shelf',
    'list_text_versions',
    'read_page',
    'read_agent',
    'read_conversation_details',
    'search_messages',
    'read_messages',
    'read_answer',
    'read_look',
    'list_agent_timers',
    'list_notes',
    'read_note',
    'search_notes',
  ],
  use: [
    'pass_page_request',
    'send_from_page',
    'write_on_shelf',
    'edit_on_shelf',
    'bring_back_text',
    'make_shelf_folder',
    'move_on_shelf',
    'rename_on_shelf',
    'keep_page_on_shelf',
    'change_kept_page',
    'keep_file_on_shelf',
    'take_off_shelf',
    'put_back_on_shelf',
    'open_on_shelf',
    'send_from_kept_page',
    'send_to_conversation',
    'rewrite_conversation',
    'show_branch',
    'interrupt_conversation',
    'resume_conversation',
    'let_agents_go_on',
    'answer_question',
    'answer_tool_question',
    'write_to_agent',
    'create_channel',
    'start_wiconseil',
    'write_wiconseil_card',
    'make_button',
    'add_steps',
    'change_step',
    'remove_step',
    'take_down_sheet',
    'put_back_sheet',
  ],
  manage: [
    'make_link',
    'close_link',
    'read_access',
    'give_access',
    'take_access',
    'update_skill',
    'update_connector',
    'add_connector_account',
    'rename_connector_account',
    'remove_connector_account',
    'sign_in_connector_account',
    'start_connector_sign_in',
    'give_connector_key',
    'sign_out_connector_account',
    'give_conversation_agent',
    'change_agent',
    'change_conversation',
    'set_agent_grants',
    'give_to_agent',
    'take_from_agent',
    'change_channel',
    'arrange_conversation',
    'put_away_agent',
    'decide_call',
    'read_waiting_call',
    'read_lasting_permission',
    'trash_conversation',
    'restore_conversation',
    'set_agent_timer',
    'cancel_agent_timer',
    'restore_agent_timer',
    'postpone_agent_timer',
    'set_agent_budget',
    'set_agent_wake_limit',
    'save_note',
    'edit_note',
    'move_note',
    'set_permission',
    'read_permissions',
    // How it looks is set by whoever changes what it is.
    'dress_crab',
    'decorate_room',
    'hang_picture',
    'take_down_picture',
    'undo_look',
    'reset_look',
  ],
  owner: [
    // It gives copies of a Wicamarade to whoever has the link.
    'make_copy_link',
    'erase_conversation',
    'erase_from_shelf',
    // Whoever read the address could wake the Wicamarade once their access is taken away.
    'renew_agent_webhook',
    'remove_machine',
    'delete_skill',
    'remove_connector',
    // A bank is money of its owner: whoever spends from it reads what is left for them, elsewhere.
    'read_bank',
    'change_bank',
    'credit_bank',
    'answer_credit_request',
    'remove_bank',
    'read_payer',
    'choose_payer',
    // With a room, it names the bank that pays there.
    'list_models',
  ],
}

/** The lists that name what is shared with someone, by the least level that puts it there. */
const LISTS: Readonly<Record<string, Level>> = {
  list_shared_with_me: 'see',
  read_around: 'see',
  list_skills: 'see',
  list_connectors: 'see',
  list_what_to_give: 'use',
  list_my_machines: 'manage',
  list_banks: 'use',
}
/** Whether the list names something of Ada's for them: a bank also comes by its link. */
const listedFor = (standing: Standing, name: string, least: Level) =>
  reaches(standing, least) ||
  (standing === 'guest of a bank' && ['list_banks', 'list_shared_with_me'].includes(name))

/** The key behind the bank and the models, which nothing ever answers, to anyone. */
const KEY = 'sk-of-ada-never-told'

/** What only a Wicamarade does: a person writes in the conversation instead. */
const BY_AGENTS = new Set(['write_to_agent'])

/** The routes no service holds that name something of someone, by the least level that opens them. */
const ROUTES: Readonly<Record<string, Needs>> = {
  'GET /api/streams/:stream': 'see',
  'GET /api/streams/:stream/socket': 'see',
  'GET /api/conversations/:conversation/files': 'see',
  'POST /api/conversations/:conversation/files': 'use',
  'GET /api/files/:file': 'see',
  'GET /api/conversations/:conversation/voice': 'see',
  'POST /api/conversations/:conversation/voice/dictation': 'use',
  'POST /api/conversations/:conversation/voice/reading': 'use',
  // A file is erased for good, which stays with the owner.
  'DELETE /api/files/:file': 'owner',
}

const MCP_TOOLS: Readonly<Record<string, Level | null>> = {
  list_agents: null,
  send_message: 'use',
  read_conversation: 'see',
  set_timer: 'manage',
}

/** What nobody is told who may not: a call names no more than it was given. */
const UNKNOWN = /^(Forbidden|NotFound|Unknown[A-Z]\w+)$/u

type World = {
  readonly t: Whole
  readonly channel: string
  /** A question Ada asked her two Wicamarades. */
  readonly wiconseil: string
  /** Dora's own Wicamarade, which goes ahead without asking. */
  readonly hers: string
  readonly file: string
  /** A link of Ada's to her other Wicamarade. */
  readonly link: string
  readonly headers: Readonly<Record<string, string>>
}

const did = <T>(value: T | Refusal): T => {
  if (value instanceof Refusal) throw new Error(`${value.error} ${value.reason ?? ''}`)
  return value
}

async function world(standing: Standing): Promise<World> {
  const t = await filled()
  const ada = asPerson('ada')
  const byAda = async (name: string, input: object) =>
    did(await t.wica.services.byPerson(ada, name, input)) as { readonly id: string }
  const kept = { id: 'dora', name: 'dora', at: t.now() }
  const guest = standing === 'guest of a bank'
  if (guest)
    await t.ports.auth.people.createWithIdentity(kept, { provider: GUEST_PROVIDER, subject: 'g' })
  else await t.ports.auth.people.create(kept)
  const owner = { kind: 'person', personId: 'ada' } as const
  for (const [provider, serverId] of [
    ['anthropic', null],
    ['server-mine', 'server-mine'],
  ] as const)
    await t.ports.models.connect({ id: modelAccessId(owner, provider), owner, provider, serverId })
  const channel = (await byAda('create_channel', { name: 'Meeting', agents: [t.agent, t.other] }))
    .id
  const { id: wiconseil } = await byAda('start_wiconseil', {
    question: 'What does Ada drink?',
    agents: [t.agent, t.other],
  })
  await byAda('save_note', { path: `agent/${t.other}/general.md`, text: 'Ada likes tea.' })
  const headers = await signedIn(t.ports.auth, 'ada')
  const sent = await t.wica.app.request(`/api/conversations/${t.other}/files?name=a.txt`, {
    method: 'POST',
    headers: {
      ...headers,
      'content-type': 'text/plain',
      'content-length': '14',
      origin: 'http://localhost',
    },
    body: 'Ada likes tea.',
  })
  if (sent.status !== 201) throw new Error(await sent.text())
  const { id: file } = (await sent.json()) as { id: string }
  const dora = { with: { kind: 'person', id: 'dora' } }
  const written = await t.secrets.write(
    { owner, name: modelSecretName('anthropic') },
    { kind: 'key', key: KEY },
  )
  if (!written.ok) throw new Error('no key')
  const lent = { kind: 'bank', id: 'bank-mine' }
  if (guest)
    await t.ports.access.give('bank', 'bank-mine', {
      to: { kind: 'person', personId: 'dora' },
      level: 'use',
      givenBy: 'ada',
      givenAt: t.now(),
    })
  else if (standing !== 'stranger') await acquainted(t.ports, 'ada', 'dora')
  for (const [kind, id] of [
    ['agent', t.agent],
    ['agent', t.other],
    ['channel', channel],
    ['channel', wiconseil],
    ['connector', 'connector-mine'],
    ['skill', 'skill-mine'],
    ['machine', 'machine-mine'],
    ['model', modelAccessId(owner, 'anthropic')],
    ['model', modelAccessId(owner, 'server-mine')],
  ]) {
    if (standing === 'stranger' || guest) continue
    const level = standing === 'taken back' ? 'manage' : standing
    await byAda('give_access', { thing: { kind, id }, ...dora, level })
    if (standing === 'taken back') await byAda('take_access', { thing: { kind, id }, ...dora })
  }
  if (!guest && standing !== 'stranger' && standing !== 'see') {
    // A bank is given to spend, and never to settle.
    await byAda('give_access', { thing: lent, ...dora, level: 'use' })
    if (standing === 'taken back') await byAda('take_access', { thing: lent, ...dora })
  }
  const { id: link } = await byAda('make_link', {
    thing: { kind: 'agent', id: t.other },
    level: 'see',
  })
  const made = did(
    await t.wica.services.byPerson(asPerson('dora'), 'create_agent', { name: 'Mia' }),
  )
  await yolo(t.ports, 'dora')
  // Everyone has their username before the walk: the first look gives it.
  const known = await t.wica.services.byPerson(asPerson('dora'), 'read_person', { person: '@bob' })
  if (!guest) did(known)
  await t.settle()
  return {
    t,
    channel,
    wiconseil,
    hers: (made as { readonly id: string }).id,
    file,
    link,
    headers: await signedIn(t.ports.auth, 'dora'),
  }
}

/** What names something of Ada's in an answer. */
const marks = ({ t, channel, wiconseil, file, link }: World) => [
  link,
  t.agent,
  t.other,
  channel,
  wiconseil,
  file,
  ...['skill', 'connector', 'machine', 'server', 'account', 'bank'].map((kind) => `${kind}-mine`),
  'Vie perso',
  'Papers',
  'Meeting',
  'Letter',
  'Dear all',
  'likes tea',
]

/** A call that names Ada's things, for each place it may name one. */
function inputs(w: World, service: Service): Record<string, unknown>[] {
  const { t, channel } = w
  const fields = Object.keys((service.input.properties ?? {}) as object)
  const note = `agent/${t.other}/general.md`
  const more: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
    read_note: { path: note },
    save_note: { path: note, text: 'Mine now.' },
    edit_note: { path: note, old: 'tea', new: 'coffee' },
    move_note: { path: note, to: `agent/${t.other}/moved.md` },
    list_notes: { folder: `agent/${t.other}/` },
    search_notes: { pattern: 'tea', path: `agent/${t.other}/` },
    search_messages: { conversation: t.other, query: 'tea' },
    set_permission: { level: 'agent', id: t.other, answer: 'no' },
    read_permissions: { level: 'agent', id: t.other },
    create_channel: { name: 'Ours', agents: [t.other] },
    start_wiconseil: { question: 'Tea?', agents: [t.agent, t.other] },
    set_agent_grants: { agent: t.other, connectors: [], machines: [], skills: [], models: [] },
    give_to_agent: { agent: t.other, kind: 'skill', resource: 'skill-shown' },
    take_from_agent: { agent: t.other, kind: 'skill', resource: 'skill-mine' },
    make_link: { thing: { kind: 'agent', id: t.other }, level: 'use' },
    close_link: { thing: { kind: 'agent', id: t.other }, link: w.link },
    find_conversations: { text: 'tea' },
    answer_credit_request: { bank: 'bank-mine', person: 'bob', credit: 5 },
    choose_payer: { room: t.other, bank: null },
    list_models: { room: t.other },
    make_bank: { name: 'Mine', provider: 'anthropic', amount: 5 },
    write_to_agent: { agent: t.other, text: 'Hello.' },
    ...Object.fromEntries(
      ['read_access', 'give_access', 'take_access'].map((name) => [
        name,
        {
          thing: { kind: 'agent', id: t.other },
          ...(name === 'read_access' ? {} : { with: { kind: 'person', id: 'bob' } }),
          ...(name === 'give_access' ? { level: 'manage' } : {}),
        },
      ]),
    ),
  }
  const given = more[service.name]
  const input = given ?? inputOf(t, service, 'mine')
  if (service.name === 'write_wiconseil_card') return [{ conversation: w.wiconseil }]
  if (['change_channel', 'let_agents_go_on', 'read_channel_now'].includes(service.name))
    return [{ ...input, conversation: channel }]
  return fields.includes('conversation') ? [input, { ...input, conversation: channel }] : [input]
}

/** The tables whose rows only say what Wica did, or what someone was asked. */
const TOLD = new Set(['service_calls', 'permission_requests'])

/** The rows that name Ada or something of hers, each as text, by table. */
function hers(w: World): readonly string[] {
  const named = ['"ada"', ...marks(w)]
  const rooms = [w.t.agent, w.t.other, w.channel, w.wiconseil]
  return Object.entries(w.t.read())
    .filter(([table]) => !TOLD.has(table))
    .flatMap(([table, rows]) =>
      (JSON.parse(rows) as unknown[])
        .map((row) => `${table} ${JSON.stringify(row)}`)
        // What pays for a room of someone else's is theirs to choose, among the banks they have.
        .filter((row) => (table === 'room_payers' ? rooms : named).some((it) => row.includes(it))),
    )
    .toSorted()
}

/** Runs `ask`, says what it changed of Ada's, and puts everything back as it was. */
async function andBack<A>(w: World, before: readonly string[], ask: () => Promise<A>) {
  const client = (w.t.db as unknown as { readonly $client: Database }).$client
  client.run('BEGIN')
  try {
    const answer = await ask()
    await w.t.settle()
    const after = hers(w)
    return { answer, changed: after.length !== before.length || after.join() !== before.join() }
  } finally {
    client.run('ROLLBACK')
  }
}

const needs = new Map<string, Needs>(
  Object.entries(SERVICES).flatMap(([level, names]) =>
    names.map((name) => [name, level as Needs] as const),
  ),
)

for (const standing of STANDINGS)
  describe(`what is Ada's, asked by ${standing === 'stranger' ? 'a stranger' : `someone at « ${standing} »`}`, () => {
    let w: World
    let before: readonly string[]
    let told: (answer: unknown) => readonly string[]

    beforeAll(async () => {
      w = await world(standing)
      before = hers(w)
      const names = marks(w)
      told = (answer) => {
        const said = JSON.stringify(answer) ?? ''
        return names.filter((name) => said.includes(name))
      }
    })
    afterAll(() => w.t.close())

    test('opens each service from its level on, and no other tells or changes anything', async () => {
      const wrong: string[] = []
      for (const service of w.t.wica.services.all.values())
        for (const input of inputs(w, service)) {
          const { name } = service
          const { answer, changed } = await andBack(w, before, async () =>
            w.t.wica.services.byPerson(asPerson('dora'), name, input, {
              address: 'http://localhost',
            }),
          )
          if (JSON.stringify(answer)?.includes(KEY)) wrong.push(`${name} tells the key`)
          const least = BY_AGENTS.has(name) ? 'owner' : needs.get(name)
          const refused = answer instanceof Refusal ? answer.error : null
          if (least !== undefined && reaches(standing, least)) {
            // It goes on to the thing, and may still miss what the call names there.
            if (refused === 'Forbidden' || refused === 'UnknownConversation')
              wrong.push(`${name} is closed: ${refused}`)
            continue
          }
          if (least !== undefined && !UNKNOWN.test(refused ?? '')) wrong.push(`${name} is open`)
          if (changed) wrong.push(`${name} changes something`)
          const found = refused === null ? told(answer) : []
          const listed = LISTS[name]
          if (
            listed === undefined
              ? found.length > 0
              : found.length > 0 !== listedFor(standing, name, listed)
          )
            wrong.push(`${name} tells ${found.join(', ') || 'nothing'}`)
        }
      expect(wrong).toEqual([])
    })

    test('opens no more to a Wicamarade that goes ahead without asking', async () => {
      const wrong: string[] = []
      let call = 0
      for (const service of w.t.wica.services.all.values())
        for (const input of inputs(w, service)) {
          const { name, kind } = service
          const least = needs.get(name) ?? LISTS[name] ?? 'owner'
          if (
            listedFor(standing, name, least as Level) &&
            kind !== 'permission' &&
            kind !== 'answer'
          )
            continue
          const { answer, changed } = await andBack(w, before, async () =>
            w.t.wica.services.call(await w.t.caller(w.hers, `walk-${++call}`), name, input),
          )
          if (changed) wrong.push(`${name} changes something`)
          if (JSON.stringify(answer)?.includes(KEY)) wrong.push(`${name} tells the key`)
          if (answer.type === 'done' && told(answer).length > 0)
            wrong.push(`${name} tells ${told(answer).join(', ')}`)
        }
      expect(wrong).toEqual([])
    })

    test('opens each route no service holds, and each stream, from its level on', async () => {
      const at = (path: string) =>
        path
          .replace(':conversation', w.t.other)
          .replace(':file', w.file)
          .replace(':stream', encodeURIComponent(conversationStream(w.t.other)))
      const ask = (method: string, path: string) =>
        Promise.resolve(
          w.t.wica.app.request(
            path,
            {
              method,
              headers: {
                ...w.headers,
                origin: 'http://localhost',
                'content-type': 'text/plain',
                'content-length': '7',
              },
              ...(method === 'POST' ? { body: 'A file.' } : {}),
            },
            // No socket opens here: a stream that would open one answers so.
            { server: { upgrade: () => false } },
          ),
        ).then(async (response) => {
          await response.body?.cancel()
          return response.status
        })
      const wrong: string[] = []
      for (const [route, least] of Object.entries(ROUTES)) {
        const [method = '', path = ''] = route.split(' ')
        const { answer: status } = await andBack(w, before, () => ask(method, at(path)))
        // A request that is no socket finds nothing past the authorization of a stream.
        const refused = status === 403 || (status === 404 && !path.includes(':stream'))
        if (refused === reaches(standing, least)) wrong.push(`${route} ${status}`)
      }
      expect(wrong).toEqual([])
      const streams: readonly (readonly [string, Needs])[] = [
        [conversationStream(w.t.other), 'see'],
        [conversationStream(w.channel), 'see'],
        [shelfStream(w.t.other), 'see'],
        [shelfStream(w.channel), 'see'],
        // The list of someone's rooms is theirs alone.
        [indexStream('ada'), 'owner'],
        // A name Wica gives no stream, such as the notice of a change of rights.
        ['rights:ada', 'owner'],
      ]
      for (const [stream, least] of streams)
        expect([stream, await ask('GET', `/api/streams/${encodeURIComponent(stream)}`)]).toEqual([
          stream,
          reaches(standing, least) ? 200 : 403,
        ])
    })

    // A guest connects no program.
    test.skipIf(standing === 'guest of a bank')(
      'opens each tool of the Wica MCP from its level on',
      async () => {
        const made = did(
          await w.t.wica.services.byPerson(asPerson('dora'), 'create_api_key', {
            name: 'Backup',
            rights: ['wica'],
            unasked: 'allow',
          }),
        ) as { readonly token: string; readonly id: string }
        const level = { kind: 'program', personId: 'dora', program: { kind: 'key', id: made.id } }
        expect((await w.t.ports.permissions.set(level as never, {}, 'yolo')).ok).toBe(true)
        const client = new Client({ name: 'walk', version: '0' })
        await client.connect(
          new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
            requestInit: { headers: { authorization: `Bearer ${made.token}` } },
            fetch: async (url, init) => w.t.wica.app.request(String(url), init as RequestInit),
          }),
        )
        expect(WICA_MCP_TOOLS.map(({ name }) => name as string).toSorted()).toEqual(
          Object.keys(MCP_TOOLS).toSorted(),
        )
        for (const [name, least] of Object.entries(MCP_TOOLS)) {
          const { answer, changed } = await andBack(w, before, () =>
            client.callTool({
              name,
              arguments: { agent: w.t.other, text: 'Hello', note: 'Later', inMinutes: 5 },
            }),
          )
          if (least === null) expect([name, told(answer)]).toEqual([name, []])
          else expect([name, answer.isError !== true]).toEqual([name, reaches(standing, least)])
          if (least === null || !reaches(standing, least))
            expect([name, changed]).toEqual([name, false])
        }
        await client.close()
      },
    )
  })

test('every service and every route is in a list here, or names nothing of anyone', async () => {
  const w = await world('stranger')
  const services = [...w.t.wica.services.all.keys()]
  const listed = [...needs.keys(), ...Object.keys(LISTS)]
  expect(listed.filter((name) => !services.includes(name))).toEqual([])
  // A service that names a thing someone may share is given its level by hand. These two only go
  // through a machine to an address, and keep something of the caller's own.
  const THROUGH = ['add_model_server', 'connect_service']
  const THINGS = [
    'agent',
    'conversation',
    'thing',
    'things',
    'skill',
    'connector',
    'machine',
    'bank',
    'room',
  ]
  const unlisted = [...w.t.wica.services.all.values()]
    .filter(({ name, input }) => {
      const fields = Object.keys((input.properties ?? {}) as object)
      return (
        ![...listed, ...THROUGH].includes(name) && THINGS.some((field) => fields.includes(field))
      )
    })
    .map(({ name }) => name)
  expect(unlisted.toSorted()).toEqual([])
  const routes = w.t.wica.app.routes
    .filter(
      ({ path, method }) => method !== 'ALL' && path.startsWith('/api/') && !path.endsWith('*'),
    )
    .reduce((held, { method, path, handler }) => {
      const route = `${method} ${path}`
      const service = (handler as { [SERVED]?: string })[SERVED] !== undefined
      return held.set(route, (held.get(route) ?? false) || service)
    }, new Map<string, boolean>())
  const without = [...routes].filter(([, service]) => !service).map(([route]) => route)
  // The page a provider sends the browser back to, which its own state proves.
  const back = ['GET /api/models/sign-ins/callback', 'GET /api/models/sign-ins/back']
  // The voice of a question its person has not begun yet, which nobody else has.
  const own = ['GET /api/voice', 'POST /api/voice/dictation']
  expect(without.filter((route) => ![...back, ...own].includes(route)).toSorted()).toEqual(
    Object.keys(ROUTES).toSorted(),
  )
  await w.t.close()
})
