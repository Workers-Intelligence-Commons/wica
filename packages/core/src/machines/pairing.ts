// Pairing on Wica's side: a machine asks to pair with its new public key and a proof that it
// holds the private one; Wica answers with a code that a signed-in person approves; the machine
// learns of the approval by polling with a secret, or sooner through its local callback.

import {
  fromBase64Url,
  type MachineDescription,
  pairingMessage,
  randomBytes,
  toBase64Url,
} from '@workers-intelligence-commons/wica-machine/protocol'
import type { Suite } from '@workers-intelligence-commons/wica-machine/suites'
import { fail, ok, type Result } from '../result.ts'
import type { Machine, MachineStore, Pairing } from './port.ts'

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
const PAIRING_LIFETIME_MS = 10 * 60 * 1000

/** Eight characters without 0, 1, I or O, shown as `XXXX-XXXX`. */
export function pairingCode(): string {
  const chars = [...randomBytes(8)].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length])
  return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`
}

/** A code as a person may type it, in the form Wica stores. */
export function normalizeCode(code: string): string {
  const plain = code.toUpperCase().replaceAll(/[^0-9A-Z]/g, '')
  return plain.length === 8 ? `${plain.slice(0, 4)}-${plain.slice(4)}` : plain
}

async function hash(secret: string): Promise<string> {
  const bytes = new TextEncoder().encode(secret)
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
}

/** Only a loopback address can receive the callback: Wica never sends the browser elsewhere. */
export function isLoopbackCallback(address: string): boolean {
  try {
    const url = new URL(address)
    return url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  } catch {
    return false
  }
}

export type PairingRequest = {
  readonly name: string
  readonly suite: string
  readonly publicKey: string
  readonly proof: string
  readonly description: MachineDescription | null
  readonly callback: string | null
}

export type PairingRequestFailure =
  | { readonly _tag: 'SuiteUnavailable'; readonly suite: string }
  | { readonly _tag: 'BadProof' }
  | { readonly _tag: 'BadCallback' }
  | { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

export type PairingStatus =
  | { readonly status: 'pending' }
  | { readonly status: 'approved'; readonly machineId: string }
  | { readonly status: 'expired' }

export type Pairings = {
  request(
    input: PairingRequest,
  ): Promise<
    Result<{ id: string; code: string; secret: string; expiresAt: Date }, PairingRequestFailure>
  >
  /** The pairing's status, for the machine that holds its secret; `null` for anyone else. */
  status(
    id: string,
    secret: string,
  ): Promise<Result<PairingStatus | null, { _tag: 'StorageUnavailable' }>>
  /**
   * Ends the pending pairing for the machine that holds its secret, which stopped waiting, so that
   * its code can no longer be approved; `false` for anyone else.
   */
  cancel(id: string, secret: string): Promise<Result<boolean, { _tag: 'StorageUnavailable' }>>
  /** Approves the code for `owner`; the redirect leads the browser to the machine's callback. */
  approve(
    owner: string,
    code: string,
  ): Promise<
    Result<
      { machine: Machine; redirect: string | null },
      | { readonly _tag: 'NotFound' }
      | { readonly _tag: 'PairingClosed' }
      | { readonly _tag: 'StorageUnavailable' }
    >
  >
}

export function pairings(deps: {
  readonly store: MachineStore
  readonly suites: readonly Suite[]
  readonly now: () => Date
}): Pairings {
  const { store, suites, now } = deps
  return {
    async request(input) {
      const suite = suites.find((s) => s.id === input.suite)
      if (suite === undefined) return fail({ _tag: 'SuiteUnavailable', suite: input.suite })
      if (input.callback !== null && !isLoopbackCallback(input.callback))
        return fail({ _tag: 'BadCallback' })
      const publicKey = fromBase64Url(input.publicKey)
      const proof = fromBase64Url(input.proof)
      if (publicKey === null || proof === null) return fail({ _tag: 'BadProof' })
      const verified = await suite.verify(
        publicKey,
        pairingMessage(input.suite, input.publicKey, input.name),
        proof,
      )
      if (!verified.ok && verified.failure._tag === 'SuiteUnavailable') {
        return fail({ _tag: 'SuiteUnavailable', suite: input.suite })
      }
      if (!verified.ok || !verified.value) return fail({ _tag: 'BadProof' })

      const secret = toBase64Url(randomBytes(32))
      const secretHash = await hash(secret)
      const createdAt = now()
      const expiresAt = new Date(createdAt.getTime() + PAIRING_LIFETIME_MS)
      // A code already held by another pairing is drawn again; three draws in a row colliding
      // means something else is wrong.
      for (let attempt = 0; attempt < 3; attempt++) {
        const pairing: Pairing = {
          id: crypto.randomUUID(),
          code: pairingCode(),
          secretHash,
          name: input.name,
          suite: input.suite,
          publicKey: input.publicKey,
          description: input.description,
          callback: input.callback,
          createdAt,
          expiresAt,
          machineId: null,
        }
        const created = await store.createPairing(pairing)
        if (created.ok) return ok({ id: pairing.id, code: pairing.code, secret, expiresAt })
        if (created.failure._tag === 'StorageUnavailable') {
          return fail({ _tag: 'StorageUnavailable', cause: created.failure.cause })
        }
      }
      return fail({ _tag: 'StorageUnavailable', cause: 'three pairing codes in a row were taken' })
    },
    async status(id, secret) {
      const found = await store.pairing(id)
      if (!found.ok) return fail({ _tag: 'StorageUnavailable' })
      const pairing = found.value
      if (pairing === null || pairing.secretHash !== (await hash(secret))) return ok(null)
      if (pairing.machineId !== null)
        return ok({ status: 'approved', machineId: pairing.machineId })
      return ok(pairing.expiresAt <= now() ? { status: 'expired' } : { status: 'pending' })
    },
    async cancel(id, secret) {
      const found = await store.pairing(id)
      if (!found.ok) return fail({ _tag: 'StorageUnavailable' })
      if (found.value === null || found.value.secretHash !== (await hash(secret))) return ok(false)
      const closed = await store.closePairing(id, now())
      return closed.ok ? ok(true) : fail({ _tag: 'StorageUnavailable' })
    },
    async approve(owner, code) {
      const approved = await store.approvePairing({
        code: normalizeCode(code),
        owner,
        machineId: crypto.randomUUID(),
        now: now(),
      })
      if (!approved.ok) return fail({ _tag: approved.failure._tag })
      const { machine, pairing } = approved.value
      const redirect =
        pairing.callback === null
          ? null
          : `${pairing.callback}?pairing=${encodeURIComponent(pairing.id)}`
      return ok({ machine, redirect })
    },
  }
}
