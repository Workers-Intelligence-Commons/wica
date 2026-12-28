import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import { holds, chunks, SQLITE_BATCH, type SqliteDatabase, namesNothing } from '../../../storage.ts'
import type { DirectoryGroup, OrgFailure, OrgStore, Role } from '../../port.ts'
import {
  directoryGroupMembers,
  directoryGroups,
  instanceAdmins,
  memberships,
  organizations,
  setupTokens,
  temporaryRoles,
} from './schema.ts'
import {
  type LastingRoles,
  type LostAccess,
  type TemporaryRows,
  withTemporaryRoles,
} from '../../temporary.ts'

const unavailable = (cause: unknown) => fail<OrgFailure>({ _tag: 'StorageUnavailable', cause })

const theMember = (organizationId: string, personId: string) =>
  and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId))
/** The member is not an owner, or another owner of the organization remains. */
const notLastOwner = (organizationId: string) =>
  sql`(${memberships.role} <> 'owner' or (select count(*) from memberships as others where others.organization_id = ${organizationId} and others.role = 'owner') > 1)`

/**
 * The organizations on SQLite; `now` ends the temporary roles, and whoever `lostAccess` names is no
 * owner or administrator that would remain.
 */
export const sqliteOrgStore = (
  db: SqliteDatabase,
  now: () => Date = () => new Date(),
  lostAccess?: LostAccess,
): OrgStore => withTemporaryRoles(lastingRoles(db), temporaryRows(db), now, lostAccess)

/** The temporary roles of the organization, or of the instance for `null`. */
const inOrganization = (organizationId: string | null) => holds(temporaryRoles, { organizationId })

const temporaryRows = (db: SqliteDatabase): TemporaryRows => ({
  async put(row) {
    const added = await db
      .insert(temporaryRoles)
      .values(row)
      .onConflictDoNothing()
      .returning({ role: temporaryRoles.role })
    if (added.length === 0)
      await db
        .update(temporaryRoles)
        .set({ role: row.role, setAt: row.setAt })
        .where(
          and(
            inOrganization(row.organizationId),
            eq(temporaryRoles.personId, row.personId),
            eq(temporaryRoles.until, row.until),
          ),
        )
  },
  of: async (personId) =>
    db.select().from(temporaryRoles).where(eq(temporaryRoles.personId, personId)),
  within: async (organizationId) =>
    db.select().from(temporaryRoles).where(inOrganization(organizationId)),
  async end(personId, organizationId) {
    await db
      .delete(temporaryRoles)
      .where(
        organizationId === undefined
          ? eq(temporaryRoles.personId, personId)
          : and(eq(temporaryRoles.personId, personId), inOrganization(organizationId)),
      )
  },
})

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

function lastingRoles(db: SqliteDatabase): LastingRoles {
  /** The groups of `ids` with their members, ordered by id. */
  const withMembers = async (
    rows: readonly { id: string; name: string }[],
  ): Promise<DirectoryGroup[]> => {
    if (rows.length === 0) return []
    const members: (typeof directoryGroupMembers.$inferSelect)[] = []
    for (const run of chunks(rows.map((r) => r.id)))
      members.push(
        ...(await db
          .select()
          .from(directoryGroupMembers)
          .where(inArray(directoryGroupMembers.groupId, run))
          .orderBy(asc(directoryGroupMembers.personId))),
      )
    members.sort((a, b) => byText(a.personId, b.personId))
    return rows
      .toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((r) => ({
        id: r.id,
        name: r.name,
        members: members.filter((m) => m.groupId === r.id).map((m) => m.personId),
      }))
  }
  const roleOf = async (organizationId: string, personId: string) => {
    const rows = await db
      .select({ role: memberships.role })
      .from(memberships)
      .where(theMember(organizationId, personId))
    return rows[0]?.role ?? null
  }
  const groupOf = async (id: string): Promise<DirectoryGroup | null> => {
    const rows = await db.select().from(directoryGroups).where(eq(directoryGroups.id, id))
    return (await withMembers(rows))[0] ?? null
  }
  const addMembers = async (groupId: string, people: readonly string[]) => {
    // Two parameters a row.
    for (const run of chunks(people, SQLITE_BATCH / 2))
      await db
        .insert(directoryGroupMembers)
        .values(run.map((personId) => ({ groupId, personId })))
        .onConflictDoNothing()
  }
  const removeMembers = async (groupId: string, people: readonly string[]) => {
    for (const run of chunks(people))
      await db
        .delete(directoryGroupMembers)
        .where(
          and(
            eq(directoryGroupMembers.groupId, groupId),
            inArray(directoryGroupMembers.personId, run),
          ),
        )
  }

  const exists = async (id: string) =>
    (await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, id)))
      .length > 0

  return {
    async createOrganization(organization) {
      try {
        const rows = await db
          .insert(organizations)
          .values(organization)
          .onConflictDoNothing()
          .returning({ id: organizations.id })
        if (rows.length === 0)
          return fail({ _tag: 'OrganizationExists', organizationId: organization.id })
        return ok(organization)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async organization(id) {
      try {
        const [row] = await db.select().from(organizations).where(eq(organizations.id, id))
        return ok(row ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setMember(organizationId, { personId, role }) {
      try {
        if (role !== 'owner') {
          // A role below owner changes an existing member only while another owner remains: one
          // statement, which SQLite runs alone, so two such changes cannot both pass.
          const changed = await db
            .update(memberships)
            .set({ role })
            .where(and(theMember(organizationId, personId), notLastOwner(organizationId)))
            .returning({ personId: memberships.personId })
          if (changed.length > 0) return ok(undefined)
          if ((await roleOf(organizationId, personId)) === 'owner')
            return fail({ _tag: 'LastOwner', organizationId })
        }
        // One statement, so the membership cannot outlive an organization removed meanwhile. A
        // member that appeared meanwhile keeps their role unless it is raised to owner.
        const rows = await db
          .insert(memberships)
          .select(
            db
              .select({
                organizationId: organizations.id,
                personId: sql<string>`${personId}`.as('person_id'),
                role: sql<Role>`${role}`.as('role'),
              })
              .from(organizations)
              .where(eq(organizations.id, organizationId)),
          )
          .onConflictDoUpdate({
            target: [memberships.organizationId, memberships.personId],
            set: { role },
            setWhere: sql`${role} = 'owner'`,
          })
          .returning({ personId: memberships.personId })
        if (rows.length > 0) return ok(undefined)
        if (!(await exists(organizationId)))
          return fail({ _tag: 'UnknownOrganization', organizationId })
        // The member appeared meanwhile: their role changes as any member's.
        const again = await db
          .update(memberships)
          .set({ role })
          .where(and(theMember(organizationId, personId), notLastOwner(organizationId)))
          .returning({ personId: memberships.personId })
        return again.length > 0 ? ok(undefined) : fail({ _tag: 'LastOwner', organizationId })
      } catch (cause) {
        if (namesNothing(cause)) return fail<OrgFailure>({ _tag: 'UnknownPerson', personId })
        return unavailable(cause)
      }
    },
    async removeMember(organizationId, personId) {
      try {
        await db
          .delete(memberships)
          .where(and(theMember(organizationId, personId), notLastOwner(organizationId)))
        return (await roleOf(organizationId, personId)) === 'owner'
          ? fail({ _tag: 'LastOwner', organizationId })
          : ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async members(organizationId) {
      try {
        if (!(await exists(organizationId)))
          return fail({ _tag: 'UnknownOrganization', organizationId })
        const rows = await db
          .select({ personId: memberships.personId, role: memberships.role })
          .from(memberships)
          .where(eq(memberships.organizationId, organizationId))
          .orderBy(asc(memberships.personId))
        return ok(rows)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setInstanceAdmin(personId, admin) {
      try {
        if (admin) {
          await db.insert(instanceAdmins).values({ personId }).onConflictDoNothing()
          return ok(undefined)
        }
        // One statement, which SQLite runs alone, so two such changes cannot both pass.
        await db
          .delete(instanceAdmins)
          .where(
            and(
              eq(instanceAdmins.personId, personId),
              sql`(select count(*) from instance_admins) > 1`,
            ),
          )
        const left = await db
          .select({ personId: instanceAdmins.personId })
          .from(instanceAdmins)
          .where(eq(instanceAdmins.personId, personId))
        return left.length > 0 ? fail({ _tag: 'LastAdministrator' }) : ok(undefined)
      } catch (cause) {
        if (namesNothing(cause)) return fail<OrgFailure>({ _tag: 'UnknownPerson', personId })
        return unavailable(cause)
      }
    },
    async forgetInstanceAdmin(personId) {
      try {
        await db.delete(instanceAdmins).where(eq(instanceAdmins.personId, personId))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async issueSetupToken(tokenHash, at) {
      try {
        if ((await db.select().from(instanceAdmins).limit(1)).length > 0) return ok(false)
        await db.delete(setupTokens).where(isNull(setupTokens.usedAt))
        await db.insert(setupTokens).values({ tokenHash, createdAt: at })
        return ok(true)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async useSetupToken(tokenHash, personId, at) {
      try {
        // Taking the token is one statement, which SQLite runs alone: one call alone finds it
        // unused.
        const taken = await db
          .update(setupTokens)
          .set({ usedAt: at, usedBy: personId })
          .where(and(eq(setupTokens.tokenHash, tokenHash), isNull(setupTokens.usedAt)))
          .returning({ tokenHash: setupTokens.tokenHash })
        if (taken.length === 0) return ok(false)
        await db.insert(instanceAdmins).values({ personId }).onConflictDoNothing()
        return ok(true)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async viewer(personId) {
      try {
        const roles = await db
          .select({ organizationId: memberships.organizationId, role: memberships.role })
          .from(memberships)
          .where(eq(memberships.personId, personId))
        const admin = await db
          .select({ personId: instanceAdmins.personId })
          .from(instanceAdmins)
          .where(eq(instanceAdmins.personId, personId))
        return ok({
          personId,
          instanceAdmin: admin.length > 0,
          organizations: new Map(roles.map((r) => [r.organizationId, r.role])),
        })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async instanceAdmins() {
      try {
        const rows = await db
          .select({ personId: instanceAdmins.personId })
          .from(instanceAdmins)
          .orderBy(asc(instanceAdmins.personId))
        return ok(rows.map((r) => r.personId))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async organizations() {
      try {
        return ok(await db.select().from(organizations).orderBy(asc(organizations.id)))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async putGroup(group) {
      try {
        await db
          .insert(directoryGroups)
          .values({ id: group.id, name: group.name })
          .onConflictDoUpdate({ target: directoryGroups.id, set: { name: group.name } })
        const kept = [...new Set(group.members)]
        const had = (
          await db
            .select({ personId: directoryGroupMembers.personId })
            .from(directoryGroupMembers)
            .where(eq(directoryGroupMembers.groupId, group.id))
        ).map((row) => row.personId)
        await removeMembers(
          group.id,
          had.filter((m) => !kept.includes(m)),
        )
        await addMembers(
          group.id,
          kept.filter((m) => !had.includes(m)),
        )
        // The group as `group` reads it back, without one more trip to the database, which costs
        // a round trip each on D1.
        return ok({ id: group.id, name: group.name, members: kept.toSorted(byText) })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async group(id) {
      try {
        return ok(await groupOf(id))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async groups() {
      try {
        return ok(await withMembers(await db.select().from(directoryGroups)))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async changeGroupMembers(id, add, remove) {
      try {
        if ((await groupOf(id)) === null) return ok(null)
        await removeMembers(id, remove)
        await addMembers(id, add)
        return ok(await groupOf(id))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async removeGroup(id) {
      try {
        // Members first: a SQLite connection may not enforce the foreign key's cascade.
        await db.delete(directoryGroupMembers).where(eq(directoryGroupMembers.groupId, id))
        await db.delete(directoryGroups).where(eq(directoryGroups.id, id))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async groupsOf(personId) {
      try {
        const rows = await db
          .select({ id: directoryGroups.id, name: directoryGroups.name })
          .from(directoryGroups)
          .innerJoin(directoryGroupMembers, eq(directoryGroupMembers.groupId, directoryGroups.id))
          .where(eq(directoryGroupMembers.personId, personId))
        return ok(await withMembers(rows))
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
