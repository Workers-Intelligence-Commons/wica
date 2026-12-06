import { isLocalServers } from '@workers-intelligence-commons/wica-machine/protocol'
import type { Suite } from '@workers-intelligence-commons/wica-machine/suites'
import { type Context, Hono } from 'hono'
import type { UpgradeWebSocket } from 'hono/ws'
import { checkPlacement, type Viewer, type Visibility } from '../orgs/port.ts'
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
  /** The suites this hub's runtime offers. */
  readonly suites: readonly Suite[]
  /** The suite new keys use, chosen by a setting of the hub. */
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
  /** The hub's way to the connected machines, wherever their connection lives. */
  readonly links: MachineLinks
  readonly sockets: MachineSockets
  /** The suites this hub's runtime offers, to check the keys of pairings. */
  readonly suites: readonly Suite[]
  /** The suite new keys use, chosen by a setting of the hub. */
  readonly suite: Suite
  /**
   * The person who manages machines through a request: their id, `null` when nobody is signed in,
   * or why a signed-in request may not.
   */
  readonly person: (c: Context) => Promise<string | null | ManagerRefusal>
  readonly now: () => Date
  /** The interface's page where a person approves a code, as a path on the hub. */
  readonly approvalPage?: (code: string) => string
  /**
   * Which addresses a person may register as an endpoint, an MCP server the hub reaches over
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
}

/** A visibility of a request's body, or `null`. */
function readVisibility(value: unknown): Visibility | null {
  if (!isObject(value)) return null
  if (value.level === 'private' || value.level === 'instance') return { level: value.level }
  if (value.level === 'organization' && typeof value.organizationId === 'string')
    return { level: 'organization', organizationId: value.organizationId }
  return null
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

/**
 * The endpoint where a machine opens its socket, at `/connect/:machineId`. The address names the
 * machine so a platform can route the socket before the handshake; the session refuses a machine
 * that proves another identity.
 */
export function machineSocketRoutes(options: MachineSocketOptions): Hono {
  return new Hono().get('/connect/:machineId', (c, next) => {
    const machineId = c.req.param('machineId')
    return options.upgradeWebSocket(() => {
      let session: SessionInput | null = null
      return {
        onOpen: (_event, ws) => {
          session = acceptMachine(
            { send: (text) => ws.send(text), close: (code, reason) => ws.close(code, reason) },
            {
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
          if (typeof event.data === 'string') session?.receive(event.data)
        },
        onClose: (event) => session?.closed(event.code, event.reason),
      }
    })(c, next)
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
  const approvalPage = options.approvalPage ?? ((code) => `/pair?code=${encodeURIComponent(code)}`)
  /** The person who manages machines through the request, or the answer that refuses it. */
  const manager = async (c: Context, unsigned = 'sign in'): Promise<string | Response> => {
    const found = await options.person(c)
    if (found === null) return c.json({ error: unsigned }, 401)
    if (typeof found === 'string') return found
    return found.refused === 'forbidden'
      ? c.json({ error: 'Forbidden' }, 403)
      : c.json({ error: 'StorageUnavailable' }, 503)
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
      return c.json({ error: 'name must be a short text' }, 400)
    }
    if (typeof suite !== 'string' || typeof publicKey !== 'string' || typeof proof !== 'string') {
      return c.json({ error: 'suite, publicKey and proof must be text' }, 400)
    }
    const description = b.description === undefined ? null : b.description
    if (description !== null && !isDescription(description))
      return c.json({ error: 'bad description' }, 400)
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
      const status = created.failure._tag === 'StorageUnavailable' ? 503 : 400
      return c.json({ error: created.failure._tag }, status)
    }
    const { id, code, secret, expiresAt } = created.value
    const url = new URL(approvalPage(code), c.req.url).toString()
    return c.json({ id, code, secret, expiresAt: expiresAt.toISOString(), url }, 201)
  })

  app.get('/pairings/:id', async (c) => {
    const secret = /^Pairing (.+)$/.exec(c.req.header('authorization') ?? '')?.[1]
    if (secret === undefined) return c.json({ error: 'the pairing secret is missing' }, 401)
    const status = await pairing.status(c.req.param('id'), secret)
    if (!status.ok) return c.json({ error: 'StorageUnavailable' }, 503)
    if (status.value === null) return c.json({ error: 'NotFound' }, 404)
    return c.json(status.value, status.value.status === 'expired' ? 410 : 200)
  })

  app.post('/pairings/approve', async (c) => {
    const owner = await manager(c, 'sign in to approve a machine')
    if (typeof owner !== 'string') return owner
    const { code } = await body(c)
    if (typeof code !== 'string') return c.json({ error: 'code must be text' }, 400)
    const approved = await pairing.approve(owner, code)
    if (!approved.ok) {
      const status = { NotFound: 404, PairingClosed: 410, StorageUnavailable: 503 }[
        approved.failure._tag
      ]
      return c.json({ error: approved.failure._tag }, status as 404 | 410 | 503)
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
    if (!machines.ok) return c.json({ error: 'StorageUnavailable' }, 503)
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
    if (visibility === null) return c.json({ error: 'InvalidRequest' }, 400)
    const viewer = options.viewer
      ? await options.viewer(owner)
      : ({
          ok: true,
          value: { personId: owner, instanceAdmin: false, organizations: new Map() },
        } as const)
    if (!viewer.ok) return c.json({ error: 'StorageUnavailable' }, 503)
    const placed = checkPlacement(viewer.value, {
      owner: { kind: 'person', personId: owner },
      visibility,
    })
    if (!placed.ok) return c.json({ error: placed.failure._tag }, 403)
    const set = await store.setMachineVisibility(owner, c.req.param('id'), visibility)
    if (!set.ok)
      return c.json({ error: set.failure._tag }, set.failure._tag === 'NotFound' ? 404 : 503)
    return c.json({ id: set.value.id, visibility: set.value.visibility })
  })

  app.get('/endpoints', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const endpoints = await store.endpoints(owner)
    if (!endpoints.ok) return c.json({ error: 'StorageUnavailable' }, 503)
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
    if (!options.endpoints) return c.json({ error: 'this hub registers no endpoint' }, 403)
    const { name, url } = await body(c)
    if (typeof name !== 'string' || name.trim() === '' || name.length > 200)
      return c.json({ error: 'name must be a short text' }, 400)
    const parsed = typeof url === 'string' && URL.canParse(url) ? new URL(url) : null
    if (parsed === null || !['http:', 'https:'].includes(parsed.protocol))
      return c.json({ error: 'url must be an http or https address' }, 400)
    if (!options.endpoints.allow(parsed))
      return c.json({ error: 'this hub does not reach that address' }, 400)
    const id = newId()
    const put = await store.putEndpoint({
      id,
      owner,
      name: name.trim(),
      url: parsed.toString(),
      createdAt: now(),
    })
    if (!put.ok) return c.json({ error: 'StorageUnavailable' }, 503)
    return c.json({ id }, 201)
  })

  app.delete('/endpoints/:id', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const removed = await store.removeEndpoint(owner, c.req.param('id'))
    if (!removed.ok) {
      return c.json(
        { error: removed.failure._tag },
        removed.failure._tag === 'NotFound' ? 404 : 503,
      )
    }
    return c.body(null, 204)
  })

  app.delete('/:id', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const id = c.req.param('id')
    const removed = await store.removeMachine(owner, id)
    if (!removed.ok) {
      return c.json(
        { error: removed.failure._tag },
        removed.failure._tag === 'NotFound' ? 404 : 503,
      )
    }
    // The removed machine's key no longer opens a session; its open one ends now.
    await links.disconnect(id)
    return c.body(null, 204)
  })

  app.get('/local-servers', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const servers = await store.localServers(owner)
    return servers.ok
      ? c.json({ localServers: servers.value })
      : c.json({ error: 'StorageUnavailable' }, 503)
  })

  app.put('/local-servers/:name', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const candidate = [{ ...(await body(c)), name: c.req.param('name') }]
    if (!isLocalServers(candidate))
      return c.json({ error: 'command must be text and args a list of text' }, 400)
    const [server] = candidate as [(typeof candidate)[number]]
    const put = await store.putLocalServer(owner, {
      name: server.name,
      command: server.command,
      args: server.args,
    })
    if (!put.ok) return c.json({ error: 'StorageUnavailable' }, 503)
    await pushLocalServers(owner)
    return c.body(null, 204)
  })

  app.delete('/local-servers/:name', async (c) => {
    const owner = await manager(c)
    if (typeof owner !== 'string') return owner
    const removed = await store.removeLocalServer(owner, c.req.param('name'))
    if (!removed.ok) {
      return c.json(
        { error: removed.failure._tag },
        removed.failure._tag === 'NotFound' ? 404 : 503,
      )
    }
    await pushLocalServers(owner)
    return c.body(null, 204)
  })

  return app
}
