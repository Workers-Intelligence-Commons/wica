// The links that let someone in or confirm an address, once and for a short time (ADR 0081). Wica
// keeps the hash of a link's token alone, and the token stands after `#`, which browsers send to no
// server and no log.

import { interfacePagesAt } from '@workers-intelligence-commons/wica-client/api'
import { ok, type Result } from '../result.ts'
import type { Basis, SignInProof, SignInProofStore, StorageFailure } from './port.ts'
import { hashToken, PREFIX, randomToken } from './tokens.ts'

/** How long a link sent by email serves, which leaves the time to open one's mail. */
export const EMAILED_LINK_MS = 30 * 60_000
/** How long a link serves that someone passes on by hand. */
export const GIVEN_LINK_MS = 24 * 60 * 60_000

/** A link just made; its token is in it, and nowhere else. */
export type MadeLink = { readonly url: string; readonly token: string; readonly until: Date }

/**
 * Makes a link of the interface at `address`, and keeps what it proves; `null` when `from`, the
 * access of the person `of` who asks for it, no longer holds.
 */
export async function makeLink(
  proofs: SignInProofStore,
  address: string,
  proof: Pick<SignInProof, 'personId' | 'email'> & {
    readonly kind: 'enter' | 'confirm' | 'tie'
    readonly lastsMs: number
  },
  now: Date,
  from?: { readonly of: string; readonly basis: Basis },
): Promise<Result<MadeLink | null, StorageFailure>> {
  const token = randomToken(PREFIX.link)
  const { lastsMs, ...rest } = proof
  const until = new Date(now.getTime() + lastsMs)
  const forgotten = await proofs.forgetEnded(now)
  if (!forgotten.ok) return forgotten
  const kept = await proofs.keep({ ...rest, hash: await hashToken(token), expiresAt: until }, from)
  if (!kept.ok) return kept
  if (!kept.value) return ok(null)
  return ok({ token, url: `${interfacePagesAt(address).enter}#${token}`, until })
}
