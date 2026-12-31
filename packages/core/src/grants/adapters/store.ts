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
import type { SkillText } from '../../skills/port.ts'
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

type TextRow = { readonly id: string } & SkillText

/** Whether the skill `s` belongs to someone else than the person of the room `r` (ADR 0082). */
const OF_ANOTHER = sql.raw(`s.owner_person_id <> coalesce(r.person_id, '')`)
/** The row of a skill given, `s` and `r` beside it. */
const GIVEN = sql.raw(
  'agent_skills a join skills s on s.id = a.skill_id join rooms r on r.id = a.agent_id',
)

/** Whether nobody shares the skill given with its person, who counts the temporary roles `running`. */
const unshared = (running = sql`1 = 1`) => sql`${OF_ANOTHER} and not exists (
  select 1 from skill_access x where x.skill_id = a.skill_id and (
    x.person_id = r.person_id
    or (x.person_id is null and x.organization_id is null)
    or x.organization_id in (
      select organization_id from memberships where person_id = r.person_id
      union select organization_id from temporary_roles
        where person_id = r.person_id and ${running})))`

/** A column of the skill given, as it is now. */
const now = (column: string) =>
  sql.raw(`(select s.${column} from skills s where s.id = agent_skills.skill_id)`)

/**
 * Accepts the skills of other people that the Wicamarade has without anything accepted of them, as
 * they are now: what a Wica of before gave it. One that nobody shares with its person any more leaves
 * first, since its text may have changed where they could not read it (ADR 0082).
 */
export async function acceptAsNow(
  db: PostgresDatabase | SqliteDatabase,
  agentId: string,
  at: Date,
): Promise<void> {
  const moment = 'run' in db ? sql`${at.getTime()}` : sql`cast(${at.toISOString()} as timestamptz)`
  await rowsFrom(
    db,
    sql`delete from agent_skills where (agent_id, skill_id) in (
      select a.agent_id, a.skill_id from ${GIVEN}
      where a.agent_id = ${agentId} and ${unshared(sql`role <> 'none' and until > ${moment}`)})
      returning agent_id`,
  )
  await rowsFrom(
    db,
    sql`update agent_skills set accepted_name = ${now('name')},
      accepted_description = ${now('description')}, accepted_body = ${now('body')}
      where agent_id = ${agentId} and accepted_body is null and exists (
        select 1 from skills s join rooms r on r.id = agent_skills.agent_id
        where s.id = agent_skills.skill_id and ${OF_ANOTHER})
      returning agent_id`,
  )
}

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
    async accepted(agentId) {
      try {
        const rows = await rowsFrom<TextRow>(
          db,
          sql`select skill_id as id, accepted_name as name, accepted_description as description,
            accepted_body as body from agent_skills
            where agent_id = ${agentId} and accepted_body is not null`,
        )
        return ok(new Map(rows.map(({ id, ...text }) => [id, text])))
      } catch (cause) {
        return fail({ _tag: 'StorageUnavailable', cause })
      }
    },
    async newer(agentIds) {
      try {
        const found = new Map<string, string[]>()
        for (const some of chunks([...new Set(agentIds)])) {
          const rows = await rowsFrom<{ agent: string; skill: string }>(
            db,
            sql`select a.agent_id as agent, a.skill_id as skill from ${GIVEN}
              where a.agent_id in (${listed(some)}) and ${OF_ANOTHER}
                and (a.accepted_body is null or a.accepted_name <> s.name
                  or a.accepted_description <> s.description or a.accepted_body <> s.body)
              order by a.skill_id`,
          )
          for (const { agent, skill } of rows)
            found.set(agent, [...(found.get(agent) ?? []), skill])
        }
        return ok(found)
      } catch (cause) {
        return fail({ _tag: 'StorageUnavailable', cause })
      }
    },
    async dropUnshared(of) {
      try {
        const which =
          'skill' in of ? sql`a.skill_id = ${of.skill}` : sql`r.person_id = ${of.personId}`
        await rowsFrom(
          db,
          sql`delete from agent_skills where (agent_id, skill_id) in (
            select a.agent_id, a.skill_id from ${GIVEN}
            where ${which} and ${unshared()})
            returning agent_id`,
        )
        return ok(undefined)
      } catch (cause) {
        return fail({ _tag: 'StorageUnavailable', cause })
      }
    },
    async set(agentId, grants, accepts = new Map()) {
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
        for (const id of new Set(namedIn(grants, 'skill'))) {
          const text = accepts.get(id)
          if (text === undefined) continue
          await rowsFrom(
            db,
            sql`insert into agent_skills
              (agent_id, skill_id, accepted_name, accepted_description, accepted_body)
              select r.id, s.id, cast(${text.name} as text), cast(${text.description} as text),
                cast(${text.body} as text)
              from skills s join rooms r on r.id = ${agentId} where s.id = ${id} and ${OF_ANOTHER}
              on conflict (agent_id, skill_id) do update set
                accepted_name = excluded.accepted_name,
                accepted_description = excluded.accepted_description,
                accepted_body = excluded.accepted_body
              returning agent_id`,
          )
        }
        for (const { kind, table, thing, of } of LISTS) {
          for (const some of chunks([...new Set(namedIn(grants, kind))]))
            await rowsFrom(
              db,
              sql`insert into ${sql.identifier(table)} (agent_id, ${sql.identifier(thing)})
                select r.id, s.id from ${sql.identifier(of)} s join rooms r on r.id = ${agentId}
                where s.id in (${listed(some)})
                  ${kind === 'skill' ? sql`and (s.owner_person_id is null or not ${OF_ANOTHER})` : sql``}
                on conflict do nothing returning agent_id`,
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
