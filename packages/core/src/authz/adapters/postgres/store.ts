import { eq } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { RuleStore, RuleStoreFailure } from '../../port.ts'
import { rulesOfText } from '../rules.ts'
import { permissionRules } from './schema.ts'

const unavailable = (cause: unknown) =>
  fail<RuleStoreFailure>({ _tag: 'StorageUnavailable', cause })

export function postgresRuleStore(db: PostgresDatabase): RuleStore {
  return {
    async rules(level) {
      try {
        const [row] = await db
          .select({ rules: permissionRules.rules })
          .from(permissionRules)
          .where(eq(permissionRules.level, level))
        return ok(rulesOfText(row?.rules))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async setRules(level, rules, at) {
      try {
        const text = JSON.stringify(rules)
        await db
          .insert(permissionRules)
          .values({ level, rules: text, updatedAt: at })
          .onConflictDoUpdate({
            target: permissionRules.level,
            set: { rules: text, updatedAt: at },
          })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
