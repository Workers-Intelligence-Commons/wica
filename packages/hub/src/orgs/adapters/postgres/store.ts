import { and, asc, eq, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { OrgFailure, OrgStore } from '../../port.ts'
import { instanceAdmins, memberships, organizations } from './schema.ts'

const unavailable = (cause: unknown) => fail<OrgFailure>({ _tag: 'StorageUnavailable', cause })

export function postgresOrgStore(db: PostgresDatabase): OrgStore {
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
                role: sql<'admin' | 'member'>`${role}::text`.as('role'),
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
  }
}
