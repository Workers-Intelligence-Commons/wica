import { and, type Column, eq, inArray, or, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { Cap, QuotaStore } from '../../port.ts'
import { quotaCaps, quotaUsage, quotaWakeLimits, quotaWakes } from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable', cause } as const)

export function postgresQuotaStore(db: PostgresDatabase): QuotaStore {
  return {
    async setCap(node, cap) {
      try {
        if (cap === null) await db.delete(quotaCaps).where(eq(quotaCaps.node, node))
        else {
          const row = { kind: cap.kind, value: cap.kind === 'amount' ? cap.amount : cap.share }
          await db
            .insert(quotaCaps)
            .values({ node, ...row })
            .onConflictDoUpdate({ target: quotaCaps.node, set: row })
        }
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async caps(nodes) {
      try {
        const rows =
          nodes.length === 0
            ? []
            : await db
                .select()
                .from(quotaCaps)
                .where(inArray(quotaCaps.node, [...nodes]))
        const byNode = new Map(rows.map((r): [string, Cap] => [r.node, toCap(r)]))
        return ok(nodes.map((node) => byNode.get(node) ?? null))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async record(nodes, period, amount) {
      try {
        if (nodes.length === 0) return ok(undefined)
        await db
          .insert(quotaUsage)
          .values(nodes.map((node) => ({ node, periodStart: period, amount })))
          .onConflictDoUpdate({
            target: [quotaUsage.node, quotaUsage.periodStart],
            set: { amount: sql`${quotaUsage.amount} + excluded.amount` },
          })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async usage(nodes, period) {
      try {
        const rows =
          nodes.length === 0
            ? []
            : await db
                .select({ node: quotaUsage.node, amount: quotaUsage.amount })
                .from(quotaUsage)
                .where(
                  and(inArray(quotaUsage.node, [...nodes]), eq(quotaUsage.periodStart, period)),
                )
        const byNode = new Map(rows.map((r) => [r.node, r.amount]))
        return ok(nodes.map((node) => byNode.get(node) ?? 0))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setWakeLimit(node, daily) {
      try {
        if (daily === null) await db.delete(quotaWakeLimits).where(eq(quotaWakeLimits.node, node))
        else
          await db
            .insert(quotaWakeLimits)
            .values({ node, daily })
            .onConflictDoUpdate({ target: quotaWakeLimits.node, set: { daily } })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async wakeLimit(node) {
      try {
        const [row] = await db
          .select({ daily: quotaWakeLimits.daily })
          .from(quotaWakeLimits)
          .where(eq(quotaWakeLimits.node, node))
        return ok(row?.daily ?? null)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async takeWake(node, day, limit) {
      if (limit <= 0) return fail({ _tag: 'WakeLimitReached' })
      try {
        const [row] = await db
          .insert(quotaWakes)
          .values({ node, day, count: 1 })
          .onConflictDoUpdate({
            target: [quotaWakes.node, quotaWakes.day],
            set: { count: sql`${quotaWakes.count} + 1` },
            setWhere: sql`${quotaWakes.count} < ${limit}`,
          })
          .returning({ count: quotaWakes.count })
        return row === undefined ? fail({ _tag: 'WakeLimitReached' }) : ok(row.count)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async forgetNodesWith(part) {
      try {
        const escaped = part.replace(/[\\%_]/gu, '\\$&')
        const holds = (column: Column) =>
          or(
            sql`${column} like ${`%${escaped}`} escape '\\'`,
            sql`${column} like ${`%${escaped}/%`} escape '\\'`,
          )
        await db.delete(quotaCaps).where(holds(quotaCaps.node))
        await db.delete(quotaUsage).where(holds(quotaUsage.node))
        await db.delete(quotaWakeLimits).where(holds(quotaWakeLimits.node))
        await db.delete(quotaWakes).where(holds(quotaWakes.node))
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
