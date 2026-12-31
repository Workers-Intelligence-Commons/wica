// Who may see, use or manage each thing that can be shared (ADR 0082): one table for each kind of
// thing, whose rows name the thing, who it is shared with, how far, and who gave it. The tables have
// one shape, so what reads and writes them is written once, for the store of each kind and for the
// one that answers the authorization.

import { type SQL, sql } from 'drizzle-orm'
import type { Audience, Visibility } from './orgs/port.ts'
import type { PostgresDatabase, SqliteDatabase } from './storage.ts'
import { chunks, rowsFrom } from './storage.ts'

/** What someone may do with a thing shared with them, each level with what the one before it gives. */
export const ACCESS_LEVELS = ['see', 'use', 'manage'] as const
export type AccessLevel = (typeof ACCESS_LEVELS)[number]

/** The wider of two levels. */
export const wider = (a: AccessLevel | null, b: AccessLevel | null): AccessLevel | null =>
  a === null ? b : b === null || ACCESS_LEVELS.indexOf(a) >= ACCESS_LEVELS.indexOf(b) ? a : b

/** Who a thing is shared with: someone, every member of an organization, or everyone who has an account on this Wica. */
export type AccessTo =
  | { readonly kind: 'person'; readonly personId: string }
  | { readonly kind: 'organization'; readonly organizationId: string }
  | { readonly kind: 'everyone' }

export type Access = {
  readonly to: AccessTo
  readonly level: AccessLevel
  /** Who gave it; `null` once they are gone, or when nothing said so. */
  readonly givenBy: string | null
  readonly givenAt: Date
  /**
   * Whether they gave it from an access of theirs, with which it ends; absent when they gave it for
   * the owner of the thing.
   */
  readonly fromAccess?: true
  /** The link they came by, with which it ends (ADR 0085); absent when it was given to them by name. */
  readonly link?: string
  /** The bank that pays for what they ask there (ADR 0089); absent, whoever it belongs to pays. */
  readonly paidBy?: PaidBy
}

/** A bank that pays, `null` once it is gone: nothing then pays in its place. */
export type PaidBy = { readonly bankId: string | null }

/** What reaches someone, as the one who gave it decided it. */
export type Reaching = {
  readonly id: string
  readonly to: AccessTo
  readonly level: AccessLevel
  readonly givenBy: string | null
  readonly paidBy?: PaidBy
}

/** The rooms of a person, whose folders are in `shelf_folders`. */
const rooms = (owner: string) => sql`select id from rooms where person_id = ${owner}`

/**
 * The table of each kind of thing, with its column that names the thing, and the identifiers of
 * those a person owns.
 */
export const ACCESS_TABLES = {
  agent: { table: 'agent_access', thing: 'agent_id', ownedBy: rooms },
  channel: { table: 'channel_access', thing: 'channel_id', ownedBy: rooms },
  bank: { table: 'bank_access', thing: 'bank_id', ownedBy: rooms },
  machine: {
    table: 'machine_access',
    thing: 'machine_id',
    ownedBy: (owner: string) => sql`select id from machines where owner = ${owner}`,
  },
  connector: {
    table: 'connector_access',
    thing: 'connector_id',
    ownedBy: (owner: string) => sql`select id from connectors where owner_person_id = ${owner}`,
  },
  skill: {
    table: 'skill_access',
    thing: 'skill_id',
    ownedBy: (owner: string) => sql`select id from skills where owner_person_id = ${owner}`,
  },
  model: {
    table: 'model_access',
    thing: 'connection_id',
    ownedBy: (owner: string) =>
      sql`select id from model_connections where owner_person_id = ${owner}`,
  },
  folder: {
    table: 'shelf_folder_access',
    thing: 'folder_id',
    ownedBy: (owner: string) =>
      sql`select id from shelf_folders where room_id in (${rooms(owner)})`,
  },
} as const satisfies Readonly<
  Record<
    string,
    { readonly table: string; readonly thing: string; readonly ownedBy: (owner: string) => SQL }
  >
>
export type SharedKind = keyof typeof ACCESS_TABLES
/** The kinds a link opens, whose accesses name the link they came by. */
export const LINKED_KINDS = ['agent', 'channel', 'bank'] as const satisfies readonly SharedKind[]
/** The kinds whose accesses say what pays for the work asked there (ADR 0089): the rooms. */
export const PAID_KINDS = ['agent', 'channel'] as const satisfies readonly LinkedKind[]
export type PaidKind = (typeof PAID_KINDS)[number]
export const isPaid = (kind: unknown): kind is PaidKind =>
  (PAID_KINDS as readonly unknown[]).includes(kind)
export type LinkedKind = (typeof LINKED_KINDS)[number]
export const isLinked = (kind: unknown): kind is LinkedKind =>
  (LINKED_KINDS as readonly unknown[]).includes(kind)
export const SHARED_KINDS = Object.keys(ACCESS_TABLES) as readonly SharedKind[]

type Row = {
  readonly thing: string
  readonly person_id: string | null
  readonly organization_id: string | null
  readonly level: AccessLevel
  readonly given_by: string | null
  readonly given_at: number | string | Date
  /** A database without booleans says 0 or 1. */
  readonly from_access: boolean | number
  readonly link_id?: string | null
  readonly by_bank?: boolean | number
  readonly paying?: string | null
}

const paidByOf = (row: Pick<Row, 'by_bank' | 'paying'>) =>
  row.by_bank ? { paidBy: { bankId: row.paying ?? null } } : {}

const toOf = (row: Pick<Row, 'person_id' | 'organization_id'>): AccessTo =>
  row.person_id !== null
    ? { kind: 'person', personId: row.person_id }
    : row.organization_id !== null
      ? { kind: 'organization', organizationId: row.organization_id }
      : { kind: 'everyone' }

const columnsOf = (to: AccessTo) => ({
  person: to.kind === 'person' ? to.personId : null,
  organization: to.kind === 'organization' ? to.organizationId : null,
})

const orderOf = ({ to, givenBy, link }: Access) => `${placeOf(to)} ${givenBy ?? ''} ${link ?? ''}`
const placeOf = (to: AccessTo) =>
  to.kind === 'everyone'
    ? '0'
    : to.kind === 'organization'
      ? `1${to.organizationId}`
      : `2${to.personId}`

/**
 * The widest circle whose every member may use the thing, as a placement says it: everyone, an
 * organization, or nobody but its owner. What is shared with one person, or only to be seen, is not
 * said there.
 */
export function visibilityOf(accesses: readonly Access[]): Visibility {
  const used = accesses.filter(({ level }) => level !== 'see').map(({ to }) => to)
  if (used.some(({ kind }) => kind === 'everyone')) return { level: 'instance' }
  const organization = used.find((to) => to.kind === 'organization')
  return organization === undefined
    ? { level: 'private' }
    : { level: 'organization', organizationId: organization.organizationId }
}

/** The rows of a thing that share it with exactly these, one for each person who gave it. */
const same = (to: AccessTo): SQL => {
  const { person, organization } = columnsOf(to)
  return sql`coalesce(person_id, '') = ${person ?? ''} and coalesce(organization_id, '') = ${organization ?? ''}`
}

/** The rows given by exactly this person, or by nobody anyone knows of. */
const givenBy = (personId: string | null): SQL =>
  personId === null ? sql`given_by is null` : sql`given_by = ${personId}`

/** The rows of one kind of thing in `db`, of either dialect. */
export function accessRows(db: PostgresDatabase | SqliteDatabase, kind: SharedKind) {
  const { table: name, thing: column, ownedBy } = ACCESS_TABLES[kind]
  const table = sql.identifier(name)
  const thing = sql.identifier(column)
  const linked = isLinked(kind)
  const paid = isPaid(kind)
  const bank = paid ? sql`, by_bank, bank_id as paying` : sql``
  const lite = 'run' in db
  const read = <R>(query: SQL) => rowsFrom<R>(db, query)
  /**
   * Whether whoever shared the room of a row blocked the person, or whether the person and its owner
   * are apart, whichever of the two blocked the other.
   */
  const keptFrom = (personId: string): SQL => {
    const owner = sql`(select rooms.person_id from rooms where rooms.id = ${table}.${thing})`
    return sql`exists (select 1 from blocks where (blocks.blocked_id = ${personId} and blocks.person_id in (${table}.given_by, ${owner}))
      or (blocks.person_id = ${personId} and blocks.blocked_id = ${owner}))`
  }
  /** The rows that reach the audience: theirs, their organizations' and everyone's. */
  const reaches = ({ personId, organizationIds }: Audience): SQL => {
    const theirs =
      organizationIds.length === 0
        ? sql``
        : sql` or ${table}.organization_id in (${sql.join(
            organizationIds.map((id) => sql`${id}`),
            sql`, `,
          )})`
    // A room opens to nobody apart from its owner, or whom whoever shared it blocked, however it is
    // shared (ADR 0085).
    const apart = linked ? sql` and not ${keptFrom(personId)}` : sql``
    return sql`(${table}.person_id = ${personId}${theirs} or (${table}.person_id is null and ${table}.organization_id is null))${apart}`
  }
  const write = async (id: string, access: Access): Promise<void> => {
    const { person, organization } = columnsOf(access.to)
    const at = lite ? access.givenAt.getTime() : access.givenAt.toISOString()
    const flag = (value: boolean) => (lite ? Number(value) : value)
    const from = flag(access.fromAccess === true)
    // No two rows without a giver are ever the same one to the database.
    if (access.givenBy === null)
      await read(
        sql`delete from ${table} where ${thing} = ${id} and ${same(access.to)} and ${givenBy(null)}${
          linked ? sql` and coalesce(link_id, '') = ${access.link ?? ''}` : sql``
        } returning level`,
      )
    await read(
      sql`insert into ${table} (${thing}, person_id, organization_id, level, given_by, given_at, from_access${linked ? sql`, link_id` : sql``}${paid ? sql`, by_bank, bank_id` : sql``})
        values (${id}, ${person}, ${organization}, ${access.level}, ${access.givenBy}, ${at}, ${from}${linked ? sql`, ${access.link ?? null}` : sql``}${
          paid
            ? sql`, ${flag(access.paidBy !== undefined)}, ${access.paidBy?.bankId ?? null}`
            : sql``
        })
        on conflict (${thing}, coalesce(person_id, ''), coalesce(organization_id, ''), given_by${linked ? sql`, coalesce(link_id, '')` : sql``})
        do update set level = excluded.level, given_at = excluded.given_at, from_access = excluded.from_access${
          paid ? sql`, by_bank = excluded.by_bank, bank_id = excluded.bank_id` : sql``
        }
        returning level`,
    )
  }

  return {
    /** Whether a thing whose identifier is `id` is shared with the audience, as a condition. */
    shared: (id: SQL, audience: Audience): SQL =>
      sql`exists (select 1 from ${table} where ${table}.${thing} = ${id} and ${reaches(audience)})`,

    /** The accesses to each of the things, by its identifier. */
    async of(ids: readonly string[]): Promise<ReadonlyMap<string, readonly Access[]>> {
      const found = new Map<string, Access[]>()
      for (const some of chunks(ids)) {
        const rows = await read<Row>(
          sql`select ${thing} as thing, person_id, organization_id, level, given_by, given_at, from_access${linked ? sql`, link_id` : sql``}${bank} from ${table}
            where ${thing} in (${sql.join(
              some.map((id) => sql`${id}`),
              sql`, `,
            )})`,
        )
        for (const row of rows) {
          const access: Access = {
            to: toOf(row),
            level: row.level,
            givenBy: row.given_by,
            givenAt: new Date(row.given_at),
            ...(row.from_access ? { fromAccess: true as const } : {}),
            ...(row.link_id == null ? {} : { link: row.link_id }),
            ...paidByOf(row),
          }
          found.set(row.thing, [...(found.get(row.thing) ?? []), access])
        }
      }
      for (const [id, all] of found)
        found.set(
          id,
          all.toSorted((a, b) => (orderOf(a) < orderOf(b) ? -1 : 1)),
        )
      return found
    },

    /** Everything of this kind that is shared with the audience, by identifier. */
    async reaching(audience: Audience, id?: string): Promise<readonly Reaching[]> {
      const one = id === undefined ? sql`` : sql` and ${thing} = ${id}`
      const rows = await read<Row>(
        sql`select ${thing} as thing, person_id, organization_id, level, given_by${bank} from ${table}
          where ${reaches(audience)}${one} order by ${thing}`,
      )
      return rows.map((row) => ({
        id: row.thing,
        to: toOf(row),
        level: row.level,
        givenBy: row.given_by,
        ...paidByOf(row),
      }))
    },

    /** The things someone gave from an access of theirs, by identifier. */
    async givenFromAccess(personId: string): Promise<readonly string[]> {
      const yes = lite ? 1 : true
      const rows = await read<{ readonly thing: string }>(
        sql`select distinct ${thing} as thing from ${table}
          where given_by = ${personId} and from_access = ${yes} order by thing`,
      )
      return rows.map((row) => row.thing)
    },

    /** Gives the thing, or changes how far the same person gives it. */
    give: write,

    /** Takes it back, from everyone who gave it or only what `by` gave; whether it was given. */
    async take(id: string, to: AccessTo, by?: string | null): Promise<boolean> {
      const only = by === undefined ? sql`` : sql` and ${givenBy(by)}`
      const taken = await read(
        sql`delete from ${table} where ${thing} = ${id} and ${same(to)}${only} returning level`,
      )
      return taken.length > 0
    },

    /** Those who came by a link, by identifier. */
    async through(link: string): Promise<readonly string[]> {
      if (!linked) return []
      const rows = await read<{ readonly person: string }>(
        sql`select person_id as person from ${table} where link_id = ${link} order by person_id`,
      )
      return rows.map((row) => row.person)
    },

    /**
     * Gives a person what someone else got by links, whom it leaves with none of it. What a link no
     * longer opens for them stays closed, and so do the rooms of whoever they are apart from.
     */
    async handOver(from: string, to: string): Promise<void> {
      if (!linked) return
      await read(
        sql`insert into ${table} (${thing}, person_id, organization_id, level, given_by, given_at, from_access, link_id${paid ? sql`, by_bank, bank_id` : sql``})
          select ${thing}, cast(${to} as text), organization_id, level, given_by, given_at, from_access, link_id${paid ? sql`, by_bank, bank_id` : sql``}
          from ${table} where person_id = ${from} and link_id is not null and not ${keptFrom(to)}
            and not exists (select 1 from link_removals
              where link_removals.link_id = ${table}.link_id and link_removals.person_id = ${to})
          on conflict do nothing returning level`,
      )
      await read(
        sql`delete from ${table} where person_id = ${from} and link_id is not null returning level`,
      )
    },

    /** Takes back everything one gave the other by name; which things those were. */
    async takeAll(giver: string, personId: string): Promise<readonly string[]> {
      const rows = await read<{ readonly thing: string }>(
        sql`delete from ${table} where given_by = ${giver} and person_id = ${personId} returning ${thing} as thing`,
      )
      return rows.map((row) => row.thing)
    },

    /**
     * Takes back what the person has of the things `owner` owns, whoever gave it, and what they gave
     * of them; which things those were, and which are shared with many, so that the person may have
     * reached them too.
     */
    async part(owner: string, personId: string): Promise<readonly string[]> {
      const rows = await read<{ readonly thing: string }>(
        sql`delete from ${table} where ${thing} in (${ownedBy(owner)})
          and (person_id = ${personId} or given_by = ${personId}) returning ${thing} as thing`,
      )
      const many = await read<{ readonly thing: string }>(
        sql`select distinct ${thing} as thing from ${table}
          where ${thing} in (${ownedBy(owner)}) and person_id is null`,
      )
      return [...new Set([...rows, ...many].map((row) => row.thing))]
    },

    /** Shares a thing just made with those it is made for: nobody but its owner when private. */
    async open(id: string, visibility: Visibility, by: string | null, at: Date): Promise<void> {
      if (visibility.level === 'private') return
      const to: AccessTo =
        visibility.level === 'instance'
          ? { kind: 'everyone' }
          : { kind: 'organization', organizationId: visibility.organizationId }
      await write(id, { to, level: 'use', givenBy: by, givenAt: at })
    },
  }
}
