// Pairing: the machine creates its key pair, asks the hub to pair with a code, and waits while the
// person approves the code at the hub. With a browser, the command line opens the hub at the code,
// and the hub's answer comes back through a callback to a local address on the machine. Without
// one, the machine shows the code and waits while the person approves it from another device.

import { createServer, type Server } from 'node:http'
import type { KeyRef, MachineState } from '../config/state.ts'
import { writeState } from '../config/state.ts'
import type { KeyStore } from '../keys/port.ts'
import { randomBytes, toBase64Url } from '../protocol/bytes.ts'
import { pairingMessage } from '../protocol/channel.ts'
import type { MachineDescription } from '../protocol/frames.ts'
import { fail, ok, type Result } from '../result.ts'
import type { Suite } from '../suites/port.ts'

export type PairingFailure =
  | { readonly _tag: 'HubUnreachable'; readonly cause: unknown }
  | { readonly _tag: 'HubRefused'; readonly status: number; readonly message: string }
  /** The hub asks for a suite this runtime lacks. */
  | { readonly _tag: 'SuiteUnavailable'; readonly suite: string }
  | { readonly _tag: 'KeyStoreUnavailable'; readonly cause: unknown }
  | { readonly _tag: 'PairingExpired' }
  | { readonly _tag: 'Cancelled' }
  /** The hub approved, but state.json could not be written; the key was removed. */
  | { readonly _tag: 'StateUnwritable'; readonly cause: unknown }

/** What the person needs to approve the pairing: the code, and the hub's page for it. */
export type PairingPrompt = {
  readonly code: string
  readonly url: string
  readonly expiresAt: string
}

export type PairOptions = {
  /** The hub's address, such as `https://hub.example`. */
  readonly hub: string
  readonly name: string
  readonly description: MachineDescription
  readonly suites: readonly Suite[]
  /** Where the private key may go, in order of preference: the keychain first, then a file. */
  readonly keyStores: readonly KeyStore[]
  readonly statePath: string
  /** Shows the code and the address to the person. */
  readonly show: (prompt: PairingPrompt) => void
  /**
   * Opens the address in the person's browser; `false` when there is none. Absent, the machine
   * does not try, and waits for an approval from another device.
   */
  readonly openBrowser?: (url: string) => Promise<boolean>
  readonly fetch?: typeof fetch
  readonly pollMs?: number
  readonly signal?: AbortSignal
}

const nothing = () => {}

const url = (hub: string, path: string) =>
  new URL(path, hub.endsWith('/') ? hub : `${hub}/`).toString()

async function hubJson(
  fetcher: typeof fetch,
  target: string,
  init?: RequestInit,
): Promise<Result<{ status: number; body: Record<string, unknown> }, PairingFailure>> {
  let response: Response
  try {
    response = await fetcher(target, init)
  } catch (cause) {
    return fail({ _tag: 'HubUnreachable', cause })
  }
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  return ok({ status: response.status, body })
}

/** A local server that wakes the wait when the hub's callback reaches it. */
function listenForCallback(
  token: string,
  wake: () => void,
): Promise<{ server: Server; callback: string }> {
  return new Promise((resolve, reject) => {
    const server = createServer((request, response) => {
      const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname
      if (path !== `/wica-pairing/${token}`) {
        response.writeHead(404).end()
        return
      }
      wake()
      response
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(
          '<!doctype html><title>Wica</title><p>This machine is paired. You can close this tab.</p>',
        )
    })
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') return reject(new Error('no local port'))
      resolve({ server, callback: `http://127.0.0.1:${address.port}/wica-pairing/${token}` })
    })
  })
}

/**
 * Pairs the machine with a hub, and writes state.json once the person approved. On any failure,
 * the key it created is removed and state.json is left as it was.
 */
export async function pair(options: PairOptions): Promise<Result<MachineState, PairingFailure>> {
  const fetcher = options.fetch ?? fetch
  const suites = await hubJson(fetcher, url(options.hub, 'machines/suites'))
  if (!suites.ok) return suites
  const suiteId = String(suites.value.body.suite ?? '')
  const suite = options.suites.find((s) => s.id === suiteId)
  if (suite === undefined) return fail({ _tag: 'SuiteUnavailable', suite: suiteId })
  const pairKeys = await suite.generate()
  if (!pairKeys.ok) return fail({ _tag: 'SuiteUnavailable', suite: suiteId })

  const keyId = crypto.randomUUID()
  let stored: { store: KeyStore; ref: KeyRef } | null = null
  let lastFailure: unknown = 'no key store'
  for (const store of options.keyStores) {
    const put = await store.put(keyId, pairKeys.value.privateKey)
    if (put.ok) {
      stored = { store, ref: { store: store.kind, id: keyId, suite: suiteId } }
      break
    }
    lastFailure = put.failure
  }
  if (stored === null) return fail({ _tag: 'KeyStoreUnavailable', cause: lastFailure })
  const result = await approve(options, fetcher, suite, pairKeys.value, stored.ref)
  if (!result.ok) await stored.store.remove(keyId)
  return result
}

async function approve(
  options: PairOptions,
  fetcher: typeof fetch,
  suite: Suite,
  keys: { publicKey: Uint8Array; privateKey: Uint8Array },
  key: KeyRef,
): Promise<Result<MachineState, PairingFailure>> {
  let wake: () => void = nothing
  const local = options.openBrowser
    ? await listenForCallback(toBase64Url(randomBytes(16)), () => wake()).catch(() => null)
    : null
  try {
    const publicKey = toBase64Url(keys.publicKey)
    const proof = await suite.sign(
      keys.privateKey,
      pairingMessage(suite.id, publicKey, options.name),
    )
    if (!proof.ok) return fail({ _tag: 'SuiteUnavailable', suite: suite.id })
    const created = await hubJson(fetcher, url(options.hub, 'machines/pairings'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: options.name,
        suite: suite.id,
        publicKey,
        proof: toBase64Url(proof.value),
        description: options.description,
        ...(local ? { callback: local.callback } : {}),
      }),
    })
    if (!created.ok) return created
    const { status, body } = created.value
    if (status !== 201)
      return fail({
        _tag: 'HubRefused',
        status,
        message: String(body.reason ?? body.error ?? ''),
      })
    const prompt = {
      code: String(body.code),
      url: String(body.url),
      expiresAt: String(body.expiresAt),
    }
    options.show(prompt)
    if (options.openBrowser) await options.openBrowser(prompt.url).catch(() => false)

    const statusUrl = url(options.hub, `machines/pairings/${String(body.id)}`)
    const secret = String(body.secret)
    while (!options.signal?.aborted) {
      const polled = await hubJson(fetcher, statusUrl, {
        headers: { authorization: `Pairing ${secret}` },
      })
      if (polled.ok && polled.value.status === 200 && polled.value.body.status === 'approved') {
        const state: MachineState = {
          hub: options.hub,
          machineId: String(polled.value.body.machineId),
          key,
        }
        const written = await writeState(options.statePath, state)
        return written.ok ? ok(state) : fail({ _tag: 'StateUnwritable', cause: written.failure })
      }
      if (polled.ok && polled.value.status === 410) return fail({ _tag: 'PairingExpired' })
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, options.pollMs ?? 2000)
        wake = () => {
          clearTimeout(timer)
          resolve()
        }
        options.signal?.addEventListener('abort', wake, { once: true })
      })
    }
    return fail({ _tag: 'Cancelled' })
  } finally {
    local?.server.close()
  }
}
