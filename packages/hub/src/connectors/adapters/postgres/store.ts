import { and, asc, eq, inArray, ne, or } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { ConnectorStore, StorageUnavailable } from '../../port.ts'
import {
  audienceKeys,
  connectorRow,
  type ConnectorRow,
  ownerKeyAfter,
  patchColumns,
  toConnector,
} from '../rows.ts'
import { connectorSignIns, connectors } from './schema.ts'

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

export function postgresConnectorStore(db: PostgresDatabase): ConnectorStore {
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
  const rowOf = async (id: string): Promise<ConnectorRow | null> =>
    ((await db.select().from(connectors).where(eq(connectors.id, id)))[0] as
      | ConnectorRow
      | undefined) ?? null

  return {
    async create(connector) {
      const row = connectorRow(connector)
      try {
        const rows = await db
          .insert(connectors)
          .values(row)
          .onConflictDoNothing()
          .returning({ id: connectors.id })
        if (rows.length > 0) return ok(connector)
        if (await nameHeld(row.ownerKey, row.name, row.id))
          return fail({ _tag: 'NameTaken', name: row.name })
        return unavailable(new Error(`a Connector already has the id ${row.id}`))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async get(id) {
      try {
        const row = await rowOf(id)
        return ok(row === null ? null : toConnector(row))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async update(id, patch, at) {
      try {
        const row = await rowOf(id)
        if (row === null) return fail({ _tag: 'UnknownConnector', connectorId: id })
        const owner = ownerKeyAfter(row, patch.placement)
        const name = patch.name ?? row.name
        if (await nameHeld(owner, name, id)) return fail({ _tag: 'NameTaken', name })
        const [changed] = await db
          .update(connectors)
          .set(patchColumns(patch, at))
          .where(eq(connectors.id, id))
          .returning()
        if (!changed) return fail({ _tag: 'UnknownConnector', connectorId: id })
        return ok(toConnector(changed as ConnectorRow))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async remove(id) {
      try {
        // The sign-ins go first: a failure between the two leaves a Connector to sign in again.
        await db.delete(connectorSignIns).where(eq(connectorSignIns.connectorId, id))
        const rows = await db
          .delete(connectors)
          .where(eq(connectors.id, id))
          .returning({ id: connectors.id })
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async visibleTo(audience) {
      const { owners, visibilities } = audienceKeys(audience)
      try {
        const rows = await db
          .select()
          .from(connectors)
          .where(
            or(
              inArray(connectors.ownerKey, owners),
              inArray(connectors.visibilityKey, visibilities),
            ),
          )
          .orderBy(asc(connectors.name), asc(connectors.id))
        return ok(rows.map((row) => toConnector(row as ConnectorRow)))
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
