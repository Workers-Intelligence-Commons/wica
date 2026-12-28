import { accessRows } from '../../../access-rows.ts'
import { and, asc, eq, inArray, ne, or, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import { chunks, holds, type SqliteDatabase } from '../../../storage.ts'
import type { OwnerColumns } from '../../../orgs/port.ts'
import type { ConnectorStore, StorageUnavailable } from '../../port.ts'
import {
  type AccountRow,
  accountPatchColumns,
  accountRow,
  connectorRow,
  type ConnectorRow,
  ownerColumns,
  patchColumns,
  toAccount,
  toConnector,
} from '../rows.ts'
import { connectorAccounts, connectorSignIns, connectors } from './schema.ts'

/** The columns of the owner alone. */
const ownerOf = ({ ownerPersonId, ownerOrganizationId }: OwnerColumns): OwnerColumns => ({
  ownerPersonId,
  ownerOrganizationId,
})

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

export function sqliteConnectorStore(db: SqliteDatabase): ConnectorStore {
  /** Whether another Connector than `id` of the owner holds `name`. */
  const nameHeld = async (owner: OwnerColumns, name: string, id: string) =>
    (
      await db
        .select({ id: connectors.id })
        .from(connectors)
        .where(and(holds(connectors, owner), eq(connectors.name, name), ne(connectors.id, id)))
    ).length > 0
  /** Whether another account than `id` of the Connector holds `label`. */
  const labelHeld = async (connectorId: string, label: string, id: string) =>
    (
      await db
        .select({ id: connectorAccounts.id })
        .from(connectorAccounts)
        .where(
          and(
            eq(connectorAccounts.connectorId, connectorId),
            eq(connectorAccounts.label, label),
            ne(connectorAccounts.id, id),
          ),
        )
    ).length > 0
  const rowOf = async (id: string): Promise<ConnectorRow | null> =>
    ((await db.select().from(connectors).where(eq(connectors.id, id)))[0] as
      | ConnectorRow
      | undefined) ?? null
  const accountRowOf = async (id: string): Promise<AccountRow | null> =>
    ((await db.select().from(connectorAccounts).where(eq(connectorAccounts.id, id)))[0] as
      | AccountRow
      | undefined) ?? null
  const accountsOf = async (connectorIds: readonly string[]): Promise<AccountRow[]> => {
    const rows: AccountRow[] = []
    for (const run of chunks(connectorIds))
      rows.push(
        ...((await db
          .select()
          .from(connectorAccounts)
          .where(inArray(connectorAccounts.connectorId, run))) as AccountRow[]),
      )
    return rows
  }
  const accesses = accessRows(db, 'connector')
  const withAccounts = async (row: ConnectorRow) =>
    toConnector(row, await accountsOf([row.id]), (await accesses.of([row.id])).get(row.id))
  /** Removes the Connector's sign-ins, then its accounts, then itself. */
  const removeAll = async (id: string) => {
    await db.delete(connectorSignIns).where(eq(connectorSignIns.connectorId, id))
    await db.delete(connectorAccounts).where(eq(connectorAccounts.connectorId, id))
    return db.delete(connectors).where(eq(connectors.id, id)).returning({ id: connectors.id })
  }

  return {
    async create(connector) {
      const row = connectorRow(connector)
      try {
        const rows = await db
          .insert(connectors)
          .values(row)
          .onConflictDoNothing()
          .returning({ id: connectors.id })
        if (rows.length === 0) {
          if (await nameHeld(ownerColumns(connector.placement.owner), row.name, row.id))
            return fail({ _tag: 'NameTaken', name: row.name })
          return unavailable(new Error(`a Connector already has the id ${row.id}`))
        }
      } catch (cause) {
        return unavailable(cause)
      }
      try {
        const { placement, createdBy, createdAt } = connector
        await accesses.publish(row.id, placement.visibility, createdBy, createdAt)
        for (const account of connector.accounts) {
          const added = await db
            .insert(connectorAccounts)
            .values(accountRow(account))
            .onConflictDoNothing()
            .returning({ id: connectorAccounts.id })
          if (added.length > 0) continue
          const taken = await labelHeld(row.id, account.label, account.id)
          // The Connector goes with the accounts already added, so nothing is left.
          await removeAll(row.id)
          if (taken) return fail({ _tag: 'LabelTaken', label: account.label })
          return unavailable(new Error(`an account already has the id ${account.id}`))
        }
        return ok(connector)
      } catch (cause) {
        await removeAll(row.id).catch(() => undefined)
        return unavailable(cause)
      }
    },
    async get(id) {
      try {
        const row = await rowOf(id)
        return ok(row === null ? null : await withAccounts(row))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async update(id, patch, at) {
      try {
        const row = await rowOf(id)
        if (row === null) return fail({ _tag: 'UnknownConnector', connectorId: id })
        const name = patch.name ?? row.name
        if (await nameHeld(ownerOf(row), name, id)) return fail({ _tag: 'NameTaken', name })
        const [changed] = await db
          .update(connectors)
          .set(patchColumns(patch, at))
          .where(eq(connectors.id, id))
          .returning()
        if (!changed) return fail({ _tag: 'UnknownConnector', connectorId: id })
        if (patch.visibility !== undefined)
          await accesses.publish(id, patch.visibility, patch.by ?? null, at)
        return ok(await withAccounts(changed as ConnectorRow))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async remove(id) {
      try {
        // A failure along the way leaves a Connector with fewer accounts, which removing again ends.
        const rows = await removeAll(id)
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async visibleTo(audience) {
      try {
        const rows = (await db
          .select()
          .from(connectors)
          .where(
            or(
              eq(connectors.ownerPersonId, audience.personId),
              inArray(connectors.ownerOrganizationId, [...audience.organizationIds]),
              accesses.shared(sql`${connectors.id}`, audience),
            ),
          )
          .orderBy(asc(connectors.name), asc(connectors.id))) as ConnectorRow[]
        const ids = rows.map((row) => row.id)
        const [accounts, shared] = [await accountsOf(ids), await accesses.of(ids)]
        return ok(rows.map((row) => toConnector(row, accounts, shared.get(row.id))))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async addAccount(account) {
      try {
        const connector = await rowOf(account.connectorId)
        if (connector === null)
          return fail({ _tag: 'UnknownConnector', connectorId: account.connectorId })
        const added = await db
          .insert(connectorAccounts)
          .values(accountRow(account))
          .onConflictDoNothing()
          .returning({ id: connectorAccounts.id })
        if (added.length > 0) return ok(account)
        if (await labelHeld(connector.id, account.label, account.id))
          return fail({ _tag: 'LabelTaken', label: account.label })
        return unavailable(new Error(`an account already has the id ${account.id}`))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async updateAccount(id, patch, at) {
      try {
        const row = await accountRowOf(id)
        if (row === null) return fail({ _tag: 'UnknownAccount', accountId: id })
        const label = patch.label ?? row.label
        if (await labelHeld(row.connectorId, label, id)) return fail({ _tag: 'LabelTaken', label })
        const [changed] = await db
          .update(connectorAccounts)
          .set(accountPatchColumns(patch, at))
          .where(eq(connectorAccounts.id, id))
          .returning()
        if (!changed) return fail({ _tag: 'UnknownAccount', accountId: id })
        return ok(toAccount(changed as AccountRow))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async removeAccount(id) {
      try {
        const row = await accountRowOf(id)
        if (row === null) return ok(false)
        // One statement removes the account only while its Connector has another.
        const removed = await db
          .delete(connectorAccounts)
          .where(
            and(
              eq(connectorAccounts.id, id),
              sql`(select count(*) from ${connectorAccounts} where ${connectorAccounts.connectorId} = ${row.connectorId}) > 1`,
            ),
          )
          .returning({ id: connectorAccounts.id })
        if (removed.length === 0) return fail({ _tag: 'LastAccount', accountId: id })
        // A sign-in left by a failure here finds no account, and does not finish.
        await db.delete(connectorSignIns).where(eq(connectorSignIns.accountId, id))
        return ok(true)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async putSignIn(signIn) {
      try {
        await db.insert(connectorSignIns).values(signIn)
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takeSignIn(state, now) {
      try {
        // One statement, so two callbacks with the same state finish it once.
        const [row] = await db
          .delete(connectorSignIns)
          .where(eq(connectorSignIns.state, state))
          .returning()
        if (!row) return ok(null)
        return ok(row.expiresAt > now ? row : null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
