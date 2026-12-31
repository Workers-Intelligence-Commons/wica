// Before ADR 0084, the rules on tool calls and what each Wicamarade was given were JSON texts beside
// the conversations and the people. A database that still holds some gives them to the tables of
// today here, before anything reads those, and then empties the texts.
//
// Every write keeps the strictest answer when the same one is there already, so a translation that
// stopped half way, or that two processes make at once, ends in the same place.

import { type SQL, sql } from 'drizzle-orm'
import { maySendOrWake } from '../auth/programs.ts'
import type { Rights } from '../authz/port.ts'
import { acceptAsNow } from '../grants/adapters/store.ts'
import type { GrantStore } from '../grants/port.ts'
import { ownerOfKey } from '../orgs/port.ts'
import type { Permission, PermissionLevel, PermissionStore } from '../permissions/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { programNamed } from '../services/callers.ts'
import { type PostgresDatabase, rowsFrom, type SqliteDatabase } from '../storage.ts'
import { PROGRAM_TOOLS } from '@workers-intelligence-commons/wica-client/api'
import { type EarlierConnector, permissionsFrom, type ToolRule } from './earlier-rules.ts'

type Database = PostgresDatabase | SqliteDatabase
type Unavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

export type EarlierPermissions = {
  /** Where the people, the things and the permissions are. */
  readonly common: Database
  /** Where the conversations are: the same, or on Cloudflare the person's own. */
  readonly own: Database
  readonly rights: Pick<Rights, 'denyOwn'>
  readonly now: () => Date
}

const rulesOf = (text: string | null): readonly ToolRule[] =>
  text === null ? [] : (JSON.parse(text) as readonly ToolRule[])

const text = (value: string | null | undefined): SQL => sql`cast(${value ?? null} as text)`

/** Puts in a table what names only things that are still there. */
async function put(
  db: Database,
  table: string,
  row: Readonly<Record<string, string | null | undefined>>,
  there: readonly (readonly [table: string, id: string | null | undefined])[],
  conflict: SQL = sql`do nothing`,
) {
  const columns = Object.keys(row)
  const known = there
    .filter(([, id]) => id != null)
    .map(([name, id]) => sql`exists (select 1 from ${sql.identifier(name)} where id = ${id})`)
  await rowsFrom(
    db,
    sql`insert into ${sql.identifier(table)} (${sql.join(
      columns.map((it) => sql.identifier(it)),
      sql`, `,
    )})
    select ${sql.join(
      columns.map((it) => text(row[it])),
      sql`, `,
    )}
    where ${known.length === 0 ? sql`1 = 1` : sql.join(known, sql` and `)}
    on conflict ${conflict} returning 1 as put`,
  )
}

const ONE = [
  'person_id',
  'api_key_id',
  'oauth_client_id',
  'organization_id',
  'agent_id',
  'connector_id',
  'machine_id',
  'endpoint_id',
  'action',
]
const strictness = (of: SQL) => sql`case ${of} when 'no' then 0 when 'ask' then 1 else 2 end`
/** An answer that is there already stays unless the other is stricter. */
const STRICTEST = sql`(${sql.join(
  ONE.map((it) => sql`coalesce(${sql.identifier(it)}, '')`),
  sql`, `,
)}) do update set answer = excluded.answer
  where ${strictness(sql`excluded.answer`)} < ${strictness(sql`permissions.answer`)}`

async function keep(db: Database, permissions: readonly Permission[]) {
  for (const { level, on, answer } of permissions) {
    const program = level.kind === 'program' ? level.program : null
    const row = {
      person_id: level.kind === 'person' || level.kind === 'program' ? level.personId : null,
      api_key_id: program?.kind === 'key' ? program.id : null,
      oauth_client_id: program?.kind === 'client' ? program.id : null,
      organization_id: level.kind === 'organization' ? level.organizationId : null,
      agent_id: level.kind === 'agent' ? level.agentId : null,
      connector_id: on.connectorId ?? null,
      machine_id: on.machineId ?? null,
      action: on.action ?? null,
      answer,
    }
    await put(
      db,
      'permissions',
      row,
      [
        ['people', row.person_id],
        ['api_keys', row.api_key_id],
        ['oauth_clients', row.oauth_client_id],
        ['organizations', row.organization_id],
        ['rooms', row.agent_id],
        ['connectors', row.connector_id],
      ],
      STRICTEST,
    )
  }
}

/** The Connectors a query over `connectors c` keeps, with the names of their accounts. */
async function connectorsWhere(db: Database, where: SQL): Promise<readonly EarlierConnector[]> {
  const rows = await rowsFrom<{ id: string; name: string; account: string; label: string }>(
    db,
    sql`select c.id as id, c.name as name, a.id as account, a.label as label
      from connectors c join connector_accounts a on a.connector_id = c.id
      where ${where} order by c.id, a.id`,
  )
  const found = new Map<
    string,
    { id: string; name: string; accounts: { id: string; label: string }[] }
  >()
  for (const { id, name, account, label } of rows) {
    const one = found.get(id) ?? { id, name, accounts: [] }
    one.accounts.push({ id: account, label })
    found.set(id, one)
  }
  return [...found.values()]
}

/** Those a person's calls may reach: theirs, their organizations', the instance's and those shared. */
const reachedBy = (personId: string) => {
  const theirs = sql`(select organization_id from memberships where person_id = ${personId})`
  return sql`c.owner_person_id = ${personId}
    or c.owner_organization_id in ${theirs}
    or (c.owner_person_id is null and c.owner_organization_id is null)
    or exists (select 1 from connector_access x where x.connector_id = c.id
      and (x.person_id = ${personId} or x.organization_id in ${theirs}
        or (x.person_id is null and x.organization_id is null)))`
}

/** The rules of the instance and of each organization. */
async function sharedRules({ common, now }: EarlierPermissions) {
  const levels = await rowsFrom<{ level: string; rules: string }>(
    common,
    sql`select level, rules from permission_rules`,
  )
  if (levels.length === 0) return
  const connectors = await connectorsWhere(common, sql`1 = 1`)
  for (const { level: key, rules } of levels) {
    const owner = ownerOfKey(key)
    if (owner.kind !== 'person') {
      const organizationId = owner.kind === 'organization' ? owner.organizationId : null
      await keep(
        common,
        permissionsFrom({
          level: owner,
          asker: { personId: '', organizationId },
          rules: rulesOf(rules),
          connectors,
          now: now(),
        }),
      )
    }
    await rowsFrom(common, sql`delete from permission_rules where level = ${key} returning level`)
  }
}

/** The programs a person connected before programs had to ask, which go on without asking. */
async function earlierPrograms({ common, rights }: EarlierPermissions) {
  const rows = await rowsFrom<{
    person: string
    key: string | null
    client: string | null
    rights: string
  }>(
    common,
    sql`select person_id as person, api_key_id as key, oauth_client_id as client, rights
      from earlier_programs`,
  )
  for (const { person, key, client, rights: held } of rows) {
    const acts = await maySendOrWake(rights, person, held.split(' '))
    if (acts === null) throw new Error('the rights could not be read')
    const program =
      key === null
        ? { kind: 'client' as const, id: client ?? '' }
        : { kind: 'key' as const, id: key }
    if (acts)
      await keep(
        common,
        PROGRAM_TOOLS.map((action) => ({
          level: { kind: 'program', personId: person, program },
          on: { action },
          answer: 'yolo',
        })),
      )
    await rowsFrom(
      common,
      sql`delete from earlier_programs where person_id = ${person}
        and coalesce(api_key_id, '') = ${key ?? ''} and coalesce(oauth_client_id, '') = ${client ?? ''}
        returning person_id`,
    )
  }
}

type EarlierConversation = {
  readonly id: string
  readonly owner: string
  readonly connectors: string | null
  readonly machines: string | null
  readonly skills: string | null
  readonly models: string | null
  readonly rules: string | null
  readonly place: string | null
}

const KINDS = [
  { kind: 'connectors', table: 'agent_connectors', column: 'connector_id', of: 'connectors' },
  { kind: 'machines', table: 'agent_machines', column: 'machine_id', of: 'machines' },
  { kind: 'machines', table: 'agent_endpoints', column: 'endpoint_id', of: 'machine_endpoints' },
  { kind: 'skills', table: 'agent_skills', column: 'skill_id', of: 'skills' },
  { kind: 'models', table: 'agent_models', column: 'connection_id', of: 'model_connections' },
] as const

/** What one conversation was given, for ever: what it had for a time only is over. */
async function given(common: Database, conversation: EarlierConversation, at: Date) {
  const every = (kind: (typeof KINDS)[number]['kind']) => conversation[kind] === null
  const flags = (['connectors', 'machines', 'skills', 'models'] as const).map((kind) =>
    every(kind) ? 'true' : 'false',
  )
  await rowsFrom(
    common,
    sql`insert into agent_every (agent_id, connectors, machines, skills, models)
      select ${text(conversation.id)}, ${sql.join(
        flags.map((it) => sql.raw(it)),
        sql`, `,
      )}
      where exists (select 1 from rooms where id = ${conversation.id})
      on conflict do nothing returning agent_id`,
  )
  for (const { kind, table, column, of } of KINDS) {
    const ids = JSON.parse(conversation[kind] ?? '[]') as readonly string[]
    for (const id of ids) {
      if (of === 'model_connections') await modelConnection(common, id)
      await put(common, table, { agent_id: conversation.id, [column]: id }, [
        ['rooms', conversation.id],
        [of, id],
      ])
    }
  }
  await acceptAsNow(common, conversation.id, at)
}

/** The row of an access to models a Wicamarade was given before anything was connected there. */
async function modelConnection(common: Database, id: string) {
  const at = id.lastIndexOf('/')
  if (at < 0) return
  const owner = ownerOfKey(id.slice(0, at))
  const person = owner.kind === 'person' ? owner.personId : null
  const organization = owner.kind === 'organization' ? owner.organizationId : null
  await put(
    common,
    'model_connections',
    {
      id,
      owner_person_id: person,
      owner_organization_id: organization,
      provider: id.slice(at + 1),
    },
    [
      ['people', person],
      ['organizations', organization],
    ],
  )
}

/** What each conversation was given and each person's rules, with those of their Wicamarades. */
async function personalRules({ common, own, now }: EarlierPermissions) {
  const conversations = await rowsFrom<EarlierConversation>(
    own,
    sql`select id, owner, connectors, machines, skills, models, rules, place from conversations
      where connectors is null or connectors <> '[]' or machines is null or machines <> '[]'
        or skills is null or skills <> '[]' or models is null or models <> '[]'
        or temporary_grants is not null or rules is not null`,
  )
  const people = await rowsFrom<{ person: string; rules: string }>(
    own,
    sql`select person_id as person, rules from agent_person_settings where rules is not null`,
  )
  const personal = new Map(people.map(({ person, rules }) => [person, rulesOf(rules)]))
  // A seat in a channel has what the Wicamarade that sits there has.
  const holders = conversations.filter(
    ({ place }) =>
      place === null || (JSON.parse(place) as { readonly kind?: string } | null)?.kind !== 'seat',
  )
  for (const conversation of holders) await given(common, conversation, now())

  const ruled = holders.filter(({ rules }) => rulesOf(rules).length > 0)
  for (const personId of new Set([...personal.keys(), ...ruled.map(({ owner }) => owner)])) {
    const all = personal.get(personId) ?? []
    const connectors = await connectorsWhere(common, reachedBy(personId))
    const agentRules = all.filter(({ program }) => program === undefined)
    const level: PermissionLevel = { kind: 'person', personId }
    const asker = { personId, organizationId: null }
    const reached = { connectors, now: now() }
    const theirs = permissionsFrom({ level, asker, rules: agentRules, ...reached })
    const found: Permission[] = [...theirs]
    for (const { id: agentId, rules } of ruled.filter(({ owner }) => owner === personId))
      found.push(
        ...permissionsFrom({
          level: { kind: 'agent', agentId },
          asker: { ...asker, agentId },
          rules: rulesOf(rules),
          beside: agentRules,
          above: theirs,
          ...reached,
        }),
      )
    if (all.length > 0)
      for (const name of await programsOf(common, personId, all)) {
        const program = programNamed(name)
        if (program.kind === 'unknown') continue
        const heard = all.filter(
          (rule) => rule.onlyAgents !== true && (rule.program ?? name) === name,
        )
        const speaksOfIt = all.some((rule) => rule.program === name)
        found.push(
          ...permissionsFrom({
            level: { kind: 'program', personId, program },
            asker: { ...asker, program },
            ...(speaksOfIt ? { rules: heard } : { rules: [], beside: heard }),
            above: theirs,
            ...reached,
          }),
        )
      }
    await keep(common, found)
  }
  // Only once everything is in its table.
  for (const { id } of conversations)
    await rowsFrom(
      own,
      sql`update conversations set connectors = '[]', machines = '[]', skills = '[]', models = '[]',
        temporary_grants = null, rules = null where id = ${id} returning id`,
    )
  for (const { person } of people)
    await rowsFrom(
      own,
      sql`update agent_person_settings set rules = null where person_id = ${person} returning person_id`,
    )
}

/** Every program of the person: those their rules name, their keys and what they signed in to. */
async function programsOf(common: Database, personId: string, rules: readonly ToolRule[]) {
  const held = await rowsFrom<{ name: string }>(
    common,
    sql`select 'key:' || id as name from api_keys where person_id = ${personId}
      union select 'client:' || client_id as name from oauth_tokens where person_id = ${personId}`,
  )
  return new Set([
    ...rules.flatMap(({ program }) => program ?? []),
    ...held.map(({ name }) => name),
  ])
}

/** Gives the tables of today everything `earlier` still holds as it was kept before. */
export async function bringEarlierPermissions(
  earlier: EarlierPermissions,
): Promise<Result<void, Unavailable>> {
  try {
    await earlierPrograms(earlier)
    await sharedRules(earlier)
    await personalRules(earlier)
    return ok(undefined)
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

/** `run`, made once: every caller waits for the same one, and one that failed is made again. */
export function once(run: () => Promise<Result<void, Unavailable>>) {
  let going: ReturnType<typeof run> | null = null
  return async () => {
    const mine = (going ??= run())
    const done = await mine
    if (!done.ok && going === mine) going = null
    return done
  }
}

/** The stores of the permissions and the grants, which answer once `ready` did. */
export function readyStores(
  { permissions, grants }: { readonly permissions: PermissionStore; readonly grants: GrantStore },
  ready: () => Promise<Result<void, Unavailable>>,
) {
  const after =
    <A extends readonly unknown[], T, F extends { readonly _tag: string }>(
      run: (...args: A) => Promise<Result<T, F>>,
    ) =>
    async (...args: A): Promise<Result<T, F | Unavailable>> => {
      const done = await ready()
      return done.ok ? run(...args) : done
    }
  return {
    permissions: {
      at: after(permissions.at),
      reaching: after(permissions.reaching),
      ofPerson: after(permissions.ofPerson),
      set: after(permissions.set),
      forget: after(permissions.forget),
      warned: permissions.warned,
      warn: permissions.warn,
    } satisfies PermissionStore,
    grants: {
      of: after(grants.of),
      set: after(grants.set),
      accepted: after(grants.accepted),
      newer: after(grants.newer),
      dropUnshared: after(grants.dropUnshared),
    } satisfies GrantStore,
  }
}
