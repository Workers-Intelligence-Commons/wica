import { createVoice } from '../../src/voice/voice.ts'
import { createPaying } from '../../src/banks/paying.ts'
// A real server in single-person mode on a local port: SQLite storage, Bun's WebSocket, the agents
// with a scripted model. Nothing here reaches outside this computer.

import { uncounted } from './uncounted.ts'
import type { ModelPort, ToolsPort } from '@workers-intelligence-commons/harness'
import { type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { agentsRuntime, createConsents, createWica } from '../../src/index.ts'
import { knownTo } from '../../src/agents/shown.ts'
import type { Instance } from '../../src/consent/port.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { accessEndedOn } from '../../src/platform/access.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { createFiles } from '../../src/files/files.ts'
import { ok } from '../../src/result.ts'
import { ofOthers } from '../../src/skills/skills.ts'
import { memoryFiles } from './memory-files.ts'
import { databases } from '../storage.ts'
import type { Authorization } from '../../src/authz/port.ts'
import { defaultSuite } from '../../src/protocol/suites/index.ts'
import { inProcessLinks } from '../../src/platform/process.ts'
import { emailChannel } from '../../src/platform/notifications.ts'
import type { Email } from '../../src/email/port.ts'
import { createModelAccess, type ModelAccessOptions } from '../../src/models/access.ts'
import { offeredProviders } from '../../src/platform/providers.ts'
import type { ProviderWay } from '../../src/settings/port.ts'
import { waysOn } from './settings.ts'
import { withGrants } from '../../src/grants/given.ts'
import { decidingOf } from '../../src/services.ts'

export const LAUNCH_TOKEN = 'launch-token-for-tests'

const realNow = () => new Date()

export type RunningWica = Awaited<ReturnType<typeof startSinglePersonWica>>

/** A master key for tests: 32 bytes in base64. */
const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))

export type WicaExtras = {
  /** The tools every agent has, besides Wica's own. */
  readonly tools?: ToolsPort
  /** Wica keeps the person's secrets under a test master key. */
  readonly secrets?: boolean
  /** Wica is this instance, which decides whether it asks for the association's texts. */
  readonly instance?: Instance
  /** How often an open stream checks its reader's rights again. */
  readonly rightsRecheckMs?: number
  /** Wraps Wica's authorization, for instance to record what it is asked. */
  readonly authorization?: (real: Authorization) => Authorization
  /** Messages a guest may send per day. */
  readonly guestDailyMessages?: number
  /** Wica serves the machine endpoints, with Wica's own check of who manages machines. */
  readonly machines?: boolean
  /**
   * Wica sends email notifications through this outbox, which keeps every email, so that an
   * address waits for its confirmation; absent, an email channel that sends nothing and asks none.
   */
  readonly outbox?: Email[]
  /**
   * The providers of models people connect, reached through `fetch`, with the ways `ways` turns
   * on, and model servers behind a machine through `machineFetch`; none when absent.
   */
  readonly models?: {
    readonly fetch: typeof fetch
    readonly ways?: readonly ProviderWay[]
    readonly machineFetch?: ModelAccessOptions['machineFetch']
  }
  /** Wica's clock; the real one when absent. */
  readonly now?: () => Date
  /** The interface's address, when it lives elsewhere than the root of Wica's own origin (ADR 0041). */
  readonly interfaceAddress?: string
  /** Wica's own origin as a deployment sets it; absent, the request's. */
  readonly ownAddress?: string
}

/** Machine endpoints over links in this process, without a check of their own on the person. */
function machinesOptions() {
  const links = inProcessLinks()
  return {
    links,
    sockets: {
      kind: 'here' as const,
      host: links,
      suites: [defaultSuite],
      suite: defaultSuite,
      upgradeWebSocket,
      tasksGone: () => undefined,
    },
    suites: [defaultSuite],
    suite: defaultSuite,
    endpoints: { allow: (url: URL) => url.protocol === 'https:' },
  }
}

export async function startSinglePersonWica(script: Script | ModelPort, extras: WicaExtras = {}) {
  const now = extras.now ?? realNow
  const { db, close } = await databases.sqlite()
  const wake = inProcessWake()
  let ids = 0
  const pending = new Set<Promise<unknown>>()
  const { guestDailyMessages } = extras
  const stored = sqlitePorts(
    db,
    guestDailyMessages === undefined ? {} : { guestDailyMessages: () => guestDailyMessages },
    accessEndedOn(wake),
  )
  const ports = extras.authorization
    ? { ...stored, authorization: extras.authorization(stored.authorization) }
    : stored
  const secrets = extras.secrets
    ? createSecrets({
        store: ports.secrets,
        masterKey: environmentMasterKey({ current: MASTER_KEY }),
        now,
      })
    : null
  const store = memoryFiles()
  const files = createFiles({ ...store, records: ports.files, now })
  const runtime = agentsRuntime({
    files,
    languageOf: async () => 'en' as const,
    personName: async (personId) => personId,
    skillsOfOthers: ofOthers(ports.skills),
    usernames: async () => new Map(),
    managed: async () => new Set<string>(),
    apart: async () => false,
    sharedRooms: async () => ok(new Set<string>()),
    authorization: ports.authorization,
    knownTo: knownTo({
      secrets: secrets ?? undefined,
      orgs: ports.orgs,
      authorization: ports.authorization,
    }),
    permissions: decidingOf(ports),
    answers: ports.permissions,
    storage: (changed) => {
      const storage = sqliteAgentsStorage(db)(changed)
      return { ...storage, store: withGrants(storage.store, ports.grants) }
    },
    wake,
    model: () => (typeof script === 'function' ? scriptedModel(script) : script),
    toolSources: () => (extras.tools ? [extras.tools] : []),
    // An email channel that sends nothing, so that the person can choose email.
    // A notification goes at once, so that a test need not wait for the moment it is given.
    notifyAfterMs: 0,
    channels: () => [
      extras.outbox
        ? emailChannel({
            sender: {
              send: async (email) => {
                extras.outbox?.push(email)
                return ok(undefined)
              },
              check: async () => ok(undefined),
            },
          })
        : { channel: 'email', send: async () => ok(undefined) },
    ],
    // A single-person instance has no quota (ADR 0003).
    quotas: {
      takeWake: async () => ok(0),
      setCap: async () => ok(undefined),
      setWakeLimit: async () => ok(undefined),
    },
    now,
    newId: () => `id${++ids}`,
    newToken: () => `token${++ids}`,
    holder: 'test',
    ...(extras.rightsRecheckMs === undefined
      ? {}
      : { sync: { rightsRecheckMs: extras.rightsRecheckMs } }),
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  const models = createModelAccess({
    meter: uncounted,
    store: ports.models,
    authorization: ports.authorization,
    providers: () =>
      extras.models
        ? offeredProviders({
            setting: waysOn(extras.models.ways),
            fetch: extras.models.fetch,
            now,
          })
        : [],
    ...(extras.models ? { fetch: extras.models.fetch } : {}),
    ...(extras.models?.machineFetch ? { machineFetch: extras.models.machineFetch } : {}),
    now,
    newId: () => `sign-in${++ids}`,
    // A sign-in looks for the person's answer often, so a test does not wait.
    sleep: (ms) => Bun.sleep(Math.min(ms, 5)),
    ...(secrets ? { secrets } : {}),
  })
  const machines = extras.machines ? machinesOptions() : null
  const wica = createWica({
    ports,
    ...(secrets ? { secrets } : {}),
    ...(extras.instance ? { consents: createConsents(ports.consent, extras.instance) } : {}),
    auth: { mode: { kind: 'single-person', launchToken: LAUNCH_TOKEN, name: 'Ada' } },
    ...(machines ? { machines } : {}),
    ...(extras.interfaceAddress ? { interfaceAddress: extras.interfaceAddress } : {}),
    ...(extras.ownAddress ? { ownAddress: () => extras.ownAddress as string } : {}),
    now,
    agents: {
      agents: runtime.agents,
      accessChanged: runtime.accessChanged,
      files,
      shelf: runtime.shelf,
      said: runtime.said,
      newId: () => `request${++ids}`,
      log: runtime.log,
      sockets: { server: runtime.server, upgradeWebSocket },
      models,
      // No provider of voices is in this Wica.
      voice: createVoice({
        providers: [],
        keyOf: models.keyOf,
        ledger: { take: () => Promise.reject(new Error('no voice')), store: ports.spending },
        spentFor: () => Promise.reject(new Error('no voice')),
        bankSpent: async () => undefined,
        whileAllowed: () => Promise.reject(new Error('no voice')),
      }),
      paying: createPaying({
        banks: ports.banks,
        access: ports.access,
        contacts: ports.contacts,
        orgs: ports.orgs,
        authorization: ports.authorization,
        hasModel: async () => ok(true),
      }),
      tell: async () => undefined,
      alone: true,
    },
  })
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', websocket, fetch: wica.fetch })
  const url = `http://127.0.0.1:${server.port}`

  /** Opens the interface as the command line does, and returns the session's cookie. */
  async function launch(): Promise<string> {
    const response = await fetch(`${url}/auth/launch?token=${LAUNCH_TOKEN}`, {
      redirect: 'manual',
    })
    const cookie = response.headers.getSetCookie()[0]?.split(';')[0]
    if (response.status !== 303 || cookie === undefined) throw new Error('the launch failed')
    return cookie
  }

  return {
    url,
    launch,
    runtime,
    /** The files, and the store of their bytes. */
    files,
    store,
    /** Wica's secrets, when it keeps them. */
    secrets,
    /** Wica's HTTP server, whose routes a test walks. */
    app: wica,
    ports,
    /** The machines connected to this Wica, when it serves them. */
    machineLinks: machines?.links ?? null,
    /** Waits until no background work of the agents is left. */
    async settle() {
      while (pending.size > 0) await Promise.all(pending)
    },
    async stop() {
      await server.stop(true)
      await close()
    },
  }
}
