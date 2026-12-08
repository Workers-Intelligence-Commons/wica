import { and, eq, gt, isNotNull } from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { ModelAccessStore, PendingModelSignIn, StorageUnavailable } from '../../port.ts'
import { modelInstallation, modelSignIns, modelWarnings } from './schema.ts'

async function attempt<A>(run: () => Promise<A>): Promise<Result<A, StorageUnavailable>> {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}

const pending = (row: typeof modelSignIns.$inferSelect): PendingModelSignIn => ({
  id: row.id,
  ownerKey: row.ownerKey,
  provider: row.provider,
  personId: row.personId,
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
})

/** The key of the one row that holds the installation's identifier. */
const INSTALLATION = 'installation'

export function postgresModelAccessStore(db: PostgresDatabase): ModelAccessStore {
  return {
    openSignIn: (signIn) =>
      attempt(async () => {
        await db.insert(modelSignIns).values({ ...signIn, waiting: false, answer: null })
      }),
    signIn: (id, now) =>
      attempt(async () => {
        const [row] = await db.select().from(modelSignIns).where(eq(modelSignIns.id, id))
        return row !== undefined && row.expiresAt > now ? pending(row) : null
      }),
    ask: (id) =>
      attempt(async () => {
        await db
          .update(modelSignIns)
          .set({ waiting: true, answer: null })
          .where(eq(modelSignIns.id, id))
      }),
    reply: (id, personId, answer, now) =>
      attempt(async () => {
        const rows = await db
          .update(modelSignIns)
          .set({ waiting: false, answer })
          .where(
            and(
              eq(modelSignIns.id, id),
              eq(modelSignIns.personId, personId),
              eq(modelSignIns.waiting, true),
              gt(modelSignIns.expiresAt, now),
            ),
          )
          .returning({ id: modelSignIns.id })
        return rows.length > 0
      }),
    takeAnswer: (id) =>
      attempt(async () => {
        const [row] = await db
          .select({ answer: modelSignIns.answer })
          .from(modelSignIns)
          .where(and(eq(modelSignIns.id, id), isNotNull(modelSignIns.answer)))
        if (row?.answer == null) return null
        // Taken only if it is still the answer, so two readers never both take it.
        const taken = await db
          .update(modelSignIns)
          .set({ answer: null })
          .where(and(eq(modelSignIns.id, id), eq(modelSignIns.answer, row.answer)))
          .returning({ id: modelSignIns.id })
        return taken.length > 0 ? row.answer : null
      }),
    forget: (personId, ownerKey) =>
      attempt(async () => {
        await db.delete(modelSignIns).where(eq(modelSignIns.personId, personId))
        await db.delete(modelWarnings).where(eq(modelWarnings.ownerKey, ownerKey))
      }),
    closeSignIn: (id) =>
      attempt(async () => {
        await db.delete(modelSignIns).where(eq(modelSignIns.id, id))
      }),
    markWarned: (ownerKey, provider, at) =>
      attempt(async () => {
        const rows = await db
          .insert(modelWarnings)
          .values({ ownerKey, provider, warnedAt: at })
          .onConflictDoNothing()
          .returning({ provider: modelWarnings.provider })
        return rows.length > 0
      }),
    installationId: (candidate) =>
      attempt(async () => {
        await db
          .insert(modelInstallation)
          .values({ key: INSTALLATION, id: candidate })
          .onConflictDoNothing()
        const [row] = await db
          .select({ id: modelInstallation.id })
          .from(modelInstallation)
          .where(eq(modelInstallation.key, INSTALLATION))
        if (row === undefined) throw new Error('the installation identifier was not kept')
        return row.id
      }),
  }
}
