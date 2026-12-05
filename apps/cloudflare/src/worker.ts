import type {
  D1Database,
  DurableObjectNamespace,
  DurableObjectState,
  ExecutionContext,
} from '@cloudflare/workers-types'
import { defaultModel } from '@workers-intelligence-commons/wica-hub/platform/models'
import {
  cloudflareFront,
  personAgents,
} from '@workers-intelligence-commons/wica-hub/platform/cloudflare'
import { drizzle as d1 } from 'drizzle-orm/d1'
import { drizzle as durableSqlite } from 'drizzle-orm/durable-sqlite'
import { migrate } from 'drizzle-orm/durable-sqlite/migrator'
import { migrations } from './migrations.ts'

type Env = {
  readonly DB: D1Database
  readonly PEOPLE: DurableObjectNamespace
  readonly WICA_MODEL_URL: string
  readonly WICA_MODEL: string
  readonly WICA_API_KEY?: string
  readonly WICA_DAILY_WAKES?: string
}

/** The header that tells a person's object whose it is, set only by the Worker. */
const PERSON_HEADER = 'x-wica-person'

/** The hub's mode: the sign-in methods come with the hub's configuration. */
const auth = { mode: { kind: 'hub', methods: [] } } as const

// The hub on Cloudflare: storage on D1, and each person's agents in their own Durable Object.
export default {
  fetch(request: Request, env: Env, context: ExecutionContext): Response | Promise<Response> {
    const hub = cloudflareFront({
      db: d1(env.DB),
      auth,
      now: () => new Date(),
      async forward(personId, original) {
        const forwarded = new Request(original)
        forwarded.headers.set(PERSON_HEADER, personId)
        const object = env.PEOPLE.get(env.PEOPLE.idFromName(personId))
        // Workers' own Request and Response are the ones the object's stub takes and gives.
        return (await object.fetch(forwarded as never)) as unknown as Response
      },
    })
    return hub.fetch(request, env, context)
  },
}

/** The Durable Object of one person: their agents, conversations and streams. */
export class PersonObject {
  readonly #state: DurableObjectState
  readonly #env: Env
  #agents: ReturnType<typeof personAgents> | null = null

  constructor(state: DurableObjectState, env: Env) {
    this.#state = state
    this.#env = env
    void state.blockConcurrencyWhile(() => migrate(durableSqlite(state.storage), migrations))
  }

  /** The person's agents, once the object knows whose it is, which it keeps for its alarms. */
  async #ready(personId: string | null) {
    if (this.#agents) return this.#agents
    const stored = await this.#state.storage.get<string>('person')
    const person = stored ?? personId
    if (person === null) return null
    if (stored === undefined) await this.#state.storage.put('person', person)
    const env = this.#env
    this.#agents = personAgents({
      hubDb: d1(env.DB),
      agentsDb: durableSqlite(this.#state.storage),
      personId: person,
      auth: auth.mode,
      model: defaultModel({
        baseUrl: env.WICA_MODEL_URL,
        model: env.WICA_MODEL,
        ...(env.WICA_API_KEY ? { apiKey: env.WICA_API_KEY } : {}),
      }),
      dailyWakes: Number(env.WICA_DAILY_WAKES ?? 100),
      now: () => new Date(),
      background: (work) => this.#state.waitUntil(work),
      setAlarm: async (at) => {
        if (at === null) await this.#state.storage.deleteAlarm()
        else await this.#state.storage.setAlarm(at)
      },
    })
    return this.#agents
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
