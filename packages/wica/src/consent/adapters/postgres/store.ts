import { asc, eq } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import { acceptancesAfter } from '../../acceptances.ts'
import type { ConsentStore } from '../../port.ts'
import { consentEvents } from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable', cause } as const)

export function postgresConsentStore(db: PostgresDatabase): ConsentStore {
  return {
    async accept(personId, consentId, version, at) {
      try {
        await db.insert(consentEvents).values({ personId, consentId, version, at })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async acceptances(personId) {
      try {
        const events = await db
          .select({
            consentId: consentEvents.consentId,
            version: consentEvents.version,
            at: consentEvents.at,
          })
          .from(consentEvents)
          .where(eq(consentEvents.personId, personId))
          .orderBy(asc(consentEvents.id))
        return ok(acceptancesAfter(events))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async forget(personId) {
      try {
        await db.delete(consentEvents).where(eq(consentEvents.personId, personId))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
