// The adapters of Cloudflare. The Worker serves Wica on D1 and forwards the agent endpoints to
// the Durable Object of the request's person, which holds that person's agents, conversations and
// streams in its own SQLite, and serves their sockets. It forwards each machine's socket to the
// machine's own Durable Object, through which the Worker and the people's objects reach it.

import type { AccessServicesOptions, SharedThing } from '../authz/access-services.ts'
import type { SharedKind } from '../authz/port.ts'
import { platformFetch } from './fetch.ts'
import { ownerOfRoom, roomsApart } from './rooms-apart.ts'
import { agentsApart, answerNeighbour } from './neighbours.ts'
import { type TellRights, tellRights } from './told.ts'
import { partedRooms } from './parted-rooms.ts'
import { bringEarlierPermissions, once } from './earlier-permissions.ts'
import { endingShares, rightsOf } from '../authz/port.ts'
import { defaultSuite, type Suite, webSuites } from '../protocol/suites/index.ts'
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
import type { AccessEnded } from '../auth/ended.ts'
import type { Item } from '@workers-intelligence-commons/harness'
import type { Agents, Conversation, HandedConversation } from '../agents/port.ts'
import type { GuestsApart } from '../account/port.ts'
import { createConsents } from '../consent/consents.ts'
import type { Instance } from '../consent/port.ts'
import { createWica, type WicaOptions } from '../wica.ts'
import { personToken } from '../people.ts'
import { createSecrets } from '../secrets/secrets.ts'
import { notificationChannels } from './notifications.ts'
import { rewrapDataKeysAtStart } from './secrets.ts'
import type { MasterKey } from '../secrets/port.ts'
import type { InstanceModel } from '../models/port.ts'
import type { InstanceSettings } from '../settings/port.ts'
import { createInstanceSettings } from '../settings/settings.ts'
import { accessEndedOn } from './access.ts'
import { assembleWica, type FilesOptions } from './assemble.ts'
import { type InstancePlatform, liveInstance } from './instance.ts'
import { createFiles, UNSETTLED_MS } from '../files/files.ts'
import type { StorageUnavailable } from '../files/port.ts'
import type { Scripts } from '../scripts/port.ts'
import type { SqliteDatabase, SqliteSyncDatabase } from '../storage.ts'
import { inProcessWake } from '../sync/adapters/in-process/wake.ts'
import { sqliteAgentsStorage, sqlitePorts } from './sqlite.ts'
import { type ErasureFailure, forgetIdleGuests } from '../account/erasure.ts'
import { fail, ok, type Result } from '../result.ts'
import { issueSetupToken, type OrgFailure, setupTokenMessage } from '../orgs/port.ts'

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

/**
 * The path at which a person's object asks a guest's object for the guest's conversations with
 * their journals, as the guest signs in. Like `ERASE_OWNER_PATH`, the front never forwards it.
 */
export const HAND_OVER_PATH = '/.wica/hand-over'

/**
 * The path at which another person's object asks this one to look again at what is under way for its
 * person, whose rights changed (ADR 0082). The front never forwards it.
 */
export const RIGHTS_CHANGED_PATH = '/.wica/rights-changed'

/** Where another person's object asks what a thing they share is, by its kind and identifier. */
export const SHARED_THING_PATH = '/.wica/shared/'

/** The path at which the Worker asks a person's object to settle the files it holds (ADR 0072). */
export const TIDY_FILES_PATH = '/.wica/tidy-files'

/**
 * The path at which a person's object hears that one of their accesses ended, to close the streams
 * it had opened there.
 */
export const ACCESS_ENDED_PATH = '/.wica/access-ended'

/**
 * How many files one alarm moves to another place, since one run reaches at most 50 addresses on
 * Cloudflare's free plan and a file takes 4 between two S3 services, and how long until the next one.
 */
const FILES_MOVED_AT_ONCE = 10
const MOVE_AGAIN_MS = 10_000

/** How long after a failed tick the alarm tries again, as `tickForever` waits at most. */
const RETRY_FAILED_TICK_MS = 60_000

export type PersonAgentsOptions = {
  /** Wica's database, D1, where the person's credentials, quotas and secrets are. */
  readonly wicaDb: SqliteDatabase
  /** The Durable Object's own SQLite, already migrated. */
  readonly agentsDb: SqliteSyncDatabase
  readonly personId: string
  /** Where the files are kept (ADR 0072), the same as the Worker's. */
  readonly files: Omit<FilesOptions, 'person'>
  /** The same mode as the Worker's, so the object authenticates requests as the Worker did. */
  readonly auth: AuthMode
  /** A model the composition root brings, used while an administrator set none. */
  readonly model?: InstanceModel
  /** How emails leave, once an administrator set their address (ADR 0021); absent, none leaves. */
  readonly email?: InstancePlatform['email']
  /** Runs the scripts agents write to be woken (ADR 0076); absent, agents set no check. */
  readonly scripts?: Scripts
  /** Encrypts the data keys of the secrets; absent, Wica keeps no secret. */
  readonly masterKey?: MasterKey
  /** Whether Wica is the official instance, with its texts. */
  readonly instance?: Instance
  readonly now: () => Date
  /** Keeps work going after a request answered: the object's `waitUntil`. */
  readonly background: (work: Promise<unknown>) => void
  /** Resolves once everything written to the object's storage is on disk. */
  readonly written?: () => Promise<void>
  /** Sets the object's alarm, or deletes it for `null`. */
  readonly setAlarm: (at: Date | null) => Promise<void>
  /** The machines; absent, the person's agents have no Machines MCP. */
  readonly machines?: CloudflareMachines
  /**
   * Reaches another person's or guest's object, through which a guest who signs in brings their
   * conversations; absent, they stay with the guest.
   */
  readonly forward?: Forward
  /** Wica's public address, such as `https://wica.app`; absent, the origin each request names. */
  readonly publicAddress?: string
}

/** Sends a request to the object of a person or a guest. */
type Forward = (personId: string, request: Request) => Promise<Response>

/** Asks the object of `ownerId` to do what `path` names, through `forward`. */
async function ask(
  forward: Forward,
  ownerId: string,
  path: string,
): Promise<Response | { readonly cause: unknown }> {
  return forward(ownerId, new Request(`https://wica.invalid${path}`, { method: 'POST' })).catch(
    (cause: unknown) => ({ cause }),
  )
}

/** Closes what the ended accesses of a person had opened, in the object that serves their streams. */
export const accessEndedThrough =
  (forward: Forward): AccessEnded =>
  (personId) =>
    ask(forward, personId, ACCESS_ENDED_PATH)

/** Erases everything the object of `ownerId` holds. */
async function eraseOwnerApart(
  forward: Forward,
  ownerId: string,
): Promise<Result<void, { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }>> {
  const answer = await ask(forward, ownerId, ERASE_OWNER_PATH)
  if (answer instanceof Response && answer.ok) return ok(undefined)
  return fail({ _tag: 'StorageUnavailable', cause: answer })
}

/** How many objects one change of rights wakes: the others find it when they ask by themselves. */
const TOLD_MAX = 40

/** Tells the objects of the people named that their rights may have changed. */
const toldApart =
  (forward: Forward, self: string): TellRights =>
  async (people) => {
    const others = (people ?? []).filter((id) => id !== self).slice(0, TOLD_MAX)
    await Promise.all(others.map((id) => ask(forward, id, RIGHTS_CHANGED_PATH)))
  }

/** Asks the object of its owner what a room or a folder is, which only that object knows. */
const sharedApart =
  (forward: Forward, db: SqliteDatabase, self: string): AccessServicesOptions['thingOf'] =>
  async (kind, id) => {
    const owner = await ownerOfRoom(db, id)
    if (!owner.ok) return owner
    if (owner.value === null || owner.value === self) return ok(null)
    const path = `${SHARED_THING_PATH}${kind}/${encodeURIComponent(id)}`
    const answer = await ask(forward, owner.value, path)
    if (answer instanceof Response && answer.ok)
      return ok((await answer.json()) as SharedThing | null)
    return fail({ _tag: 'StorageUnavailable', cause: answer })
  }

/** A conversation as JSON carries it, its dates as text. */
type HandedJson = { readonly conversation: Record<string, unknown>; readonly items: Item[] }

const revived = ({ conversation, items }: HandedJson): HandedConversation => ({
  conversation: {
    ...(conversation as unknown as Conversation),
    createdAt: new Date(conversation['createdAt'] as string),
    deletedAt:
      conversation['deletedAt'] === null ? null : new Date(conversation['deletedAt'] as string),
  },
  items,
})

/**
 * Moves a guest's conversations from the guest's object into the person's: the guest's object
 * hands them over with their journals, the person's keeps them under the same identifiers, then
 * the guest's object erases its own. A move that stops half-way leaves the guest's conversations
 * where they were, and moving again finishes it.
 */
function guestsApartThrough(
  forward: Forward,
  agents: () => Pick<Agents, 'receiveGuestConversations'>,
): GuestsApart {
  return {
    async take(personId, guestOwner) {
      const handed = await ask(forward, guestOwner, HAND_OVER_PATH)
      if (!(handed instanceof Response) || !handed.ok)
        return fail({
          _tag: 'StorageUnavailable',
          cause: 'cause' in handed ? handed.cause : handed.status,
        })
      const body = (await handed.json()) as { conversations: HandedJson[] }
      const kept = await agents().receiveGuestConversations(
        personId,
        body.conversations.map(revived),
      )
      if (!kept.ok || kept.value === 0) return kept
      const erased = await ask(forward, guestOwner, ERASE_OWNER_PATH)
      if (!(erased instanceof Response) || !erased.ok)
        return fail({
          _tag: 'StorageUnavailable',
          cause: 'cause' in erased ? erased.cause : erased.status,
        })
      return kept
    },
  }
}

/** The address a request came from, which Cloudflare writes over anything the request said. */
const cloudflareAddress = (request: Request) => request.headers.get('cf-connecting-ip') ?? undefined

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
  const endedHere = () => accessEndedOn(wake)(options.personId)
  const endedOf = options.forward ? accessEndedThrough(options.forward) : null
  const ports = sqlitePorts(
    options.wicaDb,
    { guestDailyMessages: () => settings.current().limits.guestDailyMessages },
    // An administrator's object may end the access of someone else, whose streams are elsewhere.
    async (personId) => (personId === options.personId ? endedHere() : endedOf?.(personId)),
  )
  const secrets = options.masterKey
    ? createSecrets({ store: ports.secrets, masterKey: options.masterKey, now })
    : null
  const settings = createInstanceSettings({ store: ports.settings, secrets, now })
  // A master key that changed leaves data keys under the older one until they are rewrapped;
  // the conditional rewrap lets several objects do it at once.
  if (secrets) options.background(rewrapDataKeysAtStart(secrets, (line) => console.error(line)))
  const parted = partedRooms(options.wicaDb, options.agentsDb, options.personId)
  /**
   * Both databases name the person and their rooms before anything is written, and what an earlier
   * Wica kept of permissions with the conversations is in the common one before anything is read.
   */
  const meet = once(async () => {
    const met = await parted.meet()
    if (!met.ok) return met
    return bringEarlierPermissions({
      common: options.wicaDb,
      own: options.agentsDb,
      rights: rightsOf(ports.authorization, ports.orgs),
      now,
    })
  })
  const wica = assembleWica({
    ports,
    // Cloudflare runs one object of a person at a time.
    place: `object:${options.personId}`,
    agentsStorage: (changed) =>
      parted.storage(sqliteAgentsStorage(options.agentsDb, true)(changed)),
    // The records are in D1 with everyone's. A guest's conversation keeps its identifier as it
    // moves to a person, so the guest's object must not remove the files that moved with it.
    files: { ...options.files, person: options.personId },
    wake,
    upgradeWebSocket: durableObjectUpgradeWebSocket,
    auth: { mode: options.auth },
    now,
    settings,
    ...(options.model ? { defaultModel: options.model } : {}),
    instance: {
      several: true,
      movedAtOnce: FILES_MOVED_AT_ONCE,
      ...(options.email ? { email: options.email } : {}),
    },
    quotas: { kind: 'caps' },
    channels: (email) =>
      notificationChannels({ now, email, secrets, address: options.publicAddress }),
    ...(secrets ? { secrets } : {}),
    ...(options.scripts ? { scripts: options.scripts } : {}),
    // A check that ran or was set moves the alarm, and so does a notification that waits.
    scheduled: () => options.background(tick()),
    // Cloudflare ends the object when a script computes for too long, so the alarm that takes the
    // run up again, and the run itself, are on disk before it starts: else it would start over
    // without end.
    begins: async () => {
      await tick()
      await options.written?.()
    },
    ...(options.instance ? { consents: createConsents(ports.consent, options.instance) } : {}),
    // The Worker reads the person from the token, to send the webhook to this object.
    newToken: () => personToken(options.personId, newId().replaceAll('-', '')),
    background: options.background,
    // Each guest's conversations live in the guest's own object, from which a guest who signs in
    // brings them.
    ...(options.forward
      ? {
          elsewhere: agentsApart({
            db: options.wicaDb,
            person: options.personId,
            forward: options.forward,
            soon: () => options.setAlarm(now()),
          }),
          tellElsewhere: toldApart(options.forward, options.personId),
          sharedElsewhere: sharedApart(options.forward, options.wicaDb, options.personId),
          guestsApart: guestsApartThrough(options.forward, () => wica.agents),
          eraseConversations: (ownerId: string) =>
            ownerId === options.personId
              ? wica.agents.eraseOwner(ownerId)
              : eraseOwnerApart(options.forward as Forward, ownerId),
        }
      : {}),
    clientAddress: cloudflareAddress,
    ...(options.publicAddress ? { ownAddress: () => options.publicAddress as string } : {}),
    // The agents reach the person's machines through each machine's object.
    ...(options.machines
      ? {
          machines: {
            links: cloudflareMachineLinks(options.wicaDb, options.machines.objects),
            routes: cloudflareMachineRoutes(options.machines),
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
    const ticked = (await meet()).ok ? await wica.agents.tick() : null
    const next = ticked?.ok ? ticked.value : after(RETRY_FAILED_TICK_MS)
    await options.setAlarm(next)
    return next
  }
  const after = (ms: number) => new Date(now().getTime() + ms)
  /** A tick, then what is left of a change of the files' place, a few files from alarm to alarm. */
  const tickAndMove = async () => {
    const next = await tick()
    const moved = await wica.moveFiles()
    if (moved.ok && !moved.value) return
    const again = after(moved.ok ? MOVE_AGAIN_MS : RETRY_FAILED_TICK_MS)
    if (next === null || again < next) await options.setAlarm(again)
  }
  return {
    async fetch(request) {
      if (!(await meet()).ok) return new Response(null, { status: 503 })
      const path = new URL(request.url).pathname
      if (request.method === 'POST' && path === ERASE_OWNER_PATH) {
        const erased = await wica.agents.eraseOwner(options.personId)
        await options.setAlarm(null)
        return new Response(null, { status: erased.ok ? 204 : 503 })
      }
      if (request.method === 'POST' && path === ACCESS_ENDED_PATH) {
        await endedHere()
        return new Response(null, { status: 204 })
      }
      if (request.method === 'POST' && path === HAND_OVER_PATH) {
        const handed = await wica.agents.handOverGuestConversations(options.personId)
        return handed.ok
          ? Response.json({ conversations: handed.value })
          : new Response(null, { status: 503 })
      }
      if (request.method === 'POST' && path === RIGHTS_CHANGED_PATH) {
        await tellRights(wake)([options.personId])
        return new Response(null, { status: 204 })
      }
      if (request.method === 'POST' && path.startsWith(SHARED_THING_PATH)) {
        const [kind = '', id = ''] = path.slice(SHARED_THING_PATH.length).split('/')
        const found = await wica.sharedThing(kind as SharedKind, decodeURIComponent(id))
        return found.ok ? Response.json(found.value) : new Response(null, { status: 503 })
      }
      if (request.method === 'POST' && path === TIDY_FILES_PATH)
        return new Response(null, { status: (await wica.tidyFiles()).ok ? 204 : 503 })
      const answered = await answerNeighbour(request, wica.neighbour)
      if (answered !== null) return answered
      const response = await wica.app.fetch(request)
      options.background(tickAndMove())
      return response
    },
    alarm: tickAndMove,
  }
}

/**
 * Forgets the guests idle for 30 days (ADR 0029), from the Worker's cron trigger: each guest's
 * conversations live in the guest's own object, which `forward` reaches.
 */
export function forgetIdleGuestsOnCloudflare(options: {
  readonly db: SqliteDatabase
  readonly forward: Forward
  readonly now: () => Date
}): Promise<Result<number, ErasureFailure>> {
  const { auth } = sqlitePorts(options.db)
  return forgetIdleGuests({
    guests: auth.guests,
    people: auth.people,
    now: options.now,
    eraseConversations: (ownerId) => eraseOwnerApart(options.forward, ownerId),
  })
}

/**
 * Finishes what stopped half-way in the files, and has each person's object settle those that have
 * waited for a day, from the Worker's cron trigger (ADR 0072): only that object reads the journals
 * that name them.
 */
export async function tidyFilesOnCloudflare(options: {
  readonly db: SqliteDatabase
  readonly settings: InstanceSettings
  readonly files: Omit<FilesOptions, 'person'>
  readonly forward: Forward
  readonly now: () => Date
}): Promise<Result<void, StorageUnavailable>> {
  const records = sqlitePorts(options.db).files
  const { now, settings } = options
  await settings.refresh()
  const { places, moves } = liveInstance({
    settings,
    platform: { here: options.files.objects, several: true, movedAtOnce: FILES_MOVED_AT_ONCE },
    records,
    now,
    fetch: platformFetch,
    background: () => undefined,
  })
  let outcome = await createFiles({
    places,
    records,
    now,
    maxBytes: () => settings.current().limits.fileMaxMb * 1_000_000,
  }).clear()
  // The people's objects move the files while they are awake, and this one when none is.
  const moved = await moves.step()
  if (!moved.ok) outcome = moved
  const before = new Date(now().getTime() - UNSETTLED_MS)
  const people = new Set<string>()
  for (let after: string | undefined = ''; after !== undefined;) {
    const page = await records.due({ states: ['waiting'], before, after, limit: 100 })
    if (!page.ok) return page
    for (const { person } of page.value) if (person !== null) people.add(person)
    after = page.value.at(-1)?.id
  }
  for (const person of people) {
    const answer = await ask(options.forward, person, TIDY_FILES_PATH)
    if (!(answer instanceof Response) || !answer.ok)
      outcome = fail({ _tag: 'StorageUnavailable', cause: answer })
  }
  return outcome
}

/**
 * Issues a new setup token while this Wica has no administrator (ADR 0040), from the Worker's
 * cron trigger, which prints it: each one replaces the last, so the latest in the logs works.
 */
export function issueSetupTokenOnCloudflare(options: {
  readonly db: SqliteDatabase
  readonly now: () => Date
}): Promise<Result<string | null, OrgFailure>> {
  return issueSetupToken(sqlitePorts(options.db).orgs, options.now())
}

export { setupTokenMessage }

/** The suites of machine keys a Worker runs: those of WebCrypto. */
const machineSuites: readonly Suite[] = webSuites

/** The suite new machine keys use (ADR 0012). */
const machineSuite: Suite = defaultSuite

/** The machines on Cloudflare: each machine's socket lives in the machine's own Durable Object. */
export type CloudflareMachines = {
  readonly objects: MachineObjects
}

/** Wica's way to every machine: through its object, or over HTTP for an endpoint. */
export const cloudflareMachineLinks = (db: SqliteDatabase, objects: MachineObjects): MachineLinks =>
  withEndpointLinks(sqlitePorts(db).machines, durableObjectLinks(objects))

/** What the machine endpoints need on Cloudflare, the same in the Worker and the people's objects. */
const cloudflareMachineRoutes = (machines: CloudflareMachines) => ({
  sockets: {
    kind: 'forward' as const,
    forward: (machineId: string, request: Request) =>
      machines.objects.get(machineId).fetch(request),
  },
  suites: machineSuites,
  suite: machineSuite,
  // A Worker reaches only public addresses, so an endpoint needs a certificate.
  endpoints: { allow: (url: URL) => url.protocol === 'https:' },
})

/**
 * Wica in the Worker: everything on D1, the agent endpoints forwarded to each person's object, and
 * each machine's socket forwarded to the machine's object, which the address names.
 */
export function cloudflareFront(
  options: Pick<WicaOptions, 'auth' | 'now' | 'interfaceAddress'> & {
    readonly db: SqliteDatabase
    readonly forward: Forward
    /** The settings of the instance, which the way in reads too. */
    readonly settings: InstanceSettings
    readonly machines?: CloudflareMachines
  },
): Hono {
  const machines = options.machines
  const ports = sqlitePorts(
    options.db,
    { guestDailyMessages: () => options.settings.current().limits.guestDailyMessages },
    accessEndedThrough(options.forward),
  )
  return createWica({
    ports: endingShares(ports),
    refreshed: () => options.settings.refresh(),
    scim: () => options.settings.current().scim,
    auth: options.auth,
    now: options.now,
    clientAddress: cloudflareAddress,
    ...(machines
      ? {
          machines: {
            links: cloudflareMachineLinks(options.db, machines.objects),
            ...cloudflareMachineRoutes(machines),
          },
        }
      : {}),
    people: { forward: options.forward, holders: roomsApart(options.db, ports).holders },
    ...(options.interfaceAddress ? { interfaceAddress: options.interfaceAddress } : {}),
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
      suite: machineSuite,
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

/** The settings of the instance on D1, for the Worker, which reads them for its way in. */
export function cloudflareSettings(options: {
  readonly db: SqliteDatabase
  readonly masterKey: MasterKey
  readonly now: () => Date
}): InstanceSettings {
  const { now, masterKey } = options
  const ports = sqlitePorts(options.db)
  const secrets = createSecrets({ store: ports.secrets, masterKey, now })
  return createInstanceSettings({ store: ports.settings, secrets, now })
}
