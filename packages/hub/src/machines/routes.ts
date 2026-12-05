import { isLocalServers } from '@workers-intelligence-commons/wica-machine/protocol'
import type { Suite } from '@workers-intelligence-commons/wica-machine/suites'
import { type Context, Hono } from 'hono'
import type { UpgradeWebSocket } from 'hono/ws'
import type { MachineLinks } from './links.ts'
import { pairings } from './pairing.ts'
import type { MachineDescription, MachineStore, MachineTask } from './port.ts'
import { acceptMachine, type SessionInput } from './session.ts'

export type MachinesRoutesOptions = {
  readonly store: MachineStore
  readonly links: MachineLinks
  /** The suites this hub's runtime offers. */
  readonly suites: readonly Suite[]
  /** The suite new keys use, chosen by a setting of the hub. */
  readonly suite: Suite
  /** The signed-in person of a request, or `null`. */
  readonly person: (c: Context) => Promise<string | null>
  /** The platform's WebSocket upgrade, which the composition root chooses. */
  readonly upgradeWebSocket: UpgradeWebSocket
  readonly now: () => Date
  readonly heartbeatMs?: number
  /** The interface's page where a person approves a code, as a path on the hub. */
  readonly approvalPage?: (code: string) => string
  readonly tasksGone?: (tasks: readonly MachineTask[]) => void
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
 * The machine endpoints: pairing, the machine's WebSocket, and the person's machines and Local
 * servers.
 */
export function machinesRoutes(options: MachinesRoutesOptions): Hono {
  const { store, links, now } = options
  const pairing = pairings({ store, suites: options.suites, now })
  const approvalPage = options.approvalPage ?? ((code) => `/pair?code=${encodeURIComponent(code)}`)

  const pushLocalServers = async (owner: string) => {
    const servers = await store.localServers(owner)
    if (servers.ok) for (const link of links.forOwner(owner)) link.pushLocalServers(servers.value)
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
    const owner = await options.person(c)
    if (owner === null) return c.json({ error: 'sign in to approve a machine' }, 401)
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

  app.get('/connect', (c, next) =>
    options.upgradeWebSocket(() => {
      let session: SessionInput | null = null
      return {
        onOpen: (_event, ws) => {
          session = acceptMachine(
            { send: (text) => ws.send(text), close: (code, reason) => ws.close(code, reason) },
            {
              store,
              links,
              suites: options.suites,
              suite: options.suite,
              now,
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
    })(c, next),
  )

  app.get('/', async (c) => {
    const owner = await options.person(c)
    if (owner === null) return c.json({ error: 'sign in' }, 401)
    const machines = await store.machines(owner)
    if (!machines.ok) return c.json({ error: 'StorageUnavailable' }, 503)
    return c.json({
      machines: machines.value.map((m) => ({
        id: m.id,
        name: m.name,
        suite: m.suite,
        online: links.isOnline(m.id),
        lastSeenAt: m.lastSeenAt?.toISOString() ?? null,
        description: m.description,
      })),
    })
  })

  app.delete('/:id', async (c) => {
    const owner = await options.person(c)
    if (owner === null) return c.json({ error: 'sign in' }, 401)
    const id = c.req.param('id')
    const removed = await store.removeMachine(owner, id)
    if (!removed.ok) {
      return c.json(
        { error: removed.failure._tag },
        removed.failure._tag === 'NotFound' ? 404 : 503,
      )
    }
    links.get(id)?.close()
    return c.body(null, 204)
  })

  app.get('/local-servers', async (c) => {
    const owner = await options.person(c)
    if (owner === null) return c.json({ error: 'sign in' }, 401)
    const servers = await store.localServers(owner)
    return servers.ok
      ? c.json({ localServers: servers.value })
      : c.json({ error: 'StorageUnavailable' }, 503)
  })

  app.put('/local-servers/:name', async (c) => {
    const owner = await options.person(c)
    if (owner === null) return c.json({ error: 'sign in' }, 401)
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
    const owner = await options.person(c)
    if (owner === null) return c.json({ error: 'sign in' }, 401)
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
