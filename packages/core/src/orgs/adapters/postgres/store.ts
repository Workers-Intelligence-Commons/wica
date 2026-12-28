import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import { holds, type PostgresDatabase, namesNothing } from '../../../storage.ts'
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

/**
 * The organizations on Postgres; `now` ends the temporary roles, and whoever `lostAccess` names is no
 * owner or administrator that would remain.
 */
export const postgresOrgStore = (
  db: PostgresDatabase,
  now: () => Date = () => new Date(),
  lostAccess?: LostAccess,
): OrgStore => withTemporaryRoles(lastingRoles(db), temporaryRows(db), now, lostAccess)

/** The temporary roles of the organization, or of the instance for `null`. */
const inOrganization = (organizationId: string | null) => holds(temporaryRoles, { organizationId })

const temporaryRows = (db: PostgresDatabase): TemporaryRows => ({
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

function lastingRoles(db: PostgresDatabase): LastingRoles {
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
  /**
   * Gives the person `role`, or removes them for `null`, under a lock on the organization's row, so
   * that two changes at once cannot both take away its last owner.
   */
  const changeMember = async (organizationId: string, personId: string, role: Role | null) => {
    try {
      const outcome = await db.transaction(async (tx) => {
        const found = await tx
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, organizationId))
          .for('update')
        if (found.length === 0) return role === null ? 'done' : 'unknown'
        const members = await tx
          .select({ personId: memberships.personId, role: memberships.role })
          .from(memberships)
          .where(eq(memberships.organizationId, organizationId))
        const current = members.find((m) => m.personId === personId)?.role
        const owners = members.filter((m) => m.role === 'owner').length
        if (current === 'owner' && role !== 'owner' && owners <= 1) return 'last-owner'
        if (role === null) {
          await tx
            .delete(memberships)
            .where(
              and(
                eq(memberships.organizationId, organizationId),
                eq(memberships.personId, personId),
              ),
            )
        } else {
          await tx
            .insert(memberships)
            .values({ organizationId, personId, role })
            .onConflictDoUpdate({
              target: [memberships.organizationId, memberships.personId],
              set: { role },
            })
        }
        return 'done'
      })
      if (outcome === 'unknown')
        return fail<OrgFailure>({ _tag: 'UnknownOrganization', organizationId })
      if (outcome === 'last-owner') return fail<OrgFailure>({ _tag: 'LastOwner', organizationId })
      return ok(undefined)
    } catch (cause) {
      if (namesNothing(cause)) return fail<OrgFailure>({ _tag: 'UnknownPerson', personId })
      return unavailable(cause)
    }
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
      return changeMember(organizationId, personId, role)
    },
    async removeMember(organizationId, personId) {
      return changeMember(organizationId, personId, null)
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
        // Under a lock on every administrator's row, so two removals at once cannot both pass.
        const last = await db.transaction(async (tx) => {
          const admins = await tx
            .select({ personId: instanceAdmins.personId })
            .from(instanceAdmins)
            .for('update')
          if (!admins.some((a) => a.personId === personId)) return false
          if (admins.length <= 1) return true
          await tx.delete(instanceAdmins).where(eq(instanceAdmins.personId, personId))
          return false
        })
        return last ? fail({ _tag: 'LastAdministrator' }) : ok(undefined)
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
        await db.transaction(async (tx) => {
          await tx.delete(setupTokens).where(isNull(setupTokens.usedAt))
          await tx.insert(setupTokens).values({ tokenHash, createdAt: at })
        })
        return ok(true)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async useSetupToken(tokenHash, personId, at) {
      try {
        return ok(
          await db.transaction(async (tx) => {
            // One update takes the token: a second one, even at the same time, finds it used.
            const taken = await tx
              .update(setupTokens)
              .set({ usedAt: at, usedBy: personId })
              .where(and(eq(setupTokens.tokenHash, tokenHash), isNull(setupTokens.usedAt)))
              .returning({ tokenHash: setupTokens.tokenHash })
            if (taken.length === 0) return false
            await tx.insert(instanceAdmins).values({ personId }).onConflictDoNothing()
            return true
          }),
        )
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
