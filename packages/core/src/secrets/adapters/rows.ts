import { ownerId, type OwnerColumns, ownerOfColumns } from '../../orgs/port.ts'
import { fail, ok, type Result } from '../../result.ts'
import type { SecretRef, StorageUnavailable, StoredSecret } from '../port.ts'

/** The primary key of a secret: its owner and name, encoded so that no two refs share one. */
export const secretId = ({ owner, name }: SecretRef): string =>
  JSON.stringify([owner.kind, ownerId(owner), name])

type Row = OwnerColumns & {
  name: string
  kind: string
  nonce: string
  ciphertext: string
  wrappedKey: string
  masterKeyId: string
  version: number
  createdAt: Date
  updatedAt: Date
}

const toKind = (kind: string): StoredSecret['kind'] => {
  if (kind === 'key' || kind === 'oauth') return kind
  throw new Error(`a secret row has an unknown kind ${kind}`)
}

export const toStored = (row: Row): StoredSecret => ({
  ref: { owner: ownerOfColumns(row), name: row.name },
  kind: toKind(row.kind),
  nonce: row.nonce,
  ciphertext: row.ciphertext,
  dataKey: { masterKeyId: row.masterKeyId, wrapped: row.wrappedKey },
  version: row.version,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
})

/** Runs one storage call and turns whatever it throws into `StorageUnavailable`. */
export async function attempt<A>(run: () => Promise<A>): Promise<Result<A, StorageUnavailable>> {
  try {
    return ok(await run())
  } catch (cause) {
    return fail({ _tag: 'StorageUnavailable', cause })
  }
}
