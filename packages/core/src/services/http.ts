// How a route of the API reaches a service (ADR 0056), the same for every module: the interface's
// requests go to it directly, and those of a program the person connected go through the rules on
// tool calls, as an agent's do. A route names its service and adds no rule.

import type { Context, Handler } from 'hono'
import { type AuthorizedEnv, refuse } from '../authz/port.ts'
import type { Principal } from '../auth/port.ts'
import { Refusal } from '../refusal.ts'
import { type Caller, type Service, type Services, Waiting } from './contract.ts'
import { type Input, isRecord } from './schema.ts'

/** Set on a route's handler: the name of the service it reaches, which the checks read. */
export const SERVED = Symbol('service')

/** The header in which a program names its call, to repeat it or read its result later. */
export const CALL_HEADER = 'x-wica-call'

type C = Context<AuthorizedEnv>

export type ServiceEntry = {
  /** Whether this Wica has the service: some need what a deployment may not give. */
  readonly has: (name: string) => boolean
  /** A route that answers what the service gives back, with `status` when it did it. */
  readonly serve: (
    name: string,
    status?: 200 | 201,
    /** What the route's address says in its own way, such as the level it is about. */
    as?: (sent: Input, c: C) => Input,
  ) => Handler<AuthorizedEnv>
  /**
   * A route that answers in its own way what the service gives back, such as with a redirection;
   * `null` from `answer` sends a refusal as every route does.
   */
  readonly reach: (
    name: string,
    answer: (c: C, result: unknown) => Promise<Response | null> | Response | null,
    as?: (sent: Input, c: C) => Input,
  ) => Handler<AuthorizedEnv>
}

/** What the request asks: its query, its JSON body, then what its path names, which wins. */
async function inputOf(c: C): Promise<Record<string, unknown>> {
  const body: unknown =
    c.req.method === 'GET' ? undefined : await c.req.json().catch(() => undefined)
  return { ...c.req.query(), ...(isRecord(body) ? body : {}), ...c.req.param() }
}

/**
 * `sent` without what only the address names: a part of the path that the service does not take, and
 * a field the route reads from a request that did not give it. What the request itself gives stays,
 * so the service refuses what it does not take.
 */
function taken(service: Service | undefined, c: C, sent: Input): Input {
  const fields = (service?.input.properties ?? {}) as object
  const path = c.req.param()
  return Object.fromEntries(
    Object.entries(sent).filter(
      ([key, value]) => value !== undefined && (key in fields || !(key in path)),
    ),
  )
}

export function serviceEntry(
  services: Services,
  /** The program a request comes from, as a caller whose calls carry `callId`. */
  programOf: (principal: Principal, callId: string) => Caller,
  /** The address a request came to, as the deployment knows it rather than as the request says. */
  addressOf: (request: Request) => string = (request) => request.url,
): ServiceEntry {
  const reach: ServiceEntry['reach'] = (name, answer, as = (sent) => sent) => {
    if (!services.all.has(name)) throw new Error(`no service is named ${name}`)
    const handler: Handler<AuthorizedEnv> = async (c) => {
      const { principal } = c.var
      const input = taken(services.all.get(name), c, as(await inputOf(c), c))
      let result: unknown
      if (services.byHand(principal, name))
        result = await services.byPerson(principal, name, input, {
          address: addressOf(c.req.raw),
          request: c.req.raw,
        })
      else {
        const outcome = await services.callOfProgram(
          (callId) => programOf(principal, callId),
          name,
          input,
          c.req.header(CALL_HEADER),
        )
        if (outcome.type === 'waiting') {
          const { callId, wait } = outcome
          return c.json({ waiting: { call: callId, for: wait.for } }, 202)
        }
        // A tool that answers in its own way runs in a conversation, never from a request.
        if (outcome.type === 'ran') throw new Error(`${name} runs in a conversation only`)
        result = outcome.type === 'refused' ? outcome.refusal : outcome.value
      }
      const answered = await answer(c, result instanceof Waiting ? result.value : result)
      if (answered) return answered
      return result instanceof Refusal
        ? refuse(c, result.error, result.reason)
        : refuse(c, 'StorageUnavailable')
    }
    return Object.assign(handler, { [SERVED]: name })
  }
  return {
    has: (name) => services.all.has(name),
    reach,
    serve: (name, status = 200, as = undefined) =>
      reach(
        name,
        (c, result) => {
          if (result instanceof Refusal) return null
          return result === null || result === undefined
            ? c.body(null, 204)
            : c.json(result as object, status)
        },
        as,
      ),
  }
}
