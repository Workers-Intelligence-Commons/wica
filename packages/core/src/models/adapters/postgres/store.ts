import { and, asc, eq, gt, inArray, isNotNull, lte } from 'drizzle-orm'
import { fail, ok, type Result } from '../../../result.ts'
import { chunks, holds, type PostgresDatabase } from '../../../storage.ts'
import { machineColumns, machineOfColumns } from '../../../machines/port.ts'
import { ownerColumns, ownerOfColumns } from '../../../orgs/port.ts'
import type {
  ModelAccessStore,
  ModelChoice,
  ModelConnection,
  ModelPrices,
  ModelServer,
  PendingModelSignIn,
  StorageUnavailable,
} from '../../port.ts'
import {
  modelConnections,
  modelDefaults,
  modelInstallation,
  modelPrices,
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
  owner: ownerOfColumns(row),
  provider: row.provider,
  personId: row.personId,
  createdAt: row.createdAt,
  expiresAt: row.expiresAt,
})

const server = (row: typeof modelServers.$inferSelect): ModelServer => ({
  id: row.id,
  owner: ownerOfColumns(row),
  name: row.name,
  baseUrl: row.baseUrl,
  api: row.api === 'responses' ? 'responses' : 'chat-completions',
  machineId: machineOfColumns(row),
  createdAt: row.createdAt,
})

/** The key of the one row that holds the installation's identifier. */
const INSTALLATION = 'installation'

export function postgresModelAccessStore(db: PostgresDatabase): ModelAccessStore {
  return {
    openSignIn: (signIn) =>
      attempt(async () => {
        await db.delete(modelSignIns).where(lte(modelSignIns.expiresAt, signIn.createdAt))
        await db.insert(modelSignIns).values({
          ...signIn,
          ...ownerColumns(signIn.owner),
          waiting: false,
          answer: null,
          ended: null,
        })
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
    forget: (personId, owner) =>
      attempt(async () => {
        await db.delete(modelSignIns).where(eq(modelSignIns.personId, personId))
        await db.delete(modelWarnings).where(holds(modelWarnings, ownerColumns(owner)))
        await db.delete(modelConnections).where(holds(modelConnections, ownerColumns(owner)))
        await db.delete(modelServers).where(holds(modelServers, ownerColumns(owner)))
        await db.delete(modelDefaults).where(holds(modelDefaults, ownerColumns(owner)))
      }),
    defaultModel: (owner) =>
      attempt(async (): Promise<ModelChoice | null> => {
        const [row] = await db
          .select()
          .from(modelDefaults)
          .where(holds(modelDefaults, ownerColumns(owner)))
        return row === undefined
          ? null
          : { model: row.model, reasoning: reasoningOf(row.reasoning) }
      }),
    setDefaultModel: (owner, choice) =>
      attempt(async () => {
        if (choice === null) {
          await db.delete(modelDefaults).where(holds(modelDefaults, ownerColumns(owner)))
          return
        }
        const set = { model: choice.model, reasoning: choice.reasoning }
        const added = await db
          .insert(modelDefaults)
          .values({ ...ownerColumns(owner), ...set })
          .onConflictDoNothing()
          .returning({ model: modelDefaults.model })
        if (added.length === 0)
          await db
            .update(modelDefaults)
            .set(set)
            .where(holds(modelDefaults, ownerColumns(owner)))
      }),
    prices: (owner, model) =>
      attempt(async (): Promise<ModelPrices | null> => {
        const [row] = await db
          .select()
          .from(modelPrices)
          .where(and(holds(modelPrices, ownerColumns(owner)), eq(modelPrices.model, model)))
        if (row === undefined) return null
        const { input, output, cacheRead, cacheWrite } = row
        return { input, output, cacheRead, cacheWrite }
      }),
    setPrices: (owner, model, prices) =>
      attempt(async () => {
        const one = and(holds(modelPrices, ownerColumns(owner)), eq(modelPrices.model, model))
        if (prices === null) {
          await db.delete(modelPrices).where(one)
          return
        }
        const added = await db
          .insert(modelPrices)
          .values({ ...ownerColumns(owner), model, ...prices })
          .onConflictDoNothing()
          .returning({ model: modelPrices.model })
        if (added.length === 0) await db.update(modelPrices).set(prices).where(one)
      }),
    putServer: (added) =>
      attempt(async () => {
        const { id, owner, machineId, ...rest } = added
        const set = { ...rest, ...ownerColumns(owner), ...machineColumns(machineId) }
        await db
          .insert(modelServers)
          .values({ id, ...set })
          .onConflictDoUpdate({ target: modelServers.id, set })
      }),
    server: (id) =>
      attempt(async () => {
        const [row] = await db.select().from(modelServers).where(eq(modelServers.id, id))
        return row === undefined ? null : server(row)
      }),
    servers: (owner) =>
      attempt(async () => {
        const rows = await db
          .select()
          .from(modelServers)
          .where(holds(modelServers, ownerColumns(owner)))
          .orderBy(asc(modelServers.createdAt), asc(modelServers.id))
        return rows.map(server)
      }),
    removeServer: (owner, id) =>
      attempt(async () => {
        const rows = await db
          .delete(modelServers)
          .where(and(eq(modelServers.id, id), holds(modelServers, ownerColumns(owner))))
          .returning({ id: modelServers.id })
        return rows.length > 0
      }),
    connect: ({ owner, ...connection }) =>
      attempt(async () => {
        await db
          .insert(modelConnections)
          .values({ ...connection, ...ownerColumns(owner) })
          .onConflictDoNothing()
      }),
    disconnect: (owner, provider) =>
      attempt(async () => {
        await db
          .delete(modelConnections)
          .where(
            and(
              eq(modelConnections.provider, provider),
              holds(modelConnections, ownerColumns(owner)),
            ),
          )
      }),
    connections: (ids) =>
      attempt(async () => {
        const found: ModelConnection[] = []
        for (const some of chunks(ids)) {
          const rows = await db
            .select()
            .from(modelConnections)
            .where(inArray(modelConnections.id, some))
          for (const row of rows)
            found.push({
              id: row.id,
              owner: ownerOfColumns(row),
              provider: row.provider,
              serverId: row.serverId,
            })
        }
        return found.toSorted((a, b) => (a.id < b.id ? -1 : 1))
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
    markWarned: (owner, provider, at) =>
      attempt(async () => {
        const rows = await db
          .insert(modelWarnings)
          .values({ ...ownerColumns(owner), provider, warnedAt: at })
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
