// The one port through which Wica sends an HTTP request through a machine (ADR 0047): a function
// shaped like fetch, bound to a machine and to the principal that uses it, for the model servers,
// the Connectors and any later use. Who may forward through a machine is decided as for any other
// action of that machine, by the authorization of the principal; only the machine's settings
// name the destinations, and the machine checks them.

import type { ForwardRequest } from '@workers-intelligence-commons/wica-machine/protocol'
import { type MachinesMcpContext, usableTarget } from './mcp.ts'
import type {
  CallFailure,
  ForwardLinkFailure,
  MachineCalls,
  MachineLinks,
  MachineTarget,
} from './port.ts'
import { fail, type Result } from '../result.ts'

/** Whoever forwards: a person, or one of their conversations as the authorization sees it. */
export type MachinePrincipal = Pick<MachinesMcpContext, 'owner' | 'mayUse'>

/** Why a request through a machine got no response, as `MachineFetchError` carries it. */
export type MachineFetchFailure = CallFailure | ForwardLinkFailure

/**
 * How a forwarded request fails, as fetch fails: a `TypeError`, which code written for fetch
 * takes for a network error, with the failure's tag for code that tells them apart.
 */
export class MachineFetchError extends TypeError {
  override name = 'MachineFetchError'
  readonly failure: MachineFetchFailure
  constructor(failure: MachineFetchFailure, machine: string) {
    super(describe(failure, machine))
    this.failure = failure
  }
}

function describe(failure: MachineFetchFailure, machine: string): string {
  switch (failure._tag) {
    case 'Refused':
    case 'Failed':
      return `The machine ${machine} did not forward the request: ${failure.message}`
    case 'ForwardingUnavailable':
      return `${machine} is an endpoint, which forwards no request.`
    case 'UnknownMachine':
      return `No machine is named ${machine}.`
    case 'MachineOffline':
      return `The machine ${machine} is offline.`
    case 'ConnectionLost':
      return `The connection to ${machine} dropped during the request.`
    default:
      return `The request through ${machine} failed: ${failure._tag}.`
  }
}

export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

/** Statuses whose response has no body, which a `Response` refuses one for. */
const NULL_BODY = new Set([101, 103, 204, 205, 304])

/**
 * The machine of identifier `machineId` when `principal` may use it, by that identifier only:
 * a machine of the principal's that carries it as its name is another one, which a request kept
 * for this machine, such as a model server's, must never reach.
 */
export async function usableMachine(
  deps: { readonly calls: MachineCalls },
  principal: MachinePrincipal,
  machineId: string,
): Promise<Result<MachineTarget, CallFailure>> {
  const target = await usableTarget(deps, principal, machineId)
  if (target.ok && target.value.id !== machineId)
    return fail({ _tag: 'UnknownMachine', machine: machineId })
  return target
}

/**
 * A fetch that sends each request through the machine of identifier `machineId` for
 * `principal`. Each request asks the authorization again, as each call of a machine's tool does.
 * A machine that is offline, refused or unknown to the principal makes it reject with a
 * `MachineFetchError`; aborting the request's signal stops it on the machine.
 */
export function machineFetch(
  deps: { readonly calls: MachineCalls; readonly links: MachineLinks },
  principal: MachinePrincipal,
  machineId: string,
): Fetch {
  return async (input, init) => {
    const request =
      input instanceof Request ? new Request(input, init) : new Request(String(input), init)
    const target = await usableMachine(deps, principal, machineId)
    if (!target.ok) throw new MachineFetchError(target.failure, machineId)
    if (target.value.kind === 'endpoint')
      throw new MachineFetchError({ _tag: 'ForwardingUnavailable' }, machineId)
    const forwarded: ForwardRequest = {
      method: request.method,
      url: request.url,
      headers: [...request.headers],
      redirect: request.redirect,
      body: request.body,
    }
    const answer = await deps.links.forward(target.value.id, forwarded, request.signal)
    if (!answer.ok) {
      if (request.signal.aborted) throw request.signal.reason
      throw new MachineFetchError(answer.failure, target.value.name)
    }
    const { status, statusText, headers, body } = answer.value
    const empty = NULL_BODY.has(status) || request.method === 'HEAD'
    if (empty) await body.cancel().catch(() => undefined)
    return new Response(empty ? null : body, {
      status,
      statusText,
      headers: headers.map(([name, value]) => [name, value] as [string, string]),
    })
  }
}
