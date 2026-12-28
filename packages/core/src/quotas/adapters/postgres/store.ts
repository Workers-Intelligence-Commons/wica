import { and, type Column, eq, lt, or, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import { chunks, holds, type PostgresDatabase } from '../../../storage.ts'
import type { Cap, QuotaPath, QuotaStore } from '../../port.ts'
import { type NodeColumns, nodeColumns, nodeKey, NODES_AT_ONCE, pathOf } from '../rows.ts'
import { quotaCaps, quotaUsage, quotaWakeLimits, quotaWakes } from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable', cause } as const)

/** The rows of a table of the nodes at `paths`. */
const among = (table: Readonly<Record<keyof NodeColumns, Column>>, paths: readonly QuotaPath[]) =>
  or(...paths.map((path) => holds(table, nodeColumns(path))))

export function postgresQuotaStore(db: PostgresDatabase): QuotaStore {
  return {
    async setCap(path, cap) {
      const node = nodeColumns(path)
      try {
        if (cap === null) await db.delete(quotaCaps).where(holds(quotaCaps, node))
        else {
          const row = { kind: cap.kind, value: cap.kind === 'amount' ? cap.amount : cap.share }
          const added = await db
            .insert(quotaCaps)
            .values({ ...node, ...row })
            .onConflictDoNothing()
            .returning({ kind: quotaCaps.kind })
          if (added.length === 0) await db.update(quotaCaps).set(row).where(holds(quotaCaps, node))
        }
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async caps(nodes) {
      try {
        const byNode = new Map<string, Cap>()
        for (const some of chunks(nodes, NODES_AT_ONCE))
          for (const row of await db.select().from(quotaCaps).where(among(quotaCaps, some)))
            byNode.set(nodeKey(pathOf(row)), toCap(row))
        return ok(nodes.map((node) => byNode.get(nodeKey(node)) ?? null))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async record(nodes, period, amount) {
      try {
        if (nodes.length === 0) return ok(undefined)
        // A node that spent nothing yet starts at nothing, so the one statement that adds is what
        // counts, for all of them at once.
        await db
          .insert(quotaUsage)
          .values(nodes.map((node) => ({ ...nodeColumns(node), periodStart: period, amount: 0 })))
          .onConflictDoNothing()
        await db
          .update(quotaUsage)
          .set({ amount: sql`${quotaUsage.amount} + ${amount}` })
          .where(and(among(quotaUsage, nodes), eq(quotaUsage.periodStart, period)))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async usage(nodes, period) {
      try {
        const byNode = new Map<string, number>()
        for (const some of chunks(nodes, NODES_AT_ONCE))
          for (const row of await db
            .select()
            .from(quotaUsage)
            .where(and(among(quotaUsage, some), eq(quotaUsage.periodStart, period))))
            byNode.set(nodeKey(pathOf(row)), row.amount)
        return ok(nodes.map((node) => byNode.get(nodeKey(node)) ?? 0))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setWakeLimit(path, daily) {
      const node = nodeColumns(path)
      try {
        if (daily === null) {
          await db.delete(quotaWakeLimits).where(holds(quotaWakeLimits, node))
          return ok(undefined)
        }
        const added = await db
          .insert(quotaWakeLimits)
          .values({ ...node, daily })
          .onConflictDoNothing()
          .returning({ daily: quotaWakeLimits.daily })
        if (added.length === 0)
          await db.update(quotaWakeLimits).set({ daily }).where(holds(quotaWakeLimits, node))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async wakeLimit(path) {
      try {
        const [row] = await db
          .select({ daily: quotaWakeLimits.daily })
          .from(quotaWakeLimits)
          .where(holds(quotaWakeLimits, nodeColumns(path)))
        return ok(row?.daily ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takeWake(path, day, limit) {
      const node = nodeColumns(path)
      if (limit <= 0) return fail({ _tag: 'WakeLimitReached' })
      try {
        await db
          .insert(quotaWakes)
          .values({ ...node, day, count: 0 })
          .onConflictDoNothing()
        const [row] = await db
          .update(quotaWakes)
          .set({ count: sql`${quotaWakes.count} + 1` })
          .where(and(holds(quotaWakes, node), eq(quotaWakes.day, day), lt(quotaWakes.count, limit)))
          .returning({ count: quotaWakes.count })
        return row === undefined ? fail({ _tag: 'WakeLimitReached' }) : ok(row.count)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async forgetNodesWith(segment) {
      try {
        const [named] = Object.entries(nodeColumns([segment])).filter(([, id]) => id !== null)
        if (named === undefined) return ok(undefined)
        const [column, id] = named as [keyof NodeColumns, string]
        for (const table of [quotaCaps, quotaUsage, quotaWakeLimits, quotaWakes])
          await db.delete(table).where(eq(table[column], id))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}

const toCap = (row: { kind: 'amount' | 'share'; value: number }): Cap =>
  row.kind === 'amount'
    ? { kind: 'amount', amount: row.value }
    : { kind: 'share', share: row.value }
