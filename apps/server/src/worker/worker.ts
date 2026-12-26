import type {
  D1Database,
  DurableObjectNamespace,
  DurableObjectState,
  ExecutionContext,
  ScheduledController,
} from '@cloudflare/workers-types'
import type { AuthMode, SignInMethod } from '@workers-intelligence-commons/wica'
import {
  cloudflareSender,
  type EmailSender,
  type SendEmailBinding,
} from '@workers-intelligence-commons/wica/platform/email'
import { defaultModel } from '@workers-intelligence-commons/wica/platform/models'
import {
  type CloudflareMachines,
  cloudflareFront,
  forgetIdleGuestsOnCloudflare,
  issueSetupTokenOnCloudflare,
  setupTokenMessage,
  type MachineObjects,
  machineObject,
  tidyFilesOnCloudflare,
  machineSuites,
  personAgents,
} from '@workers-intelligence-commons/wica/platform/cloudflare'
import {
  channelsSetting,
  dailyWakesSetting,
  defaultChoiceSetting,
  defaultModelSetting,
  connectorClientsSetting,
  modelWaysSetting,
  cloudflareEmailSetting,
  cloudflareFilesSetting,
  embeddingsSetting,
  instanceSetting,
  machineSuiteSetting,
  masterKeySetting,
  pricesSetting,
  providerSignIns,
  scimSetting,
  interfaceAddressSetting,
  guestDailyMessagesSetting,
  type Settings,
} from '@workers-intelligence-commons/wica/platform/settings'
import type { R2Binding } from '@workers-intelligence-commons/wica/platform/files'
import { inPlaceScripts } from '@workers-intelligence-commons/wica/platform/scripts'
import { accountsSignIn } from '@workers-intelligence-commons/wica/platform/sign-in'
import { sqliteAccountsDatabase } from '@workers-intelligence-commons/wica/platform/sqlite'
import { drizzle as d1 } from 'drizzle-orm/d1'
import { drizzle as durableSqlite } from 'drizzle-orm/durable-sqlite'
import { migrate } from 'drizzle-orm/durable-sqlite/migrator'
import engine from 'quickjs-wasi/quickjs.wasm'
import { migrations } from './migrations.ts'

type Env = {
  readonly DB: D1Database
  readonly PEOPLE: DurableObjectNamespace
  readonly MACHINES: DurableObjectNamespace
  /** The bucket of the files (ADR 0072), without which Wica answers nothing. */
  readonly FILES?: R2Binding
  readonly WICA_MODEL_URL?: string
  readonly WICA_MODEL?: string
  readonly WICA_DEFAULT_MODEL?: string
  readonly WICA_DEFAULT_REASONING?: string
  readonly WICA_API_KEY?: string
  readonly WICA_DAILY_WAKES?: string
  /** Wica's public address, from which the links in emails are made. */
  readonly WICA_URL?: string
  /** Better Auth's signing secret; absent, Wica's own accounts are off. */
  readonly WICA_ACCOUNTS_SECRET?: string
  /** Cloudflare's email service, through the `send_email` binding; absent, Wica sends no email. */
  readonly EMAIL?: SendEmailBinding
  /** The address Wica's emails come from, on a domain the account sends from. */
  readonly WICA_EMAIL_FROM?: string
}

/** The header that tells a person's object whose it is, set only by the Worker. */
const PERSON_HEADER = 'x-wica-person'

const now = () => new Date()

/** Runs the scripts of agents beside Wica: a Worker starts no process, and ends one that computes on. */
const scripts = inPlaceScripts(() => engine)

/** Each machine's Durable Object, named by the machine's identifier. */
const machineObjects = (env: Env): MachineObjects => ({
  get(machineId) {
    const object = env.MACHINES.get(env.MACHINES.idFromName(machineId))
    // Workers' own Request and Response are the ones the object's stub takes and gives.
    return {
      fetch: async (request) => (await object.fetch(request as never)) as unknown as Response,
    }
  },
})

/** The deployment's text settings, which turn Wica's adapters on (`platform/settings`). */
const settingsOf = (env: Env): Settings =>
  Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )

const filesOf = (env: Env) => cloudflareFilesSetting(settingsOf(env), env.FILES)

const machinesOf = (env: Env): CloudflareMachines => ({
  objects: machineObjects(env),
  suite: machineSuiteSetting(settingsOf(env), machineSuites),
})

/**
 * The sender of Wica's emails, through Cloudflare's email service once its binding and the
 * sender's address are both set (ADR 0021).
 */
export function emailOf(env: Env): EmailSender | null {
  const options = cloudflareEmailSetting(settingsOf(env), env.EMAIL)
  return options ? cloudflareSender(options) : null
}

/**
 * Wica's mode, with the sign-in methods and SCIM the settings turn on. The settings do not
 * change while the isolate lives, so it is built once.
 */
let authOf: { env: Env; mode: AuthMode } | null = null
function authMode(env: Env): AuthMode {
  if (authOf?.env === env) return authOf.mode
  const settings = settingsOf(env)
  const email = emailOf(env)
  const methods: SignInMethod[] = [
    ...(env.WICA_ACCOUNTS_SECRET
      ? [
          accountsSignIn({
            database: sqliteAccountsDatabase(d1(env.DB)),
            wicaUrl: env.WICA_URL ?? '',
            secret: env.WICA_ACCOUNTS_SECRET,
            ...(email ? { email } : {}),
          }),
        ]
      : []),
    ...providerSignIns(settings),
  ]
  const scim = scimSetting(settings)
  const mode: AuthMode = { kind: 'sign-in', methods, ...(scim ? { scim } : {}) }
  authOf = { env, mode }
  return mode
}

/** Sends a request to the Durable Object of `personId`, telling it whose it is. */
async function toPerson(env: Env, personId: string, original: Request): Promise<Response> {
  const forwarded = new Request(original)
  forwarded.headers.set(PERSON_HEADER, personId)
  const object = env.PEOPLE.get(env.PEOPLE.idFromName(personId))
  // Workers' own Request and Response are the ones the object's stub takes and gives.
  return (await object.fetch(forwarded as never)) as unknown as Response
}

// Wica on Cloudflare: storage on D1, and each person's agents in their own Durable Object.
export default {
  fetch(request: Request, env: Env, context: ExecutionContext): Response | Promise<Response> {
    // The people's objects keep the files; the Worker says at once when they could not.
    filesOf(env)
    const guestDailyMessages = guestDailyMessagesSetting(settingsOf(env))
    const wica = cloudflareFront({
      db: d1(env.DB),
      auth: { mode: authMode(env) },
      interfaceAddress: interfaceAddressSetting(settingsOf(env)),
      authorization: guestDailyMessages === null ? {} : { guestDailyMessages },
      now: () => new Date(),
      machines: machinesOf(env),
      forward: (personId, original) => toPerson(env, personId, original),
    })
    return wica.fetch(request, env, context)
  },

  /**
   * The cron trigger of `wrangler.jsonc`, each hour: forgets the guests idle for 30 days, and
   * while this Wica has no administrator, prints a new setup token in the Worker's logs, which
   * `wrangler tail` and the dashboard's Workers Logs show (ADR 0040). It also tidies the files.
   */
  scheduled(_controller: ScheduledController, env: Env, context: ExecutionContext): void {
    context.waitUntil(
      issueSetupTokenOnCloudflare({ db: d1(env.DB), now }).then((issued) => {
        if (!issued.ok) console.error('could not issue a setup token', issued.failure)
        else if (issued.value !== null) console.log(setupTokenMessage(issued.value))
      }),
    )
    context.waitUntil(
      forgetIdleGuestsOnCloudflare({
        db: d1(env.DB),
        forward: (personId, request) => toPerson(env, personId, request),
        now,
      }).then((forgotten) => {
        if (!forgotten.ok) console.error('could not forget the idle guests', forgotten.failure)
      }),
    )
    context.waitUntil(
      tidyFilesOnCloudflare({
        db: d1(env.DB),
        files: filesOf(env),
        forward: (personId, request) => toPerson(env, personId, request),
        now,
      }).then((tidied) => {
        if (!tidied.ok) console.error('could not tidy the files', tidied.failure)
      }),
    )
  },
}

/** The Durable Object of one person: their agents, conversations and streams. */
export class PersonObject {
  readonly #state: DurableObjectState
  readonly #env: Env
  /** The build of the person's agents, kept from its start so two requests share one build. */
  #agents: Promise<ReturnType<typeof personAgents> | null> | null = null

  constructor(state: DurableObjectState, env: Env) {
    this.#state = state
    this.#env = env
    void state.blockConcurrencyWhile(() => migrate(durableSqlite(state.storage), migrations))
  }

  /**
   * The person's agents, once the object knows whose it is, which it keeps for its alarms. Two
   * requests that arrive before the first build ends wait for the same build.
   */
  #ready(personId: string | null): Promise<ReturnType<typeof personAgents> | null> {
    const building = (this.#agents ??= this.#build(personId))
    // A build that found no person does not stay: the next request may name one.
    const forget = () => {
      if (this.#agents === building) this.#agents = null
    }
    void building.then((agents) => agents ?? forget(), forget)
    return building
  }

  async #build(personId: string | null) {
    const stored = await this.#state.storage.get<string>('person')
    const person = stored ?? personId
    if (person === null) return null
    if (stored === undefined) await this.#state.storage.put('person', person)
    const env = this.#env
    const settings = settingsOf(env)
    const masterKey = masterKeySetting(settings)
    const embeddings = embeddingsSetting(settings)
    const model = defaultModelSetting(settings)
    const instanceDefault = defaultChoiceSetting(settings)
    const guestDailyMessages = guestDailyMessagesSetting(settings)
    return personAgents({
      wicaDb: d1(env.DB),
      agentsDb: durableSqlite(this.#state.storage),
      personId: person,
      files: filesOf(env),
      auth: authMode(env),
      ...(model ? { model: defaultModel(model) } : {}),
      ...(instanceDefault ? { instanceDefault } : {}),
      modelWays: modelWaysSetting(settings),
      connectorClients: connectorClientsSetting(settings),
      dailyWakes: dailyWakesSetting(settings),
      prices: pricesSetting(settings),
      channels: channelsSetting(settings, now, emailOf(env)),
      scripts,
      ...(masterKey ? { masterKey } : {}),
      ...(embeddings ? { embeddings } : {}),
      instance: instanceSetting(settings),
      authorization: guestDailyMessages === null ? {} : { guestDailyMessages },
      now,
      background: (work) => this.#state.waitUntil(work),
      setAlarm: async (at) => {
        if (at === null) await this.#state.storage.deleteAlarm()
        else await this.#state.storage.setAlarm(at)
      },
      written: () => this.#state.storage.sync(),
      machines: machinesOf(env),
      ...(env.WICA_URL ? { publicAddress: env.WICA_URL } : {}),
      // A guest who signs in brings their conversations from the guest's own object.
      forward: (otherId, request) => toPerson(env, otherId, request),
    })
  }

  async fetch(request: Request): Promise<Response> {
    const agents = await this.#ready(request.headers.get(PERSON_HEADER))
    if (agents === null) return new Response(null, { status: 404 })
    return agents.fetch(request)
  }

  async alarm(): Promise<void> {
    const agents = await this.#ready(null)
    await agents?.alarm()
  }
}

/**
 * The Durable Object of one machine: it holds the machine's socket, which the Worker forwards to it,
 * and carries the calls of the Worker and of the people's objects to the machine (ADR 0012).
 */
export class MachineObject {
  readonly #object: ReturnType<typeof machineObject>

  constructor(_state: DurableObjectState, env: Env) {
    this.#object = machineObject({
      db: d1(env.DB),
      suite: machineSuiteSetting(settingsOf(env), machineSuites),
      now,
    })
  }

  fetch(request: Request): Promise<Response> {
    return this.#object.fetch(request)
  }
}
