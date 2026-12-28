// The answers people set, in one table, whatever the database (ADR 0084).

import { type SQL, sql } from 'drizzle-orm'
import { fail, ok, type Result } from '../../result.ts'
import {
  namesNothing,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../../storage.ts'
import type {
  Answer,
  Permission,
  PermissionFailure,
  PermissionLevel,
  PermissionStore,
  PermissionTarget,
} from '../port.ts'
import { levelsOf } from '../port.ts'

type Row = {
  readonly person_id: string | null
  readonly api_key_id: string | null
  readonly oauth_client_id: string | null
  readonly organization_id: string | null
  readonly agent_id: string | null
  readonly connector_id: string | null
  readonly machine_id: string | null
  readonly endpoint_id: string | null
  readonly action: string | null
  readonly answer: Answer
}
/** What an answer names: `machine_id` stands for a machine, paired or at an address. */
type Columns = Omit<Row, 'answer' | 'endpoint_id'>
type Named = Partial<Columns>

const levelColumns = (level: PermissionLevel): Named => {
  switch (level.kind) {
    case 'instance':
      return {}
    case 'organization':
      return { organization_id: level.organizationId }
    case 'person':
      return { person_id: level.personId }
    case 'agent':
      return { agent_id: level.agentId }
    case 'program':
      return {
        person_id: level.personId,
        ...(level.program.kind === 'key'
          ? { api_key_id: level.program.id }
          : { oauth_client_id: level.program.id }),
      }
  }
}

const levelOf = (row: Row): PermissionLevel => {
  if (row.agent_id !== null) return { kind: 'agent', agentId: row.agent_id }
  if (row.organization_id !== null)
    return { kind: 'organization', organizationId: row.organization_id }
  if (row.person_id === null) return { kind: 'instance' }
  const personId = row.person_id
  if (row.api_key_id !== null)
    return { kind: 'program', personId, program: { kind: 'key', id: row.api_key_id } }
  if (row.oauth_client_id !== null)
    return { kind: 'program', personId, program: { kind: 'client', id: row.oauth_client_id } }
  return { kind: 'person', personId }
}

const permissionOf = (row: Row): Permission => ({
  level: levelOf(row),
  on: {
    ...(row.connector_id === null ? {} : { connectorId: row.connector_id }),
    // One Wica reaches at an address is a machine for whoever sets an answer.
    ...((row.machine_id ?? row.endpoint_id) === null
      ? {}
      : { machineId: (row.machine_id ?? row.endpoint_id) as string }),
    ...(row.action === null ? {} : { action: row.action }),
  },
  answer: row.answer,
})

const LEVEL = [
  'person_id',
  'api_key_id',
  'oauth_client_id',
  'organization_id',
  'agent_id',
] as const satisfies readonly (keyof Columns)[]
const TARGET = [
  'connector_id',
  'machine_id',
  'action',
] as const satisfies readonly (keyof Columns)[]
const ALL = [...LEVEL, ...TARGET] as const

/** The rows whose `columns` hold exactly what `named` gives them, and nothing where it is silent. */
const exactly = (columns: readonly (keyof Columns)[], named: Named): SQL =>
  sql.join(
    columns.map((column) =>
      column === 'machine_id'
        ? sql`coalesce(machine_id, endpoint_id, '') = ${named[column] ?? ''}`
        : sql`coalesce(${sql.identifier(column)}, '') = ${named[column] ?? ''}`,
    ),
    sql` and `,
  )

const targetColumns = (on: PermissionTarget): Named => ({
  connector_id: on.connectorId ?? null,
  machine_id: on.machineId ?? null,
  action: on.action ?? null,
})

/** A stable order: what is set for everything first, then by what each one names. */
const orderOf = ({ on }: Permission) =>
  [on.connectorId ?? '', on.machineId ?? '', on.action ?? ''].join('\n')

const attempt = async <T>(run: () => Promise<T>): Promise<Result<T, PermissionFailure>> => {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

/** The machine of this identifier that Wica reaches at an address. */
const atAddress = (id: string) => sql`select id from machine_endpoints where id = ${id}`

export function permissionStore(db: PostgresDatabase | SqliteDatabase): PermissionStore {
  const read = (where: SQL) =>
    attempt(async () =>
      (await rowsFrom<Row>(db, sql`select * from permissions where ${where}`))
        .map(permissionOf)
        .toSorted((a, b) => (orderOf(a) < orderOf(b) ? -1 : 1)),
    )
  const columns = sql.join(
    [...ALL, 'endpoint_id', 'answer'].map((it) => sql.identifier(it)),
    sql`, `,
  )
  const one = sql.join(
    [...LEVEL, 'connector_id', 'machine_id', 'endpoint_id', 'action'].map(
      (it) => sql`coalesce(${sql.identifier(it)}, '')`,
    ),
    sql`, `,
  )

  return {
    at: (level) => read(exactly(LEVEL, levelColumns(level))),
    reaching(asker) {
      return read(
        sql.join(
          levelsOf(asker).map((level) => sql`(${exactly(LEVEL, levelColumns(level))})`),
          sql` or `,
        ),
      )
    },
    ofPerson: (personId) =>
      read(sql`person_id = ${personId}
        or agent_id in (select id from rooms where person_id = ${personId})`),
    async set(level, on, answer) {
      const named = { ...levelColumns(level), ...targetColumns(on) }
      const done = await attempt(async () => {
        if (answer === null)
          await rowsFrom(
            db,
            sql`delete from permissions where ${exactly(ALL, named)} returning answer`,
          )
        else
          await rowsFrom(
            db,
            sql`insert into permissions (${columns})
              values (${sql.join(
                [
                  ...ALL.map((it) =>
                    it === 'machine_id' && named[it]
                      ? sql`case when exists (${atAddress(named[it])}) then null else ${named[it]} end`
                      : sql`${named[it] ?? null}`,
                  ),
                  sql`(${atAddress(named.machine_id ?? '')})`,
                  sql`${answer}`,
                ],
                sql`, `,
              )})
              on conflict (${one}) do update set answer = excluded.answer
              returning answer`,
          )
      })
      return done.ok || !namesNothing(done.failure.cause) ? done : fail({ _tag: 'NotFound' })
    },
    forget: (level) =>
      attempt(async () => {
        await rowsFrom(
          db,
          sql`delete from permissions where ${exactly(LEVEL, levelColumns(level))} returning answer`,
        )
      }),
    warned: (personId) =>
      attempt(async () => {
        const found = await rowsFrom(
          db,
          sql`select person_id from yolo_warnings where person_id = ${personId}`,
        )
        return found.length > 0
      }),
    warn: (personId, at) =>
      attempt(async () => {
        await rowsFrom(
          db,
          sql`insert into yolo_warnings (person_id, warned_at)
            values (${personId}, ${'run' in db ? at.getTime() : at.toISOString()})
            on conflict do nothing returning person_id`,
        )
      }),
  }
}
