// The adapters of Cloudflare. The Worker serves Wica on D1 and forwards the agent endpoints to
// the Durable Object of the request's person, which holds that person's agents, conversations and
// streams in its own SQLite, and serves their sockets. It forwards each machine's socket to the
// machine's own Durable Object, through which the Worker and the people's objects reach it.

import type { InstanceModel } from '../models/port.ts'
import { type Suite, webSuites } from '@workers-intelligence-commons/wica-machine/suites'
import { Hono } from 'hono'
import { defineWebSocketHelper, WSContext } from 'hono/ws'
import {
  durableObjectLinks,
  isLinkRequest,
  type MachineObjects,
  receiveLinkRequest,
} from '../machines/adapters/durable-object/links.ts'
import { inProcessLinks } from '../machines/adapters/in-process/links.ts'
import type { MachineLinks } from '../machines/port.ts'
import { machineSocketRoutes } from '../machines/routes.ts'
import { withEndpointLinks } from './links.ts'
import type { AuthMode } from '../auth/routes.ts'
import type { Embeddings, NotificationChannel } from '../agents/port.ts'
import { createConsents } from '../consent/consents.ts'
import type { Instance } from '../consent/port.ts'
import { createWica, type WicaOptions } from '../wica.ts'
import { personToken } from '../people.ts'
import type { TokenPrices } from '../quotas/model.ts'
import { createSecrets } from '../secrets/secrets.ts'
import { rewrapDataKeysAtStart } from './secrets.ts'
import type { MasterKey } from '../secrets/port.ts'
import { assembleWica } from './assemble.ts'
import type { SqliteDatabase, SqliteSyncDatabase } from '../storage.ts'
import { inProcessWake } from '../sync/adapters/in-process/wake.ts'
import { sqliteAgentsStorage, sqlitePorts } from './sqlite.ts'
import { type ErasureFailure, forgetIdleGuests } from '../account/erasure.ts'
import { fail, ok, type Result } from '../result.ts'
import type { AuthorizationSettings } from './authorization.ts'

export {
  durableObjectWake,
  receiveWake,
  type StreamObjects,
} from '../sync/adapters/durable-object/wake.ts'
export {
  durableObjectLinks,
  type MachineObjects,
} from '../machines/adapters/durable-object/links.ts'
export { inProcessWake } from '../sync/adapters/in-process/wake.ts'
export { personOfToken, personToken } from '../people.ts'

/** The socket of a Durable Object's WebSocket pair, as far as Wica uses it. */
type ServerSocket = {
  accept(): void
  send(data: string | ArrayBuffer): void
  close(code?: number, reason?: string): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  addEventListener(type: 'close' | 'error', listener: (event: Event) => void): void
  readonly readyState: number
  readonly protocol: string
}

/**
 * Hono's WebSocket helper inside a Durable Object. Unlike Hono's own Cloudflare helper, it calls
 * `onOpen`, once the socket is accepted, which the streams' server needs to greet a reader.
 */
export const durableObjectUpgradeWebSocket = defineWebSocketHelper(async (c, events) => {
  if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') return
  const Pair = (globalThis as { WebSocketPair?: new () => Record<0 | 1, ServerSocket> })
    .WebSocketPair
  if (!Pair) return new Response('WebSockets are not available here', { status: 426 })
  const pair = new Pair()
  const client = pair[0]
  const server = pair[1]
  const context = new WSContext({
    send: (source) => server.send(typeof source === 'string' ? source : (source as ArrayBuffer)),
    close: (code, reason) => server.close(code, reason),
    raw: server,
    get readyState() {
      return server.readyState as 0 | 1 | 2 | 3
    },
    get protocol() {
      return server.protocol
    },
    url: null,
  })
  server.addEventListener('message', (event) => events.onMessage?.(event, context))
  server.addEventListener('close', (event) => events.onClose?.(event as CloseEvent, context))
  server.addEventListener('error', (event) => events.onError?.(event, context))
  server.accept()
  events.onOpen?.(new Event('open'), context)
  return new Response(null, { status: 101, webSocket: client } as ResponseInit)
})

const newId = () => crypto.randomUUID()

/**
 * The path at which the Worker asks a person's object to erase everything it holds, as when a
 * guest is forgotten. The front forwards no request outside the paths of the agents, so no one
 * else reaches it.
 */
export const ERASE_OWNER_PATH = '/.wica/erase-owner'

/** How long after a failed tick the alarm tries again, as `tickForever` waits at most. */
const RETRY_FAILED_TICK_MS = 60_000

export type PersonAgentsOptions = {
  /** Wica's database, D1, where the person's credentials, quotas and secrets are. */
  readonly wicaDb: SqliteDatabase
  /** The Durable Object's own SQLite, already migrated. */
  readonly agentsDb: SqliteSyncDatabase
  readonly personId: string
  /** The same mode as the Worker's, so the object authenticates requests as the Worker did. */
  readonly auth: AuthMode
  /** The model of every agent that names none; absent, such an agent calls the Test provider. */
  readonly model?: InstanceModel
  /** Wake-ups an agent may take per day when it has no limit of its own. */
  readonly dailyWakes: number
  /** What tokens cost, in the unit the caps count. */
  readonly prices: TokenPrices
  readonly channels?: readonly NotificationChannel[]
  /** Lets agents search their history by meaning. */
  readonly embeddings?: Embeddings
  /** Encrypts the data keys of the secrets; absent, Wica keeps no secret. */
  readonly masterKey?: MasterKey
  /** Whether Wica is the official instance, with its texts. */
  readonly instance?: Instance
  /** The instance's first admins, the same as the Worker's. */
  readonly authorization?: AuthorizationSettings
  /** Messages a guest may send per day; Wica's default when absent. */
  readonly guestDailyMessages?: number
  readonly now: () => Date
  /** Keeps work going after a request answered: the object's `waitUntil`. */
  readonly background: (work: Promise<unknown>) => void
  /** Sets the object's alarm, or deletes it for `null`. */
  readonly setAlarm: (at: Date | null) => Promise<void>
  /** The machines' objects; absent, the person's agents have no Machines MCP. */
  readonly machines?: MachineObjects
}

/**
 * The agents of one person, as their Durable Object serves them: the API, the Wica MCP and the
 * webhook addresses, the streams' sockets, and the alarm that fires the agents' timers.
 */
export function personAgents(options: PersonAgentsOptions): {
  readonly fetch: (request: Request) => Promise<Response>
  readonly alarm: () => Promise<void>
} {
  const { now } = options
  const wake = inProcessWake()
  const ports = sqlitePorts(options.wicaDb, options.authorization)
  const secrets = options.masterKey
    ? createSecrets({ store: ports.secrets, masterKey: options.masterKey, now })
    : null
  // A master key that changed leaves data keys under the older one until they are rewrapped;
  // the conditional rewrap lets several objects do it at once.
  if (secrets) options.background(rewrapDataKeysAtStart(secrets, (line) => console.error(line)))
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(options.agentsDb),
    wake,
    upgradeWebSocket: durableObjectUpgradeWebSocket,
    auth: { mode: options.auth },
    now,
    ...(options.model ? { defaultModel: options.model } : {}),
    quotas: { kind: 'caps', dailyWakes: options.dailyWakes, prices: options.prices },
    ...(options.channels ? { channels: options.channels } : {}),
    ...(options.embeddings ? { embeddings: options.embeddings } : {}),
    ...(secrets ? { secrets } : {}),
    ...(options.instance ? { consents: createConsents(ports.consent, options.instance) } : {}),
    // The Worker reads the person from the token, to send the webhook to this object.
    newToken: () => personToken(options.personId, newId().replaceAll('-', '')),
    background: options.background,
    // Each guest's conversations live in the guest's own object.
    guestsApart: true,
    // Cloudflare names the address a request came from.
    clientAddress: (request) => request.headers.get('cf-connecting-ip') ?? undefined,
    ...(options.guestDailyMessages === undefined
      ? {}
      : { guestDailyMessages: options.guestDailyMessages }),
    // The agents reach the person's machines through each machine's object.
    ...(options.machines
      ? {
          machines: {
            links: cloudflareMachineLinks(options.wicaDb, options.machines),
            owner: options.personId,
          },
        }
      : {}),
  })
  /**
   * Fires what is due, then sets the alarm for the next timer. A tick that failed sets the alarm a
   * minute later, since an alarm handler that returns is not retried and no alarm would follow.
   */
  const tick = async () => {
    const ticked = await wica.agents.tick()
    await options.setAlarm(
      ticked.ok ? ticked.value : new Date(now().getTime() + RETRY_FAILED_TICK_MS),
    )
  }
  return {
    async fetch(request) {
      if (request.method === 'POST' && new URL(request.url).pathname === ERASE_OWNER_PATH) {
        const erased = await wica.agents.eraseOwner(options.personId)
        await options.setAlarm(null)
        return new Response(null, { status: erased.ok ? 204 : 503 })
      }
      const response = await wica.app.fetch(request)
      options.background(tick())
      return response
    },
    alarm: tick,
  }
}

/**
 * Forgets the guests idle for 30 days (ADR 0029), from the Worker's cron trigger: each guest's
 * conversations live in the guest's own object, which `forward` reaches.
 */
export function forgetIdleGuestsOnCloudflare(options: {
  readonly db: SqliteDatabase
  readonly forward: (personId: string, request: Request) => Promise<Response>
  readonly now: () => Date
}): Promise<Result<number, ErasureFailure>> {
  return forgetIdleGuests({
    guests: sqlitePorts(options.db).auth.guests,
    now: options.now,
    async eraseConversations(ownerId) {
      const answer = await options
        .forward(
          ownerId,
          new Request(`https://wica.invalid${ERASE_OWNER_PATH}`, { method: 'POST' }),
        )
        .catch((cause: unknown) => cause)
      if (answer instanceof Response && answer.ok) return ok(undefined)
      return fail({ _tag: 'StorageUnavailable', cause: answer })
    },
  })
}

/** The suites of machine keys a Worker runs: those of WebCrypto. */
export const machineSuites: readonly Suite[] = webSuites

/** The machines on Cloudflare: each machine's socket lives in the machine's own Durable Object. */
export type CloudflareMachines = {
  readonly objects: MachineObjects
  /** The suite new keys use, chosen by a setting of Wica. */
  readonly suite: Suite
}

/** Wica's way to every machine: through its object, or over HTTP for an endpoint. */
export const cloudflareMachineLinks = (db: SqliteDatabase, objects: MachineObjects): MachineLinks =>
  withEndpointLinks(sqlitePorts(db).machines, durableObjectLinks(objects))

/**
 * Wica in the Worker: everything on D1, the agent endpoints forwarded to each person's object, and
 * each machine's socket forwarded to the machine's object, which the address names.
 */
export function cloudflareFront(
  options: Pick<WicaOptions, 'auth' | 'now' | 'embedOrigins' | 'guestDailyMessages'> & {
    readonly db: SqliteDatabase
    readonly forward: (personId: string, request: Request) => Promise<Response>
    /** The instance's first admins, the same as the Durable Objects'. */
    readonly authorization?: AuthorizationSettings
    readonly machines?: CloudflareMachines
  },
): Hono {
  const machines = options.machines
  return createWica({
    ports: sqlitePorts(options.db, options.authorization),
    auth: options.auth,
    now: options.now,
    ...(machines
      ? {
          machines: {
            links: cloudflareMachineLinks(options.db, machines.objects),
            sockets: {
              kind: 'forward',
              forward: (machineId, request) => machines.objects.get(machineId).fetch(request),
            },
            suites: machineSuites,
            suite: machines.suite,
            // A Worker reaches only public addresses, so an endpoint needs a certificate.
            endpoints: { allow: (url) => url.protocol === 'https:' },
          },
        }
      : {}),
    people: { forward: options.forward },
    // The Worker answers other sites; the objects behind it receive their requests as guests'.
    ...(options.embedOrigins ? { embedOrigins: options.embedOrigins } : {}),
    ...(options.guestDailyMessages === undefined
      ? {}
      : { guestDailyMessages: options.guestDailyMessages }),
  })
}

/**
 * The Durable Object of one machine: it holds the machine's socket, which the Worker forwards to
 * it at `/machines/connect/:machineId`, and answers the links of the Worker and of the people's
 * objects.
 */
export function machineObject(options: {
  /** Wica's database, D1, where the machine's key and its owner's Local servers are. */
  readonly db: SqliteDatabase
  readonly suite: Suite
  readonly now: () => Date
  readonly heartbeatMs?: number
}): { readonly fetch: (request: Request) => Promise<Response> } {
  const local = inProcessLinks()
  const sockets = new Hono().route(
    '/machines',
    machineSocketRoutes({
      store: sqlitePorts(options.db).machines,
      host: local,
      suites: machineSuites,
      suite: options.suite,
      upgradeWebSocket: durableObjectUpgradeWebSocket,
      now: options.now,
      ...(options.heartbeatMs === undefined ? {} : { heartbeatMs: options.heartbeatMs }),
    }),
  )
  return {
    fetch: async (request) =>
      isLinkRequest(request) ? receiveLinkRequest(request, local) : sockets.fetch(request),
  }
}
