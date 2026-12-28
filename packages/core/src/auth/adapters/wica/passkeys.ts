// Passkeys (WebAuthn), checked by SimpleWebAuthn. A challenge serves once, during five minutes, and
// is kept as a proof: whoever answers it names it, and only one Wica gave still serves.

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { ok, type Result } from '../../../result.ts'
import type { AuthStores, Basis, Passkey, StorageFailure } from '../../port.ts'
import { base64Url, hashToken } from '../../tokens.ts'

// A passkey is the only proof asked for, so it must be two: the device, and who holds it, by a finger, a
// face or a code (WebAuthn calls it user verification). One saved before Wica asked for it still lets
// in alone, until it checks once: it must from then on.
const CHALLENGE_MS = 5 * 60_000
const NAME_MAX = 100

/** Where passkeys belong: a name with HTTPS, or `localhost`; `null` where browsers take none. */
export function passkeyPlace(address: string): { rpID: string; origin: string } | null {
  const { hostname, origin, protocol } = new URL(address)
  const named = !/^[\d.]+$/u.test(hostname) && !hostname.startsWith('[')
  const safe = protocol === 'https:' || hostname === 'localhost' || hostname.endsWith('.localhost')
  return named && safe ? { rpID: hostname, origin } : null
}

type Response = { readonly id: string; readonly response: { readonly clientDataJSON: string } }

const isResponse = (value: unknown): value is Response => {
  const given = value as { id?: unknown; response?: { clientDataJSON?: unknown } } | null
  return typeof given?.id === 'string' && typeof given.response?.clientDataJSON === 'string'
}

const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** The challenge a response says it signed, which nothing proves before the signature is checked. */
function challengeOf(response: Response): string | null {
  try {
    const said = JSON.parse(
      new TextDecoder().decode(fromBase64Url(response.response.clientDataJSON)),
    ) as { challenge?: unknown }
    return typeof said.challenge === 'string' ? said.challenge : null
  } catch {
    return null
  }
}

/** Why a passkey was not taken: nobody has it here, or what it signed is not what was asked. */
export type PasskeyRefusal = 'unknown' | 'refused'

export function passkeyCeremonies(
  stores: Pick<AuthStores, 'passkeys' | 'proofs'>,
  place: { readonly rpID: string; readonly origin: string },
  now: () => Date,
) {
  async function challenge(
    kind: 'add-passkey' | 'use-passkey',
    personId: string | null,
  ): Promise<Result<Uint8Array<ArrayBuffer>, StorageFailure>> {
    const bytes = crypto.getRandomValues(new Uint8Array(32))
    const at = now()
    const forgotten = await stores.proofs.forgetEnded(at)
    if (!forgotten.ok) return forgotten
    const kept = await stores.proofs.keep({
      hash: await hashToken(base64Url(bytes)),
      kind,
      personId,
      email: null,
      expiresAt: new Date(at.getTime() + CHALLENGE_MS),
    })
    return kept.ok ? ok(bytes) : kept
  }

  /** The challenge of `response`, while it serves for this, which ends it. */
  async function answered(
    response: Response,
    kind: 'add-passkey' | 'use-passkey',
    personId: string | null,
  ): Promise<Result<string | null, StorageFailure>> {
    const said = challengeOf(response)
    if (said === null) return ok(null)
    const taken = await stores.proofs.take(await hashToken(said), [kind], now())
    if (!taken.ok) return taken
    return ok(taken.value !== null && taken.value.personId === personId ? said : null)
  }

  return {
    /** What the browser needs to make a passkey of the person. */
    async toAdd(person: { readonly id: string; readonly name: string; readonly label: string }) {
      const [made, passkeys] = [
        await challenge('add-passkey', person.id),
        await stores.passkeys.list(person.id),
      ]
      if (!made.ok) return made
      if (!passkeys.ok) return passkeys
      return ok(
        await generateRegistrationOptions({
          rpName: 'Wica',
          rpID: place.rpID,
          userID: new TextEncoder().encode(person.id),
          userName: person.label,
          userDisplayName: person.name,
          challenge: made.value,
          attestationType: 'none',
          excludeCredentials: passkeys.value.map(({ id, transports }) => ({
            id,
            transports: [...transports],
          })),
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        }),
      )
    },

    async add(
      personId: string,
      given: unknown,
      name: string,
      from: Basis,
    ): Promise<Result<Passkey | null, StorageFailure>> {
      if (!isResponse(given)) return ok(null)
      const expected = await answered(given, 'add-passkey', personId)
      if (!expected.ok || expected.value === null) return expected as Result<null, StorageFailure>
      const verified = await verifyRegistrationResponse({
        response: given as never,
        expectedChallenge: expected.value,
        expectedOrigin: place.origin,
        expectedRPID: place.rpID,
        requireUserVerification: true,
      }).catch(() => null)
      if (!verified?.verified) return ok(null)
      const { credential } = verified.registrationInfo
      const passkey: Passkey = {
        id: credential.id,
        personId,
        name: name.trim().slice(0, NAME_MAX) || 'Passkey',
        publicKey: toBase64(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports ?? [],
        verified: true,
        createdAt: now(),
        usedAt: null,
      }
      const added = await stores.passkeys.add(passkey, from)
      if (!added.ok) return added
      return ok(added.value ? passkey : null)
    },

    /** What the browser needs to offer the passkeys it has here, without saying whose. */
    async toEnter() {
      const [made, earlier] = [
        await challenge('use-passkey', null),
        await stores.passkeys.anyUnverified(),
      ]
      if (!made.ok) return made
      if (!earlier.ok) return earlier
      return ok(
        await generateAuthenticationOptions({
          rpID: place.rpID,
          challenge: made.value,
          // Asked of all, it would keep out the devices of before that cannot check.
          userVerification: earlier.value ? 'preferred' : 'required',
          allowCredentials: [],
        }),
      )
    },

    /** Whom the passkey lets in. */
    async enter(
      given: unknown,
    ): Promise<
      Result<
        | { readonly personId: string; readonly passkeyId: string }
        | { readonly refused: PasskeyRefusal },
        StorageFailure
      >
    > {
      if (!isResponse(given)) return ok({ refused: 'refused' })
      const expected = await answered(given, 'use-passkey', null)
      if (!expected.ok) return expected
      if (expected.value === null) return ok({ refused: 'refused' })
      const found = await stores.passkeys.find(given.id)
      if (!found.ok) return found
      const passkey = found.value
      if (passkey === null) return ok({ refused: 'unknown' })
      const verified = await verifyAuthenticationResponse({
        response: given as never,
        expectedChallenge: expected.value,
        expectedOrigin: place.origin,
        expectedRPID: place.rpID,
        requireUserVerification: passkey.verified,
        credential: {
          id: passkey.id,
          publicKey: fromBase64(passkey.publicKey),
          counter: passkey.counter,
          transports: [...passkey.transports],
        },
      }).catch(() => null)
      if (!verified?.verified) return ok({ refused: 'refused' })
      const { newCounter: counter, userVerified } = verified.authenticationInfo
      const used = await stores.passkeys.used(passkey.id, {
        counter,
        verified: userVerified,
        at: now(),
      })
      return used.ok ? ok({ personId: passkey.personId, passkeyId: passkey.id }) : used
    },
  }
}
