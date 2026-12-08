import { asc, eq } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import { acceptancesAfter } from '../../acceptances.ts'
import type { ConsentStore } from '../../port.ts'
import { consentEvents, contributions } from './schema.ts'

const unavailable = (cause: unknown) => fail({ _tag: 'StorageUnavailable', cause } as const)

export function postgresConsentStore(db: PostgresDatabase): ConsentStore {
  const contributionOf = async (conversationId: string) => {
    const [row] = await db
      .select()
      .from(contributions)
      .where(eq(contributions.conversationId, conversationId))
    return row ?? null
  }

  return {
    async accept(personId, consentId, version, at) {
      try {
        await db.insert(consentEvents).values({ personId, consentId, kind: 'accept', version, at })
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async withdraw(personId, consentId, at) {
      try {
        await db
          .insert(consentEvents)
          .values({ personId, consentId, kind: 'withdraw', version: null, at })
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
            kind: consentEvents.kind,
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
    async contribute(contribution) {
      try {
        await db.insert(contributions).values(contribution).onConflictDoNothing()
        const kept = await contributionOf(contribution.conversationId)
        if (kept === null) throw new Error('the contribution was not kept')
        return ok(kept)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async contribution(conversationId) {
      try {
        return ok(await contributionOf(conversationId))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async contributionsOf(personId) {
      try {
        return ok(
          await db
            .select()
            .from(contributions)
            .where(eq(contributions.personId, personId))
            .orderBy(asc(contributions.contributedAt), asc(contributions.conversationId)),
        )
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async forget(personId) {
      try {
        // The marks go first: answers left by a failure half way are forgotten when it runs again.
        await db.delete(contributions).where(eq(contributions.personId, personId))
        await db.delete(consentEvents).where(eq(consentEvents.personId, personId))
        return ok(undefined)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
