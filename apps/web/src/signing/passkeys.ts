// Passkeys in this browser: the device proves who the person is with a finger, a face or its code,
// and Wica never receives anything secret (ADR 0081).

import type { ClientFailure, WicaClient } from '@workers-intelligence-commons/wica-client'
import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
} from '@simplewebauthn/browser'
import { browserName } from '../notifications/device.ts'

/**
 * Written once a passkey served in this browser, so that the sign-in page offers it first. It names
 * nobody, so it stays when the person leaves: its name keeps it out of what `forget.ts` removes.
 */
const HERE = 'passkey-used-here'

export function passkeyUsedHere(): boolean {
  try {
    return localStorage.getItem(HERE) !== null
  } catch {
    return false
  }
}

function remember(used: boolean) {
  try {
    if (used) localStorage.setItem(HERE, 'true')
    else localStorage.removeItem(HERE)
  } catch {
    // A browser that refuses its storage offers the passkey second.
  }
}

/** Whether this browser takes passkeys at all. */
export const takesPasskeys = () => typeof window !== 'undefined' && browserSupportsWebAuthn()

/** How a try with a passkey ended: `left` when the person or the browser gave it up. */
export type PasskeyEnd =
  | { readonly state: 'done' }
  | { readonly state: 'left' }
  | { readonly state: 'failed'; readonly failure: ClientFailure }

/** The browser says nothing of why it gave no passkey, so that a site learns nothing from it. */
const LEFT: PasskeyEnd = { state: 'left' }

type AuthenticationOptions = Parameters<typeof startAuthentication>[0]
type RegistrationOptions = Parameters<typeof startRegistration>[0]

/** Has the browser forget a passkey that opens nothing here any more, where it can. */
async function forgetUnknown(credentialId: string, rpId: string | undefined) {
  const able = window.PublicKeyCredential as unknown as {
    signalUnknownCredential?: (told: { rpId: string; credentialId: string }) => Promise<void>
  }
  await able
    .signalUnknownCredential?.({ rpId: rpId ?? location.hostname, credentialId })
    .catch(() => undefined)
}

/**
 * Comes in with a passkey. With `inField`, the browser offers its passkeys in the field for the
 * address, and this waits until the person picks one there.
 */
export async function enterWithPasskey(client: WicaClient, inField = false): Promise<PasskeyEnd> {
  const options = await client.passkeyOptions()
  if (!options.ok) return { state: 'failed', failure: options.failure }
  const optionsJSON = options.value as unknown as AuthenticationOptions['optionsJSON']
  let response: Awaited<ReturnType<typeof startAuthentication>>
  try {
    response = await startAuthentication({ optionsJSON, useBrowserAutofill: inField })
  } catch {
    return LEFT
  }
  const entered = await client.enterByPasskey(response)
  if (entered.ok) {
    remember(true)
    return { state: 'done' }
  }
  if (entered.failure._tag === 'NotFound') {
    remember(false)
    await forgetUnknown(response.id, optionsJSON.rpId)
  }
  return { state: 'failed', failure: entered.failure }
}

/** What Wica asks a passkey to sign serves five minutes, so the field asks again before. */
const ASK_AGAIN_MS = 4 * 60_000

/** Offers the passkeys of this browser in the field for the address, until the returned call. */
export function offerInField(client: WicaClient, ended: (end: PasskeyEnd) => void): () => void {
  let on = true
  const ask = async () => {
    if (!(await browserSupportsWebAuthnAutofill().catch(() => false)) || !on) return
    const end = await enterWithPasskey(client, true)
    // Asked again, or left for the button: neither is news for the person.
    if (on && end.state !== 'left') ended(end)
  }
  void ask()
  const timer = setInterval(() => void ask(), ASK_AGAIN_MS)
  return () => {
    on = false
    clearInterval(timer)
    WebAuthnAbortService.cancelCeremony()
  }
}

/** Makes a passkey of the person signed in, on this device or another they pick. */
export async function makePasskey(client: WicaClient, current?: string): Promise<PasskeyEnd> {
  const options = await client.newPasskey(current)
  if (!options.ok) return { state: 'failed', failure: options.failure }
  let response: Awaited<ReturnType<typeof startRegistration>>
  try {
    response = await startRegistration({
      optionsJSON: options.value as unknown as RegistrationOptions['optionsJSON'],
    })
  } catch (cause) {
    // The device has one already: it serves from now on.
    if (cause instanceof Error && cause.name === 'InvalidStateError') {
      remember(true)
      return { state: 'done' }
    }
    return LEFT
  }
  const added = await client.addPasskey(response, browserName(navigator.userAgent))
  if (!added.ok) return { state: 'failed', failure: added.failure }
  remember(true)
  return { state: 'done' }
}
