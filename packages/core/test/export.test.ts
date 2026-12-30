// What a person takes away with everything their account holds: what each table that names someone
// becomes in it, and that what they wrote is in it wherever Wica keeps it.

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { asPerson } from '../src/authz/port.ts'
import { getTableConfig as postgresConfig } from 'drizzle-orm/pg-core'
import { getTableConfig as sqliteConfig } from 'drizzle-orm/sqlite-core'
import { schemaFiles } from '../schema-files.ts'
import { filled } from './fixtures/filled-wica.ts'
import { arrive } from './fixtures/signed-in.ts'
import { everywhere, obedient } from './fixtures/two-people.ts'
import { accountIn } from './fixtures/unzip.ts'
import { loadTables } from './schema-parity.ts'

setDefaultTimeout(60_000)
let close = async () => {}
afterEach(() => close())

/** Where the export holds what is in each of these tables. */
const EXPORTED: Readonly<Record<string, string>> = {
  agent_checks: 'checks',
  agent_person_settings: 'notificationSettings',
  agent_timers: 'timers',
  api_keys: 'apiKeys',
  banks: 'banks',
  connector_accounts: 'connectors',
  connectors: 'connectors',
  consent_events: 'consents',
  conversations: 'conversations',
  files: 'files',
  gifts: 'copyLinks',
  instance_admins: 'account',
  machine_endpoints: 'machineServers',
  machines: 'machines',
  memberships: 'account',
  model_defaults: 'defaultModel',
  model_servers: 'modelServers',
  notes: 'notes',
  own_buttons: 'buttons',
  people: 'account',
  permissions: 'permissions',
  secrets: 'secrets',
  shelf_things: 'shelf',
  shelf_versions: 'shelf',
  skills: 'skills',
  usernames: 'account',
}

const PROOF = 'It proves who the person is, or opens something in their name.'
const PASSING = 'It lasts only while something is under way.'
const WORKINGS = 'Wica notes it to do its work, and the person neither wrote nor chose it.'
const OTHERS = "It is about someone's place in what belongs to others or to the whole Wica."
const UNDECIDED = 'Nobody has decided yet whether it leaves.'
/** Why the export leaves out each of the others. */
const LEFT_OUT: Readonly<Record<string, string>> = {
  account_requests: OTHERS,
  agent_access: UNDECIDED,
  agent_held_notifications: PASSING,
  bank_access: UNDECIDED,
  bank_people: UNDECIDED,
  blocks: UNDECIDED,
  channel_access: UNDECIDED,
  connector_access: UNDECIDED,
  connector_sign_ins: PASSING,
  contact_request_shares: UNDECIDED,
  contact_requests: UNDECIDED,
  contacts: UNDECIDED,
  directory_group_members: OTHERS,
  earlier_programs: PASSING,
  guests: PROOF,
  identities: UNDECIDED,
  link_removals: OTHERS,
  links: UNDECIDED,
  machine_access: UNDECIDED,
  machine_background_calls: PASSING,
  machine_local_servers: 'Its command line may hold a key. ' + UNDECIDED,
  machine_tasks: PASSING,
  model_access: UNDECIDED,
  model_connections: UNDECIDED,
  model_prices: UNDECIDED,
  model_sign_ins: PASSING,
  model_warnings: WORKINGS,
  note_reads: WORKINGS,
  oauth_authorizations: PROOF,
  oauth_tokens: PROOF,
  passkeys: PROOF,
  passwords: PROOF,
  people_here: WORKINGS,
  quota_caps: UNDECIDED,
  quota_usage: UNDECIDED,
  quota_wake_limits: UNDECIDED,
  quota_wakes: UNDECIDED,
  rooms: WORKINGS,
  said_messages: WORKINGS,
  scim_users: OTHERS,
  seen_marks: UNDECIDED,
  service_calls: UNDECIDED,
  sessions: PROOF,
  setup_tokens: PROOF,
  shelf_folder_access: UNDECIDED,
  sign_in_proofs: PROOF,
  sign_up_invitations: OTHERS,
  skill_access: UNDECIDED,
  spendings: UNDECIDED,
  temporary_roles: OTHERS,
  yolo_warnings: WORKINGS,
}

/** A column that holds someone without a foreign key to say so. */
const SOMEONE = /^(owner|person|payer|author|sender|by|from_id|to_id|\w+_by|(\w+_)?person_id)$/u

/** The names of the tables that name a person. */
const naming = (tables: readonly Shape[]) =>
  tables
    .filter(({ columns, people }) => people || columns.some((column) => SOMEONE.test(column)))
    .map(({ name }) => name)
    .toSorted()

test('a table that names a person is in the export, or left out for a reason', async () => {
  const { postgres, sqlite } = await loadTables([schemaFiles.postgres, schemaFiles.sqlite])
  const listed = [...Object.keys(EXPORTED), ...Object.keys(LEFT_OUT)].toSorted()
  expect(
    naming(postgres.map((it) => shapeOf(postgresConfig(it), (to) => postgresConfig(to).name))),
  ).toEqual(listed)
  expect(
    naming(sqlite.map((it) => shapeOf(sqliteConfig(it), (to) => sqliteConfig(to).name))),
  ).toEqual(listed)

  const t = await filled()
  close = t.close
  const exported = await t.wica.services.byPerson(asPerson('ada'), 'export_my_data', {} as never)
  const { body } = exported as { readonly body: ReadableStream }
  const held = Object.keys(await accountIn(new Response(body)))
  expect(Object.values(EXPORTED).filter((key) => !held.includes(key))).toEqual([])
})
type Shape = {
  readonly name: string
  readonly columns: readonly string[]
  readonly people: boolean
}
const shapeOf = <Table>(
  config: {
    readonly name: string
    readonly columns: readonly { readonly name: string }[]
    readonly foreignKeys: readonly { reference: () => { readonly foreignTable: Table } }[]
  },
  nameOf: (table: Table) => string,
): Shape => ({
  name: config.name,
  columns: config.columns.map(({ name }) => name),
  people: config.foreignKeys.some((key) => nameOf(key.reference().foreignTable) === 'people'),
})

for (const [composition, compose] of Object.entries(everywhere))
  describe(composition, () => {
    test('what they wrote is in it, and no word of someone else nor any token', async () => {
      const t = await compose(obedient)
      close = async () => {
        await t.settle()
        await t.close()
      }
      const headers = {
        ada: await arrive(t.ports.auth, 'ada'),
        bob: await arrive(t.ports.auth, 'bob'),
      }
      const calls = async (person: 'ada' | 'bob', method: string, path: string, body?: object) => {
        const answer = await t.fetch(
          new Request(`http://localhost/api${path}`, {
            method,
            headers: {
              ...headers[person],
              origin: 'http://localhost',
              ...(body === undefined ? {} : { 'content-type': 'application/json' }),
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
        )
        if (answer.status >= 300)
          expect([method, path, answer.status, await answer.text()]).toEqual([])
        return answer
      }
      const makes = async (person: 'ada' | 'bob', path: string, body: object) =>
        (await (await calls(person, 'POST', path, body)).json()) as Record<string, string>
      const at = new Date()
      const writes = async (kind: 'person' | 'agent', id: string, path: string, text: string) => {
        const note = { root: { kind, id }, path, text, links: [], askedBy: ['dora'] } as const
        expect((await t.ports.notes.write(note, null, at)).ok).toBe(true)
      }
      const his = (await makes('bob', '/agents', { name: 'Cook' }))['id'] as string
      await writes('person', 'ada', 'garden/roses.md', 'Prune in March.')
      await writes('agent', t.agent, 'general.md', 'You help Ada.')
      await writes('person', 'bob', 'secret.md', 'Not hers.')
      await writes('agent', his, 'general.md', 'Not hers either.')
      const gift = {
        name: 'Gardener',
        about: 'It plans a garden.',
        instructions: 'You help someone grow vegetables.',
      }
      const link = await makes('ada', `/agents/${t.agent}/copies`, gift)
      await makes('ada', `/agents/${t.agent}/timers`, { note: 'Water them.', inMinutes: 60 })

      // What is in the trash is theirs too.
      await calls('ada', 'DELETE', `/conversations/${t.agent}`)

      const file = await accountIn(await calls('ada', 'GET', '/me/export'))
      expect(file['notes']).toEqual([
        {
          agentId: null,
          path: 'garden/roses.md',
          text: 'Prune in March.',
          links: [],
          updatedAt: at.toISOString(),
        },
        expect.objectContaining({
          agentId: t.agent,
          path: 'general.md',
          text: 'You help Ada.',
        }),
      ])
      const agentId = t.agent
      expect(file['copyLinks']).toEqual([expect.objectContaining({ agentId, ...gift })])
      expect(file['timers']).toEqual([expect.objectContaining({ agentId, note: 'Water them.' })])
      const text = JSON.stringify(file)
      for (const hidden of [link['token'] as string, 'Not hers', 'dora'])
        expect(text).not.toContain(hidden)
    })
  })
