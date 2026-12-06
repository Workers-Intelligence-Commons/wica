import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { DirectoryGroup, OrgFailure, OrgStore, Role } from '../../port.ts'
import {
  directoryGroupMembers,
  directoryGroups,
  instanceAdmins,
  memberships,
  organizations,
} from './schema.ts'

const unavailable = (cause: unknown) => fail<OrgFailure>({ _tag: 'StorageUnavailable', cause })

export function postgresOrgStore(db: PostgresDatabase): OrgStore {
  /** The groups of `ids` with their members, ordered by id. */
  const withMembers = async (
    rows: readonly { id: string; name: string }[],
  ): Promise<DirectoryGroup[]> => {
    if (rows.length === 0) return []
    const members = await db
      .select()
      .from(directoryGroupMembers)
      .where(
        inArray(
          directoryGroupMembers.groupId,
          rows.map((r) => r.id),
        ),
      )
      .orderBy(asc(directoryGroupMembers.personId))
    return rows
      .toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((r) => ({
        id: r.id,
        name: r.name,
        members: members.filter((m) => m.groupId === r.id).map((m) => m.personId),
      }))
  }
  const groupOf = async (id: string): Promise<DirectoryGroup | null> => {
    const rows = await db.select().from(directoryGroups).where(eq(directoryGroups.id, id))
    return (await withMembers(rows))[0] ?? null
  }
  const addMembers = async (groupId: string, people: readonly string[]) => {
    if (people.length === 0) return
    await db
      .insert(directoryGroupMembers)
      .values(people.map((personId) => ({ groupId, personId })))
      .onConflictDoNothing()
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
        // One statement, so the membership cannot outlive an organization removed meanwhile.
        const rows = await db
          .insert(memberships)
          .select(
            db
              .select({
                organizationId: organizations.id,
                personId: sql<string>`${personId}::text`.as('person_id'),
                role: sql<Role>`${role}::text`.as('role'),
              })
              .from(organizations)
              .where(eq(organizations.id, organizationId)),
          )
          .onConflictDoUpdate({
            target: [memberships.organizationId, memberships.personId],
            set: { role },
          })
          .returning({ personId: memberships.personId })
        if (rows.length === 0) return fail({ _tag: 'UnknownOrganization', organizationId })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async removeMember(organizationId, personId) {
      try {
        await db
          .delete(memberships)
          .where(
            and(eq(memberships.organizationId, organizationId), eq(memberships.personId, personId)),
          )
        return ok(undefined)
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
        if (admin) await db.insert(instanceAdmins).values({ personId }).onConflictDoNothing()
        else await db.delete(instanceAdmins).where(eq(instanceAdmins.personId, personId))
        return ok(undefined)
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
        const current = await groupOf(group.id)
        const gone = (current?.members ?? []).filter((m) => !kept.includes(m))
        if (gone.length > 0)
          await db
            .delete(directoryGroupMembers)
            .where(
              and(
                eq(directoryGroupMembers.groupId, group.id),
                inArray(directoryGroupMembers.personId, gone),
              ),
            )
        await addMembers(group.id, kept)
        const stored = await groupOf(group.id)
        return stored ? ok(stored) : unavailable(new Error('the group vanished'))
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
        if (remove.length > 0)
          await db
            .delete(directoryGroupMembers)
            .where(
              and(
                eq(directoryGroupMembers.groupId, id),
                inArray(directoryGroupMembers.personId, [...remove]),
              ),
            )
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
