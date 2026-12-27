import {
  chooseVersion,
  subprotocol,
  offeredVersions,
  REFUSAL_CODE,
} from '@workers-intelligence-commons/wica-machine/protocol'
import type { Suite } from '@workers-intelligence-commons/wica-machine/suites'
import { interfacePages } from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { UpgradeWebSocket } from 'hono/ws'
import type { Authenticator } from '../auth/port.ts'
import { authenticated, type AuthorizedEnv, refuse } from '../authz/port.ts'
import type { ServiceEntry } from '../services/port.ts'
import type { ThisComputer } from './this-computer.ts'
import { pairings } from './pairing.ts'
import type {
  LinkHost,
  MachineDescription,
  MachineLinks,
  MachineStore,
  MachineTask,
} from './port.ts'
import { acceptMachine, type SessionInput } from './session.ts'

/** What a machine's session needs where the machine's socket arrives. */
export type MachineSocketOptions = {
  readonly store: MachineStore
  /** Where the sessions hand the connections of the machines that proved themselves. */
  readonly host: LinkHost
  /** The suites this server's runtime offers. */
  readonly suites: readonly Suite[]
  /** The suite new keys use, chosen by a setting of Wica. */
  readonly suite: Suite
  /** The platform's WebSocket upgrade, which the composition root chooses. */
  readonly upgradeWebSocket: UpgradeWebSocket
  readonly now: () => Date
  readonly heartbeatMs?: number
  readonly tasksGone?: (tasks: readonly MachineTask[]) => void
}

/**
 * Where machines' sockets go: into this process, or forwarded to where the platform keeps each
 * machine's connection, such as the machine's Durable Object on Cloudflare.
 */
export type MachineSockets =
  | ({ readonly kind: 'here' } & Omit<MachineSocketOptions, 'store' | 'now'>)
  | {
      readonly kind: 'forward'
      readonly forward: (machineId: string, request: Request) => Promise<Response>
    }

export type MachinesRoutesOptions = {
  readonly store: MachineStore
  /** Wica's way to the connected machines, wherever their connection lives. */
  readonly links: MachineLinks
  readonly sockets: MachineSockets
  /** The suites this server's runtime offers, to check the keys of pairings. */
  readonly suites: readonly Suite[]
  /** The suite new keys use, chosen by a setting of Wica. */
  readonly suite: Suite
  readonly authenticator: Authenticator
  /**
   * What a person asks of their machines; absent where their own server answers it, which then
   * leaves here only what a machine itself asks.
   */
  readonly entry?: ServiceEntry
  readonly now: () => Date
  /** The interface's page where a person approves a code, as a path on Wica. */
  readonly approvalPage?: (code: string) => string
  /**
   * Which addresses a person may register as an endpoint, an MCP server Wica reaches over
   * HTTP. Absent, nobody registers an endpoint.
   */
  readonly endpoints?: { readonly allow: (url: URL) => boolean }
  /** The computer a local Wica runs on, which its person opens from the page (ADR 0071). */
  readonly computer?: ThisComputer
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isDescription = (value: unknown): value is MachineDescription =>
  isObject(value) &&
  ['os', 'arch', 'release', 'hostname'].every((k) => typeof value[k] === 'string') &&
  Array.isArray(value.programs) &&
  value.programs.every((p) => typeof p === 'string')

const body = async (c: Context): Promise<Record<string, unknown>> => {
  const parsed: unknown = await c.req.json().catch(() => null)
  return isObject(parsed) ? parsed : {}
}

/** The bytes of a binary WebSocket message, or `null` for a text one, which no frame is. */
function messageBytes(data: unknown): Uint8Array<ArrayBuffer> | null {
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data))
    return Uint8Array.from(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  return null
}

/**
 * The endpoint where a machine opens its socket, at `/connect/:machineId`. The address names the
 * machine so a platform can route the socket before the handshake; the session refuses a machine
 * that proves another identity. The machine offers the protocol versions it speaks as WebSocket
 * subprotocols; Wica picks the newest both speak, and refuses a machine that shares none before
 * any frame, saying which side to update (ADR 0046).
 */
export function machineSocketRoutes(options: MachineSocketOptions): Hono {
  return new Hono().get('/connect/:machineId', (c, next) => {
    const machineId = c.req.param('machineId')
    const offered = offeredVersions((c.req.header('sec-websocket-protocol') ?? '').split(','))
    const chosen = chooseVersion(offered)
    const upgrade = options.upgradeWebSocket(() => {
      let session: SessionInput | null = null
      return {
        onOpen: (_event, ws) => {
          if ('update' in chosen)
            return ws.close(
              REFUSAL_CODE,
              chosen.update === 'machine' ? 'update-machine' : 'update-wica',
            )
          session = acceptMachine(
            { send: (bytes) => ws.send(bytes), close: (code, reason) => ws.close(code, reason) },
            {
              version: chosen.version,
              store: options.store,
              host: options.host,
              machineId,
              suites: options.suites,
              suite: options.suite,
              now: options.now,
              heartbeatMs: options.heartbeatMs ?? 15_000,
              ...(options.tasksGone ? { tasksGone: options.tasksGone } : {}),
            },
          )
        },
        onMessage: (event) => {
          // A text message holds no frame: the session hears empty bytes, which it refuses.
          session?.receive(messageBytes(event.data) ?? new Uint8Array(0))
        },
        onClose: (event) => session?.closed(event.code, event.reason),
      }
    })
    return (async () => {
      const upgraded = await upgrade(c, next)
      // A WebSocket client that offered subprotocols fails a handshake that names none, so the
      // answer names the chosen version, or on a refusal the first offered, for the machine to
      // hear the refusal. Bun and ws name the first offered themselves; a Durable Object does not.
      const named = 'version' in chosen ? chosen.version : offered[0]
      if (upgraded instanceof Response && upgraded.status === 101 && named !== undefined)
        upgraded.headers.set('sec-websocket-protocol', subprotocol(named))
      return upgraded
    })()
  })
}

/**
 * The machine endpoints: pairing, the machine's WebSocket, the person's machines and Local
 * servers, and the endpoints they registered.
 */
export function machinesRoutes(options: MachinesRoutesOptions): Hono<AuthorizedEnv> {
  const { store, now } = options
  const pairing = pairings({ store, suites: options.suites, now })
  const approvalPage =
    options.approvalPage ?? ((code) => `${interfacePages.pair}?code=${encodeURIComponent(code)}`)
  const app = new Hono<AuthorizedEnv>()

  app.get('/suites', (c) => c.json({ suite: options.suite.id }))

  app.post('/pairings', async (c) => {
    const b = await body(c)
    const { name, suite, publicKey, proof } = b
    if (typeof name !== 'string' || name.trim() === '' || name.length > 200) {
      return refuse(c, 'InvalidRequest', 'The name must be a short text.')
    }
    if (typeof suite !== 'string' || typeof publicKey !== 'string' || typeof proof !== 'string') {
      return refuse(c, 'InvalidRequest', 'The suite, the public key and the proof must be texts.')
    }
    const description = b.description === undefined ? null : b.description
    if (description !== null && !isDescription(description))
      return refuse(c, 'InvalidRequest', 'The description of the machine is malformed.')
    const callback = typeof b.callback === 'string' ? b.callback : null
    const created = await pairing.request({
      name: name.trim(),
      suite,
      publicKey,
      proof,
      description,
      callback,
    })
    if (!created.ok) {
      return created.failure._tag === 'StorageUnavailable'
        ? refuse(c, 'StorageUnavailable')
        : refuse(c, 'InvalidRequest', created.failure._tag)
    }
    const { id, code, secret, expiresAt } = created.value
    const url = new URL(approvalPage(code), c.req.url).toString()
    return c.json({ id, code, secret, expiresAt: expiresAt.toISOString(), url }, 201)
  })

  app.get('/pairings/:id', async (c) => {
    const secret = /^Pairing (.+)$/.exec(c.req.header('authorization') ?? '')?.[1]
    if (secret === undefined) return refuse(c, 'Unauthenticated', 'The pairing secret is missing.')
    const status = await pairing.status(c.req.param('id'), secret)
    if (!status.ok) return refuse(c, 'StorageUnavailable')
    if (status.value === null) return refuse(c, 'UnknownPairing')
    return c.json(status.value, status.value.status === 'expired' ? 410 : 200)
  })

  // The machine stopped waiting: its code can no longer be approved.
  app.delete('/pairings/:id', async (c) => {
    const secret = /^Pairing (.+)$/.exec(c.req.header('authorization') ?? '')?.[1]
    if (secret === undefined) return refuse(c, 'Unauthenticated', 'The pairing secret is missing.')
    const cancelled = await pairing.cancel(c.req.param('id'), secret)
    if (!cancelled.ok) return refuse(c, 'StorageUnavailable')
    if (!cancelled.value) return refuse(c, 'UnknownPairing')
    return c.body(null, 204)
  })

  const sockets = options.sockets
  if (sockets.kind === 'here') {
    app.route('/', machineSocketRoutes({ ...sockets, store, now }))
  } else {
    app.get('/connect/:machineId', (c) => sockets.forward(c.req.param('machineId'), c.req.raw))
  }

  // What acts for a person goes through the services (ADR 0056).
  if (!options.entry) return app
  const { serve } = options.entry
  app.use(authenticated(options.authenticator))
  app.post('/pairings/approve', serve('approve_machine'))
  app.get('/', serve('list_my_machines'))
  app.get('/endpoints', serve('list_endpoints'))
  app.post('/endpoints', serve('add_endpoint', 201))
  app.delete('/endpoints/:endpoint', serve('remove_endpoint'))
  app.get('/local-servers', serve('list_local_servers'))
  app.put('/local-servers/:name', serve('set_local_server'))
  app.delete('/local-servers/:name', serve('remove_local_server'))
  if (options.computer) {
    app.post('/this-computer/folders/open', serve('open_folder'))
    app.post('/this-computer/folders/close', serve('close_folder'))
    app.post('/this-computer/terminal/open', serve('open_terminal'))
    app.post('/this-computer/terminal/close', serve('close_terminal'))
  }
  app.put('/:machine/visibility', serve('share_machine'))
  app.delete('/:machine', serve('remove_machine'))
  return app
}
