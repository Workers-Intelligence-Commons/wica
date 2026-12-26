import { and, asc, eq, isNull, lte, ne, or, sql } from 'drizzle-orm'
import type { PostgresDatabase } from '../../../storage.ts'
import type { SealedSecret, SecretRef, SecretStore } from '../../port.ts'
import { attempt, ownerId, secretId, toStored } from '../rows.ts'
import { secrets } from './schema.ts'

const sealedColumns = (sealed: SealedSecret) => ({
  kind: sealed.kind,
  nonce: sealed.nonce,
  ciphertext: sealed.ciphertext,
  wrappedKey: sealed.dataKey.wrapped,
  masterKeyId: sealed.dataKey.masterKeyId,
})

const firstRow = (ref: SecretRef, sealed: SealedSecret, at: Date) => ({
  id: secretId(ref),
  ownerKind: ref.owner.kind,
  ownerId: ownerId(ref.owner),
  name: ref.name,
  ...sealedColumns(sealed),
  version: 1,
  createdAt: at,
  updatedAt: at,
})

export function postgresSecretStore(db: PostgresDatabase): SecretStore {
  return {
    put: (ref, sealed, at) =>
      attempt(async () => {
        const [row] = await db
          .insert(secrets)
          .values(firstRow(ref, sealed, at))
          .onConflictDoUpdate({
            target: secrets.id,
            set: {
              ...sealedColumns(sealed),
              version: sql`${secrets.version} + 1`,
              refreshClaim: null,
              refreshClaimedUntil: null,
              updatedAt: at,
            },
          })
          .returning()
        if (row === undefined) throw new Error('the upsert returned no row')
        return toStored(row)
      }),
    putFirst: (ref, sealed, at) =>
      attempt(async () => {
        const rows = await db
          .insert(secrets)
          .values(firstRow(ref, sealed, at))
          .onConflictDoNothing()
          .returning({ id: secrets.id })
        return rows.length > 0
      }),
    get: (ref) =>
      attempt(async () => {
        const [row] = await db
          .select()
          .from(secrets)
          .where(eq(secrets.id, secretId(ref)))
        return row === undefined ? null : toStored(row)
      }),
    list: (owner) =>
      attempt(async () => {
        const id = ownerId(owner)
        const rows = await db
          .select()
          .from(secrets)
          .where(
            and(
              eq(secrets.ownerKind, owner.kind),
              id === null ? isNull(secrets.ownerId) : eq(secrets.ownerId, id),
            ),
          )
          .orderBy(asc(secrets.name))
        return rows.map(toStored)
      }),
    remove: (ref) =>
      attempt(async () => {
        const rows = await db
          .delete(secrets)
          .where(eq(secrets.id, secretId(ref)))
          .returning({ id: secrets.id })
        return rows.length > 0
      }),
    claimRefresh: (ref, version, claim, now, until) =>
      attempt(async () => {
        const rows = await db
          .update(secrets)
          .set({ refreshClaim: claim, refreshClaimedUntil: until })
          .where(
            and(
              eq(secrets.id, secretId(ref)),
              eq(secrets.version, version),
              or(isNull(secrets.refreshClaimedUntil), lte(secrets.refreshClaimedUntil, now)),
            ),
          )
          .returning({ id: secrets.id })
        return rows.length > 0
      }),
    completeRefresh: (ref, claim, sealed, at) =>
      attempt(async () => {
        const [row] = await db
          .update(secrets)
          .set({
            ...sealedColumns(sealed),
            version: sql`${secrets.version} + 1`,
            refreshClaim: null,
            refreshClaimedUntil: null,
            updatedAt: at,
          })
          .where(and(eq(secrets.id, secretId(ref)), eq(secrets.refreshClaim, claim)))
          .returning()
        return row === undefined ? null : toStored(row)
      }),
    releaseRefresh: (ref, claim) =>
      attempt(async () => {
        await db
          .update(secrets)
          .set({ refreshClaim: null, refreshClaimedUntil: null })
          .where(and(eq(secrets.id, secretId(ref)), eq(secrets.refreshClaim, claim)))
      }),
    rewrap: (ref, version, dataKey) =>
      attempt(async () => {
        const rows = await db
          .update(secrets)
          .set({ wrappedKey: dataKey.wrapped, masterKeyId: dataKey.masterKeyId })
          .where(and(eq(secrets.id, secretId(ref)), eq(secrets.version, version)))
          .returning({ id: secrets.id })
        return rows.length > 0
      }),
    wrappedByOthers: (masterKeyId) =>
      attempt(async () => {
        const rows = await db.select().from(secrets).where(ne(secrets.masterKeyId, masterKeyId))
        return rows.map(toStored)
      }),
  }
}
