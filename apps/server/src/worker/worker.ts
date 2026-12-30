import { ACCESS_CRON } from './crons.ts'
import type {
  D1Database,
  DurableObjectNamespace,
  DurableObjectState,
  ExecutionContext,
  ScheduledController,
} from '@cloudflare/workers-types'
import type { SignIn } from '@workers-intelligence-commons/wica-core'
import {
  cloudflareSender,
  type SendEmailBinding,
} from '@workers-intelligence-commons/wica-core/platform/email'
import {
  type CloudflareMachines,
  cloudflareFront,
  cloudflareSettings,
  forgetIdleGuestsOnCloudflare,
  issueSetupTokenOnCloudflare,
  setupTokenMessage,
  type MachineObjects,
  machineObject,
  tidyFilesOnCloudflare,
  personAgents,
  accessEndedThrough,
} from '@workers-intelligence-commons/wica-core/platform/cloudflare'
import { r2Objects, type R2Binding } from '@workers-intelligence-commons/wica-core/platform/files'
import { instanceAt } from '@workers-intelligence-commons/wica-core/platform/official'
import type {
  InstancePlatform,
  InstanceSettings,
} from '@workers-intelligence-commons/wica-core/platform/settings'
import {
  type ReadVariables,
  readVariables,
  type Variables,
  wrongStart,
} from '@workers-intelligence-commons/wica-core/platform/variables'
import {
  inPlaceScripts,
  inPlaceTurnScripts,
} from '@workers-intelligence-commons/wica-core/platform/scripts'
import { chosenSignIn } from '@workers-intelligence-commons/wica-core/platform/sign-in'
import { createSecrets } from '@workers-intelligence-commons/wica-core/platform/secrets'
import { sqlitePorts } from '@workers-intelligence-commons/wica-core/platform/sqlite'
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
  /** Cloudflare's email service, through the `send_email` binding; absent, Wica sends no email. */
  readonly EMAIL?: SendEmailBinding
}

/** The header that tells a person's object whose it is, set only by the Worker. */
const PERSON_HEADER = 'x-wica-person'

const now = () => new Date()

/** Runs the scripts of agents beside Wica: a Worker starts no process, and ends one that computes on. */
const scripts = inPlaceScripts(() => engine)
/** Runs the scripts agents call their tools from (ADR 0104), in the same place. */
const turnScripts = inPlaceTurnScripts({ wasm: engine })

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

/** The text variables of the Worker, its secrets included. */
const variablesOf = (env: Env): Variables =>
  Object.fromEntries(
    Object.entries<unknown>(env).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  )

const machinesOf = (env: Env): CloudflareMachines => ({ objects: machineObjects(env) })

/** How emails leave: through Cloudflare's email service, where its binding is set (ADR 0021). */
export function emailOf(env: Pick<Env, 'EMAIL'>): InstancePlatform['email'] {
  const binding = env.EMAIL
  return binding && { kind: 'platform', sender: ({ from }) => cloudflareSender({ binding, from }) }
}

/** What an isolate builds once from the variables, which do not change while it lives. */
type Started = ReadVariables & {
  readonly files: { readonly objects: ReturnType<typeof r2Objects> }
  /** The settings of the instance, as the way in reads them. */
  readonly settings: InstanceSettings
  readonly way: SignIn
}

let startedOf: { env: Env; started: Promise<Started> } | null = null
function start(env: Env): Promise<Started> {
  if (startedOf?.env !== env) startedOf = { env, started: read(env) }
  return startedOf.started
}

/** Reads the variables and the bindings; a wrong one throws the sentences of all that is wrong. */
async function read(env: Env): Promise<Started> {
  const variables = variablesOf(env)
  const found = await readVariables(variables, 'cloudflare')
  const problems = [
    ...(found.ok ? [] : found.failure.problems),
    ...(env.FILES
      ? []
      : [
          'The binding FILES is not set, so Wica has no place to keep files. Make an R2 bucket and bind it as FILES in r2_buckets of packaging/cloudflare/wrangler.jsonc.',
        ]),
  ]
  if (!found.ok || env.FILES === undefined) throw new Error(wrongStart(problems))
  const { url, masterKey } = found.value
  const settings = cloudflareSettings({ db: d1(env.DB), masterKey, now })
  const email = emailOf(env)
  const {
    auth: stores,
    orgs,
    secrets,
  } = sqlitePorts(
    d1(env.DB),
    {},
    accessEndedThrough((personId, request) => toPerson(env, personId, request)),
  )
  const way = await chosenSignIn(found.value.signIn, {
    stores,
    secrets: createSecrets({ store: secrets, masterKey, now }),
    now,
    wicaUrl: url,
    interfaceAddress: found.value.interfaceAddress,
    email: () => {
      const setting = settings.current().email
      return setting && email ? email.sender(setting) : null
    },
    directory: () => settings.current().scim,
    orgs,
    settings,
  })
  return {
    ...found.value,
    files: { objects: r2Objects(env.FILES) },
    settings,
    way,
  }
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
  async fetch(request: Request, env: Env, context: ExecutionContext): Promise<Response> {
    const { way, interfaceAddress, settings } = await start(env)
    const wica = cloudflareFront({
      db: d1(env.DB),
      auth: { mode: { kind: 'sign-in', signIn: way } },
      interfaceAddress,
      settings,
      now,
      machines: machinesOf(env),
      forward: (personId, original) => toPerson(env, personId, original),
    })
    return wica.fetch(request, env, context)
  },

  /**
   * The cron triggers of `wrangler.jsonc`. The one of every few minutes asks the SSO, when people come
   * in through one, whether they still have access, as often as the other servers do. The one of each
   * hour forgets the guests idle for 30 days, and
   * while this Wica has no administrator, prints a new setup token in the Worker's logs, which
   * `wrangler tail` and the dashboard's Workers Logs show (ADR 0040). It also tidies the files.
   */
  scheduled(controller: ScheduledController, env: Env, context: ExecutionContext): void {
    context.waitUntil(
      start(env)
        .then(({ way }) => way.tend())
        .then((asked) => {
          if (asked && !asked.ok) console.error('could not ask who has access', asked.failure)
        }),
    )
    if (controller.cron === ACCESS_CRON) return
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
      start(env)
        .then(({ files, settings }) =>
          tidyFilesOnCloudflare({
            db: d1(env.DB),
            files,
            settings,
            forward: (personId, request) => toPerson(env, personId, request),
            now,
          }),
        )
        .then((tidied) => {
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
    const { way, files, masterKey, url } = await start(env)
    const email = emailOf(env)
    return personAgents({
      wicaDb: d1(env.DB),
      agentsDb: durableSqlite(this.#state.storage),
      personId: person,
      files,
      auth: { kind: 'sign-in', signIn: way },
      ...(email ? { email } : {}),
      scripts,
      turnScripts,
      masterKey,
      instance: instanceAt(url),
      now,
      background: (work) => this.#state.waitUntil(work),
      setAlarm: async (at) => {
        if (at === null) await this.#state.storage.deleteAlarm()
        else await this.#state.storage.setAlarm(at)
      },
      written: () => this.#state.storage.sync(),
      machines: machinesOf(env),
      publicAddress: url,
      // What someone else shares lives in their own object.
      forward: (otherId, request) => toPerson(env, otherId, request),
    })
  }

  async fetch(request: Request): Promise<Response> {
    // Whether emails leave is asked of the way in, which reads the settings of this isolate.
    await (await start(this.#env)).settings.refresh()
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
    this.#object = machineObject({ db: d1(env.DB), now })
  }

  fetch(request: Request): Promise<Response> {
    return this.#object.fetch(request)
  }
}
