import { fail, ok, type Result } from '../../result.ts'
import type { Owner, SecretRef, StorageUnavailable, StoredSecret } from '../port.ts'

/** The primary key of a secret: its owner and name, encoded so that no two refs share one. */
export const secretId = ({ owner, name }: SecretRef): string =>
  JSON.stringify([owner.kind, owner.kind === 'instance' ? null : owner.id, name])

export const ownerId = (owner: Owner): string | null =>
  owner.kind === 'instance' ? null : owner.id

type Row = {
  ownerKind: string
  ownerId: string | null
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

const toOwner = (kind: string, id: string | null): Owner => {
  if (kind === 'instance') return { kind }
  if ((kind === 'organization' || kind === 'person') && id !== null) return { kind, id }
  throw new Error(`a secret row has an unknown owner ${kind}`)
}

const toKind = (kind: string): StoredSecret['kind'] => {
  if (kind === 'key' || kind === 'oauth') return kind
  throw new Error(`a secret row has an unknown kind ${kind}`)
}

export const toStored = (row: Row): StoredSecret => ({
  ref: { owner: toOwner(row.ownerKind, row.ownerId), name: row.name },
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
