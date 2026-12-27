import { and, asc, eq, gt, isNotNull, lte } from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type {
  ModelAccessStore,
  ModelChoice,
  ModelServer,
  PendingModelSignIn,
  StorageUnavailable,
} from '../../port.ts'
import {
  modelDefaults,
  modelInstallation,
  modelServers,
  modelSignIns,
  modelWarnings,
} from './schema.ts'
import { reasoningOf } from '../../choice.ts'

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

const server = (row: typeof modelServers.$inferSelect): ModelServer => ({
  id: row.id,
  ownerKey: row.ownerKey,
  name: row.name,
  baseUrl: row.baseUrl,
  api: row.api === 'responses' ? 'responses' : 'chat-completions',
  machineId: row.machineId,
  createdAt: row.createdAt,
})

/** The key of the one row that holds the installation's identifier. */
const INSTALLATION = 'installation'

export function postgresModelAccessStore(db: PostgresDatabase): ModelAccessStore {
  return {
    openSignIn: (signIn) =>
      attempt(async () => {
        await db.delete(modelSignIns).where(lte(modelSignIns.expiresAt, signIn.createdAt))
        await db
          .insert(modelSignIns)
          .values({ ...signIn, waiting: false, answer: null, ended: null })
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
        await db.delete(modelServers).where(eq(modelServers.ownerKey, ownerKey))
        await db.delete(modelDefaults).where(eq(modelDefaults.ownerKey, ownerKey))
      }),
    defaultModel: (ownerKey) =>
      attempt(async (): Promise<ModelChoice | null> => {
        const [row] = await db
          .select()
          .from(modelDefaults)
          .where(eq(modelDefaults.ownerKey, ownerKey))
        return row === undefined
          ? null
          : { model: row.model, reasoning: reasoningOf(row.reasoning) }
      }),
    setDefaultModel: (ownerKey, choice) =>
      attempt(async () => {
        if (choice === null) {
          await db.delete(modelDefaults).where(eq(modelDefaults.ownerKey, ownerKey))
          return
        }
        const set = { model: choice.model, reasoning: choice.reasoning }
        await db
          .insert(modelDefaults)
          .values({ ownerKey, ...set })
          .onConflictDoUpdate({ target: modelDefaults.ownerKey, set })
      }),
    putServer: (added) =>
      attempt(async () => {
        const { id: _id, ...rest } = added
        await db
          .insert(modelServers)
          .values(added)
          .onConflictDoUpdate({ target: modelServers.id, set: rest })
      }),
    server: (id) =>
      attempt(async () => {
        const [row] = await db.select().from(modelServers).where(eq(modelServers.id, id))
        return row === undefined ? null : server(row)
      }),
    servers: (ownerKey) =>
      attempt(async () => {
        const rows = await db
          .select()
          .from(modelServers)
          .where(eq(modelServers.ownerKey, ownerKey))
          .orderBy(asc(modelServers.createdAt), asc(modelServers.id))
        return rows.map(server)
      }),
    removeServer: (ownerKey, id) =>
      attempt(async () => {
        const rows = await db
          .delete(modelServers)
          .where(and(eq(modelServers.id, id), eq(modelServers.ownerKey, ownerKey)))
          .returning({ id: modelServers.id })
        return rows.length > 0
      }),
    endSignIn: (id, end) =>
      attempt(async () => {
        await db
          .update(modelSignIns)
          .set({ waiting: false, answer: null, ended: end })
          .where(eq(modelSignIns.id, id))
      }),
    signInEnd: (id, now) =>
      attempt(async () => {
        const [row] = await db
          .select({ ended: modelSignIns.ended })
          .from(modelSignIns)
          .where(and(eq(modelSignIns.id, id), gt(modelSignIns.expiresAt, now)))
        return row?.ended ?? null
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
