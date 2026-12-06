// The adapters of Cloudflare. The Worker serves the hub on D1 and forwards the agent endpoints to
// the Durable Object of the request's person, which holds that person's agents, conversations and
// streams in its own SQLite, and serves their sockets.

import type { ModelPort } from '@workers-intelligence-commons/harness'
import type { Hono } from 'hono'
import { defineWebSocketHelper, WSContext } from 'hono/ws'
import type { AuthMode } from '../auth/routes.ts'
import type { Embeddings, NotificationChannel } from '../agents/port.ts'
import { createConsents } from '../consent/consents.ts'
import type { Instance } from '../consent/port.ts'
import { createHub, type HubOptions } from '../hub.ts'
import { personToken } from '../people.ts'
import type { TokenPrices } from '../quotas/model.ts'
import { createSecrets } from '../secrets/secrets.ts'
import { rewrapDataKeysAtStart } from './secrets.ts'
import type { MasterKey } from '../secrets/port.ts'
import { assembleHub } from './assemble.ts'
import type { SqliteDatabase, SqliteSyncDatabase } from '../storage.ts'
import { inProcessWake } from '../sync/adapters/in-process/wake.ts'
import { sqliteAgentsStorage, sqlitePorts } from './sqlite.ts'
import type { AuthorizationSettings } from './authorization.ts'

export {
  durableObjectWake,
  receiveWake,
  type StreamObjects,
} from '../sync/adapters/durable-object/wake.ts'
export { inProcessWake } from '../sync/adapters/in-process/wake.ts'
export { personOfToken, personToken } from '../people.ts'

/** The socket of a Durable Object's WebSocket pair, as far as the hub uses it. */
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

export type PersonAgentsOptions = {
  /** The hub's database, D1, where the person's credentials, quotas and secrets are. */
  readonly hubDb: SqliteDatabase
  /** The Durable Object's own SQLite, already migrated. */
  readonly agentsDb: SqliteSyncDatabase
  readonly personId: string
  /** The same mode as the Worker's, so the object authenticates requests as the Worker did. */
  readonly auth: AuthMode
  /** The default model, which every agent calls. */
  readonly model: ModelPort
  /** Wake-ups an agent may take per day when it has no limit of its own. */
  readonly dailyWakes: number
  /** What tokens cost, in the unit the caps count. */
  readonly prices: TokenPrices
  readonly channels?: readonly NotificationChannel[]
  /** Lets agents search their history by meaning. */
  readonly embeddings?: Embeddings
  /** Encrypts the data keys of the secrets; absent, the hub keeps no secret. */
  readonly masterKey?: MasterKey
  /** Whether the hub is the official instance, with its texts. */
  readonly instance?: Instance
  /** The instance's first admins, the same as the Worker's. */
  readonly authorization?: AuthorizationSettings
  /** Messages a guest may send per day; the hub's default when absent. */
  readonly guestDailyMessages?: number
  readonly now: () => Date
  /** Keeps work going after a request answered: the object's `waitUntil`. */
  readonly background: (work: Promise<unknown>) => void
  /** Sets the object's alarm, or deletes it for `null`. */
  readonly setAlarm: (at: Date | null) => Promise<void>
}

/**
 * The agents of one person, as their Durable Object serves them: the API, the Hub MCP and the
 * webhook addresses, the streams' sockets, and the alarm that fires the agents' timers.
 */
export function personAgents(options: PersonAgentsOptions): {
  readonly fetch: (request: Request) => Promise<Response>
  readonly alarm: () => Promise<void>
} {
  const { now } = options
  const wake = inProcessWake()
  const ports = sqlitePorts(options.hubDb, options.authorization)
  const secrets = options.masterKey
    ? createSecrets({ store: ports.secrets, masterKey: options.masterKey, now })
    : null
  // A master key that changed leaves data keys under the older one until they are rewrapped;
  // the conditional rewrap lets several objects do it at once.
  if (secrets) options.background(rewrapDataKeysAtStart(secrets, (line) => console.error(line)))
  const hub = assembleHub({
    ports,
    agentsStorage: sqliteAgentsStorage(options.agentsDb),
    wake,
    upgradeWebSocket: durableObjectUpgradeWebSocket,
    auth: { mode: options.auth },
    now,
    defaultModel: options.model,
    quotas: { kind: 'caps', dailyWakes: options.dailyWakes, prices: options.prices },
    ...(options.channels ? { channels: options.channels } : {}),
    ...(options.embeddings ? { embeddings: options.embeddings } : {}),
    ...(secrets ? { secrets } : {}),
    ...(options.instance ? { consents: createConsents(ports.consent, options.instance) } : {}),
    // The Worker reads the person from the token, to send the webhook to this object.
    newToken: () => personToken(options.personId, newId().replaceAll('-', '')),
    background: options.background,
    ...(options.guestDailyMessages === undefined
      ? {}
      : { guestDailyMessages: options.guestDailyMessages }),
  })
  /** Fires what is due, then sets the alarm for the next timer. */
  const tick = async () => {
    const ticked = await hub.agents.tick()
    if (ticked.ok) await options.setAlarm(ticked.value)
  }
  return {
    async fetch(request) {
      const response = await hub.app.fetch(request)
      options.background(tick())
      return response
    },
    alarm: tick,
  }
}

/** The Worker's hub: everything on D1, and the agent endpoints forwarded to each person's object. */
export function cloudflareFront(
  options: Pick<HubOptions, 'auth' | 'now' | 'machines'> & {
    readonly db: SqliteDatabase
    readonly forward: (personId: string, request: Request) => Promise<Response>
    /** The instance's first admins, the same as the Durable Objects'. */
    readonly authorization?: AuthorizationSettings
  },
): Hono {
  return createHub({
    ports: sqlitePorts(options.db, options.authorization),
    auth: options.auth,
    now: options.now,
    ...(options.machines ? { machines: options.machines } : {}),
    people: { forward: options.forward },
  })
}
