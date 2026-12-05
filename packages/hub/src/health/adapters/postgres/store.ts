import { eq, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { HealthStore } from '../../port.ts'
import { healthProbes } from './schema.ts'

// The hub keeps a single probe row.
const id = 'hub'

export function postgresHealthStore(db: PostgresDatabase): HealthStore {
  return {
    async probe(at) {
      try {
        const [row] = await db
          .insert(healthProbes)
          .values({ id, checkedAt: at, count: 1 })
          .onConflictDoUpdate({
            target: healthProbes.id,
            set: { checkedAt: at, count: sql`${healthProbes.count} + 1` },
          })
          .returning({ checkedAt: healthProbes.checkedAt, count: healthProbes.count })
        if (row === undefined) throw new Error('the upsert returned no row')
        return ok(row)
      } catch (cause) {
        return fail({ _tag: 'StorageUnavailable', cause })
      }
    },
    async last() {
      try {
        const [row] = await db
          .select({ checkedAt: healthProbes.checkedAt, count: healthProbes.count })
          .from(healthProbes)
          .where(eq(healthProbes.id, id))
        return ok(row ?? null)
      } catch (cause) {
        return fail({ _tag: 'StorageUnavailable', cause })
      }
    },
  }
}
