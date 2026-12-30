// What each Wicamarade is given, in one table for each kind of thing a key can name, whatever the database.

import { sql } from 'drizzle-orm'
import type { GrantedKind, Grants } from '../../auth/port.ts'
import { fail, ok } from '../../result.ts'
import {
  chunks,
  listed,
  namesNothing,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../../storage.ts'
import type { GrantStore } from '../port.ts'

/** The column that says a Wicamarade has every one of a kind. */
const EVERY = {
  connector: 'connectors',
  machine: 'machines',
  skill: 'skills',
  model: 'models',
} as const satisfies Readonly<Record<GrantedKind, string>>
const KINDS = Object.keys(EVERY) as readonly GrantedKind[]
/** Where the things given one by one are. A machine is paired with Wica, or reached by its address. */
const LISTS = [
  { kind: 'connector', table: 'agent_connectors', thing: 'connector_id', of: 'connectors' },
  { kind: 'machine', table: 'agent_machines', thing: 'machine_id', of: 'machines' },
  { kind: 'machine', table: 'agent_endpoints', thing: 'endpoint_id', of: 'machine_endpoints' },
  { kind: 'skill', table: 'agent_skills', thing: 'skill_id', of: 'skills' },
  { kind: 'model', table: 'agent_models', thing: 'connection_id', of: 'model_connections' },
] as const satisfies readonly { readonly kind: GrantedKind; readonly [name: string]: string }[]

type EveryRow = { readonly agent_id: string } & Readonly<Record<string, boolean | number>>

/** What is given one by one: a kind's list, or the skills of others beside every skill (ADR 0082). */
const namedIn = (grants: Grants, kind: GrantedKind): readonly string[] =>
  grants[kind] ?? (kind === 'skill' ? (grants.shared ?? []) : [])

export function grantStore(db: PostgresDatabase | SqliteDatabase): GrantStore {
  const lite = 'run' in db
  const bool = (value: boolean) => (lite ? (value ? 1 : 0) : value)
  return {
    async of(agentIds) {
      try {
        const found = new Map<
          string,
          Record<GrantedKind, string[] | null> & { shared?: string[] }
        >()
        for (const some of chunks([...new Set(agentIds)])) {
          const [every, ...lists] = await Promise.all([
            rowsFrom<EveryRow>(
              db,
              sql`select * from agent_every where agent_id in (${listed(some)})`,
            ),
            ...LISTS.map(({ table, thing }) =>
              rowsFrom<{ agent_id: string; thing: string }>(
                db,
                sql`select agent_id, ${sql.identifier(thing)} as thing from ${sql.identifier(table)}
                  where agent_id in (${listed(some)}) order by ${sql.identifier(thing)}`,
              ),
            ),
          ])
          for (const row of every) {
            const of = (kind: GrantedKind) => (row[EVERY[kind]] ? null : [])
            found.set(row.agent_id, {
              connector: of('connector'),
              machine: of('machine'),
              skill: of('skill'),
              model: of('model'),
            })
          }
          LISTS.forEach(({ kind }, i) => {
            for (const { agent_id, thing } of lists[i] ?? []) {
              const has = found.get(agent_id)
              if (has === undefined) continue
              if (has[kind] === null && kind === 'skill') (has.shared ??= []).push(thing)
              else has[kind]?.push(thing)
            }
          })
        }
        return ok(found as ReadonlyMap<string, Grants>)
      } catch (cause) {
        return fail({ _tag: 'StorageUnavailable', cause })
      }
    },
    async set(agentId, grants) {
      try {
        const every = KINDS.map((kind) => bool(grants[kind] === null))
        const flags = sql.join(
          KINDS.map((kind) => sql.identifier(EVERY[kind])),
          sql`, `,
        )
        for (const { kind, table, thing } of LISTS) {
          const kept = new Set(namedIn(grants, kind))
          const held = await rowsFrom<{ thing: string }>(
            db,
            sql`select ${sql.identifier(thing)} as thing from ${sql.identifier(table)} where agent_id = ${agentId}`,
          )
          for (const some of chunks(held.map((it) => it.thing).filter((it) => !kept.has(it))))
            await rowsFrom(
              db,
              sql`delete from ${sql.identifier(table)} where agent_id = ${agentId}
                and ${sql.identifier(thing)} in (${listed(some)}) returning agent_id`,
            )
        }
        await rowsFrom(
          db,
          sql`insert into agent_every (agent_id, ${flags})
            values (${agentId}, ${sql.join(
              every.map((it) => sql`${it}`),
              sql`, `,
            )})
            on conflict (agent_id) do update set ${sql.join(
              KINDS.map((kind) => {
                const flag = sql.identifier(EVERY[kind])
                return sql`${flag} = excluded.${flag}`
              }),
              sql`, `,
            )} returning agent_id`,
        )
        for (const { kind, table, thing, of } of LISTS) {
          for (const some of chunks([...new Set(namedIn(grants, kind))]))
            await rowsFrom(
              db,
              sql`insert into ${sql.identifier(table)} (agent_id, ${sql.identifier(thing)})
                select cast(${agentId} as text), id from ${sql.identifier(of)}
                where id in (${listed(some)}) on conflict do nothing returning agent_id`,
            )
        }
        return ok(undefined)
      } catch (cause) {
        return namesNothing(cause)
          ? fail({ _tag: 'NotFound' })
          : fail({ _tag: 'StorageUnavailable', cause })
      }
    },
  }
}
