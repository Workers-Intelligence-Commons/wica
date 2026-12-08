import { and, asc, eq, inArray, ne, or, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import { chunks, type SqliteDatabase } from '../../../storage.ts'
import type { ConnectorStore, StorageUnavailable } from '../../port.ts'
import {
  type AccountRow,
  accountPatchColumns,
  accountRow,
  audienceKeys,
  connectorRow,
  type ConnectorRow,
  patchColumns,
  toAccount,
  toConnector,
} from '../rows.ts'
import { connectorAccounts, connectorSignIns, connectors } from './schema.ts'

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

export function sqliteConnectorStore(db: SqliteDatabase): ConnectorStore {
  /** Whether another Connector than `id` of the owner holds `name`. */
  const nameHeld = async (owner: string, name: string, id: string) =>
    (
      await db
        .select({ id: connectors.id })
        .from(connectors)
        .where(
          and(eq(connectors.ownerKey, owner), eq(connectors.name, name), ne(connectors.id, id)),
        )
    ).length > 0
  /** Whether another account than `id` of the owner holds `label`. */
  const labelHeld = async (owner: string, label: string, id: string) =>
    (
      await db
        .select({ id: connectorAccounts.id })
        .from(connectorAccounts)
        .where(
          and(
            eq(connectorAccounts.ownerKey, owner),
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
  const withAccounts = async (row: ConnectorRow) => toConnector(row, await accountsOf([row.id]))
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
          if (await nameHeld(row.ownerKey, row.name, row.id))
            return fail({ _tag: 'NameTaken', name: row.name })
          return unavailable(new Error(`a Connector already has the id ${row.id}`))
        }
      } catch (cause) {
        return unavailable(cause)
      }
      try {
        for (const account of connector.accounts) {
          const added = await db
            .insert(connectorAccounts)
            .values(accountRow(account, row.ownerKey))
            .onConflictDoNothing()
            .returning({ id: connectorAccounts.id })
          if (added.length > 0) continue
          // The Connector goes with the accounts already added, so nothing is left.
          await removeAll(row.id)
          if (await labelHeld(row.ownerKey, account.label, account.id))
            return fail({ _tag: 'LabelTaken', label: account.label })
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
        if (await nameHeld(row.ownerKey, name, id)) return fail({ _tag: 'NameTaken', name })
        const [changed] = await db
          .update(connectors)
          .set(patchColumns(patch, at))
          .where(eq(connectors.id, id))
          .returning()
        if (!changed) return fail({ _tag: 'UnknownConnector', connectorId: id })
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
      const { owners, visibilities } = audienceKeys(audience)
      try {
        const rows = (await db
          .select()
          .from(connectors)
          .where(
            or(
              inArray(connectors.ownerKey, owners),
              inArray(connectors.visibilityKey, visibilities),
            ),
          )
          .orderBy(asc(connectors.name), asc(connectors.id))) as ConnectorRow[]
        const accounts = await accountsOf(rows.map((row) => row.id))
        return ok(rows.map((row) => toConnector(row, accounts)))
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
          .values(accountRow(account, connector.ownerKey))
          .onConflictDoNothing()
          .returning({ id: connectorAccounts.id })
        if (added.length > 0) return ok(account)
        if (await labelHeld(connector.ownerKey, account.label, account.id))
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
        if (await labelHeld(row.ownerKey, label, id)) return fail({ _tag: 'LabelTaken', label })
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
