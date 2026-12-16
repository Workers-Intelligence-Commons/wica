import {
  chooseVersion,
  subprotocol,
  isLocalServers,
  offeredVersions,
  REFUSAL_CODE,
} from '@workers-intelligence-commons/wica-machine/protocol'
import type { Suite } from '@workers-intelligence-commons/wica-machine/suites'
import {
  API_ERROR_STATUS,
  type ApiError,
  type ApiErrorTag,
} from '@workers-intelligence-commons/wica-client/api'
import { interfacePages } from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { UpgradeWebSocket } from 'hono/ws'
import { checkPlacement, type Placement, type Viewer, type Visibility } from '../orgs/port.ts'
import type { Result } from '../result.ts'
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

/**
 * Why a signed-in request may not manage machines: its credential lacks the right, or the rights
 * or the credential could not be read.
 */
export type ManagerRefusal = { readonly refused: 'forbidden' | 'unavailable' }

export type MachinesRoutesOptions = {
  readonly store: MachineStore
  /** Wica's way to the connected machines, wherever their connection lives. */
  readonly links: MachineLinks
  readonly sockets: MachineSockets
  /** The suites this server's runtime offers, to check the keys of pairings. */
  readonly suites: readonly Suite[]
  /** The suite new keys use, chosen by a setting of Wica. */
  readonly suite: Suite
  /**
   * The person who manages machines through a request: their id, `null` when nobody is signed in,
   * or why a signed-in request may not.
   */
  readonly person: (c: Context) => Promise<string | null | ManagerRefusal>
  readonly now: () => Date
  /** The interface's page where a person approves a code, as a path on Wica. */
  readonly approvalPage?: (code: string) => string
  /**
   * Which addresses a person may register as an endpoint, an MCP server Wica reaches over
   * HTTP. Absent, nobody registers an endpoint.
   */
  readonly endpoints?: { readonly allow: (url: URL) => boolean }
  readonly newId?: () => string
  /**
   * The person as the rights see them, to check that they share a machine only with an
   * organization they belong to; absent, a machine is shared with nobody but the instance.
   */
  readonly viewer?: (
    personId: string,
  ) => Promise<Result<Viewer, { readonly _tag: string; readonly cause?: unknown }>>
  /**
   * Whether the request may place the machine so, as the one rule of placement decides (ADR
   * 0040): sharing it with an organization takes an admin of it, with the instance an
   * administrator of the instance. `null` when the rights could not be read; absent, the
   * placement holds when it holds together.
   */
  readonly mayPlace?: (
    c: Context,
    machineId: string,
    placement: Placement,
  ) => Promise<boolean | null>
}

/** A visibility of a request's body, or `null`. */
function readVisibility(value: unknown): Visibility | null {
  if (!isObject(value)) return null
  if (value.level === 'private' || value.level === 'instance') return { level: value.level }
  if (value.level === 'organization' && typeof value.organizationId === 'string')
    return { level: 'organization', organizationId: value.organizationId }
  return null
}

/** The API's refusal (ADR 0008): a tag from its closed list, and a reason for a person. */
const refuse = (c: Context, error: ApiErrorTag, reason?: string) =>
  c.json(
    { error, ...(reason === undefined ? {} : { reason }) } satisfies ApiError,
    API_ERROR_STATUS[error] as ContentfulStatusCode,
  )

/** The refusal of a store's failure: what it names is not the person's, or the storage failed. */
const missing = (c: Context, failure: { readonly _tag: 'NotFound' | 'StorageUnavailable' }) =>
  failure._tag === 'NotFound' ? refuse(c, 'UnknownMachine') : refuse(c, 'StorageUnavailable')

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
export function machinesRoutes(options: MachinesRoutesOptions): Hono {
  const { store, links, now } = options
  const newId = options.newId ?? (() => crypto.randomUUID())
  const pairing = pairings({ store, suites: options.suites, now })
  const approvalPage =
    options.approvalPage ?? ((code) => `${interfacePages.pair}?code=${encodeURIComponent(code)}`)
  /** The person who manages machines through the request, or the answer that refuses it. */
  const manager = async (c: Context, unsigned = 'Sign in.'): Promise<string | Response> => {
    const found = await options.person(c)
    if (found === null) return refuse(c, 'Unauthenticated', unsigned)
    if (typeof found === 'string') return found
    return found.refused === 'forbidden' ? refuse(c, 'Forbidden') : refuse(c, 'StorageUnavailable')
  }

  const pushLocalServers = async (owner: string) => {
    const [servers, machines] = await Promise.all([
      store.localServers(owner),
      store.machines(owner),
    ])
    if (!servers.ok || !machines.ok) return
    await Promise.all(machines.value.map((m) => links.pushLocalServers(m.id, servers.value)))
  }
  const online = async (id: string) => {
    const found = await links.online(id)
    return found.ok && found.value
  }

  const app = new Hono()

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

  app.post('/pairings/approve', async (c) => {
    const owner = await manager(c, 'Sign in to approve a machine.')
    if (typeof owner !== 'string') return owner
    const { code } = await body(c)
    if (typeof code !== 'string') return refuse(c, 'InvalidRequest', 'The code must be a text.')
    const approved = await pairing.approve(owner, code)
    if (!approved.ok) {
      const tag = (
        {
          NotFound: 'UnknownPairing',
          PairingClosed: 'PairingClosed',
          StorageUnavailable: 'StorageUnavailable',
        } as const
      )[approved.failure._tag]
      return refuse(c, tag)
    }
    const { machine, redirect } = approved.value
    return c.json({ machine: { id: machine.id, name: machine.name }, redirect })
  })

  const sockets = options.sockets
  if (sockets.kind === 'here') {
    app.route('/', machineSocketRoutes({ ...sockets, store, now }))
  } else {
    app.get('/connect/:machineId', (c) => sockets.forward(c.req.param('machineId'), c.req.raw))
  }

  app.get('/', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const machines = await store.machines(owner)
    if (!machines.ok) return refuse(c, 'StorageUnavailable')
    return c.json({
      machines: await Promise.all(
        machines.value.map(async (m) => ({
          id: m.id,
          name: m.name,
          suite: m.suite,
          online: await online(m.id),
          lastSeenAt: m.lastSeenAt?.toISOString() ?? null,
          description: m.description,
          visibility: m.visibility,
        })),
      ),
    })
  })

  // Sharing a machine lets the agents of others run on it (ADR 0004): with the members of one of
  // its person's organizations, or with everyone on the instance.
  app.put('/:id/visibility', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const visibility = readVisibility(await body(c))
    if (visibility === null) return refuse(c, 'InvalidRequest')
    const viewer = options.viewer
      ? await options.viewer(owner)
      : ({
          ok: true,
          value: { personId: owner, instanceAdmin: false, organizations: new Map() },
        } as const)
    if (!viewer.ok) return refuse(c, 'StorageUnavailable')
    const placement: Placement = { owner: { kind: 'person', personId: owner }, visibility }
    const placed = checkPlacement(viewer.value, placement)
    if (!placed.ok)
      return placed.failure._tag === 'NotAMember'
        ? refuse(c, 'NotAMember')
        : refuse(c, 'InvalidRequest', placed.failure._tag)
    if (options.mayPlace) {
      const may = await options.mayPlace(c, c.req.param('id'), placement)
      if (may === null) return refuse(c, 'StorageUnavailable')
      if (!may)
        return refuse(
          c,
          'Forbidden',
          visibility.level === 'instance'
            ? 'Only an administrator of this Wica shares with everyone on it.'
            : 'Only an admin of the organization shares with all its members.',
        )
    }
    const set = await store.setMachineVisibility(owner, c.req.param('id'), visibility)
    if (!set.ok) return missing(c, set.failure)
    return c.json({ id: set.value.id, visibility: set.value.visibility })
  })

  app.get('/endpoints', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const endpoints = await store.endpoints(owner)
    if (!endpoints.ok) return refuse(c, 'StorageUnavailable')
    return c.json({
      endpoints: await Promise.all(
        endpoints.value.map(async (e) => ({
          id: e.id,
          name: e.name,
          url: e.url,
          online: await online(e.id),
          createdAt: e.createdAt.toISOString(),
        })),
      ),
    })
  })

  app.post('/endpoints', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    if (!options.endpoints) return refuse(c, 'NotOffered', 'This server registers no endpoint.')
    const { name, url } = await body(c)
    if (typeof name !== 'string' || name.trim() === '' || name.length > 200)
      return refuse(c, 'InvalidRequest', 'The name must be a short text.')
    const parsed = typeof url === 'string' && URL.canParse(url) ? new URL(url) : null
    if (parsed === null || !['http:', 'https:'].includes(parsed.protocol))
      return refuse(c, 'InvalidRequest', 'The address must be an http or https address.')
    if (!options.endpoints.allow(parsed))
      return refuse(c, 'InvalidRequest', 'This server does not reach that address.')
    const id = newId()
    const put = await store.putEndpoint({
      id,
      owner,
      name: name.trim(),
      url: parsed.toString(),
      createdAt: now(),
    })
    if (!put.ok) return refuse(c, 'StorageUnavailable')
    return c.json({ id }, 201)
  })

  app.delete('/endpoints/:id', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const removed = await store.removeEndpoint(owner, c.req.param('id'))
    if (!removed.ok) {
      return missing(c, removed.failure)
    }
    return c.body(null, 204)
  })

  app.delete('/:id', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const id = c.req.param('id')
    const removed = await store.removeMachine(owner, id)
    if (!removed.ok) {
      return missing(c, removed.failure)
    }
    // The removed machine's key no longer opens a session; its open one ends now.
    await links.disconnect(id)
    return c.body(null, 204)
  })

  app.get('/local-servers', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const servers = await store.localServers(owner)
    return servers.ok ? c.json({ localServers: servers.value }) : refuse(c, 'StorageUnavailable')
  })

  app.put('/local-servers/:name', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const candidate = [{ ...(await body(c)), name: c.req.param('name') }]
    if (!isLocalServers(candidate))
      return refuse(
        c,
        'InvalidRequest',
        'The command must be a text and its arguments a list of texts.',
      )
    const [server] = candidate as [(typeof candidate)[number]]
    const put = await store.putLocalServer(owner, {
      name: server.name,
      command: server.command,
      args: server.args,
    })
    if (!put.ok) return refuse(c, 'StorageUnavailable')
    await pushLocalServers(owner)
    return c.body(null, 204)
  })

  app.delete('/local-servers/:name', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const removed = await store.removeLocalServer(owner, c.req.param('name'))
    if (!removed.ok) {
      return missing(c, removed.failure)
    }
    await pushLocalServers(owner)
    return c.body(null, 204)
  })

  return app
}
