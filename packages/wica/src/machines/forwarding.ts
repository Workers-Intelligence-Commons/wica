// The one port through which Wica sends an HTTP request through a machine (ADR 0047): a function
// shaped like fetch, bound to a machine and to the principal that uses it, for the model servers,
// the Connectors and any later use. Who may forward through a machine is decided as for any other
// action of that machine, by the authorization of the principal; only the machine's settings
// name the destinations, and the machine checks them. A request that carries a secret goes only
// through the machine of a person who may manage that secret (ADR 0054): this file holds
// that rule for every use.

import type { ForwardRequest } from '@workers-intelligence-commons/wica-machine/protocol'
import { asPerson, type Authorization } from '../authz/port.ts'
import { type SecretRef, secretResource } from '../secrets/port.ts'
import { type MachinesMcpContext, usableTarget } from './mcp.ts'
import {
  type CallFailure,
  MachineFetchError,
  type MachineCalls,
  type MachineLinks,
  type MachineTarget,
  type SecretWithheld,
  type StorageUnavailable,
} from './port.ts'
import { fail, ok, type Result } from '../result.ts'

export { MachineFetchError, type MachineFetchFailure } from './port.ts'

/** Whoever forwards: a person, or one of their conversations as the authorization sees it. */
export type MachinePrincipal = Pick<MachinesMcpContext, 'owner' | 'mayUse'>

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
 * The rule of ADR 0054: Wica adds a secret to a request that a machine forwards only when the
 * person who controls that machine may manage that secret, as the authorization decides, since
 * that person can read it there. A person's secret thus goes only through their own machine, an
 * organization's only through the machine of one of its admins, the instance's only through the
 * machine of one of its admins. `null` when that person may manage every secret of `carried`,
 * which an empty list always is.
 */
export async function withheldSecret(
  deps: { readonly authorization: Pick<Authorization, 'may'> },
  target: Pick<MachineTarget, 'owner' | 'name'>,
  carried: readonly SecretRef[],
): Promise<Result<SecretWithheld | null, StorageUnavailable>> {
  const controller = asPerson(target.owner)
  for (const ref of carried) {
    const may = await deps.authorization.may(controller, 'secret.manage', secretResource(ref))
    if (!may.ok) return fail({ _tag: 'StorageUnavailable', cause: may.failure.cause })
    if (!may.value) return ok({ _tag: 'SecretWithheld', machine: target.name })
  }
  return ok(null)
}

/**
 * The identifier of the machine `principal` names by `machine`, its identifier or a name, to send
 * requests that carry `carried` through: `null` when the principal may use no such machine, or
 * when it is an endpoint, which forwards nothing; `SecretWithheld` when its person may not manage one
 * of the secrets (ADR 0054). A server or a Connector asks it each time it is given a machine or
 * changes, even when the machine stays the same.
 */
export async function forwardingMachine(
  deps: { readonly calls: MachineCalls; readonly authorization: Pick<Authorization, 'may'> },
  principal: MachinePrincipal,
  machine: string,
  carried: readonly SecretRef[],
): Promise<Result<string | null, StorageUnavailable | SecretWithheld>> {
  const found = await usableTarget(deps, principal, machine)
  if (!found.ok)
    return found.failure._tag === 'StorageUnavailable'
      ? fail({ _tag: 'StorageUnavailable', cause: found.failure.cause })
      : ok(null)
  if (found.value.kind !== 'machine') return ok(null)
  const withheld = await withheldSecret(deps, found.value, carried)
  if (!withheld.ok) return withheld
  return withheld.value ? fail(withheld.value) : ok(found.value.id)
}

/**
 * A fetch that sends each request through the machine of identifier `machineId` for
 * `principal`, the requests carrying the secrets of `carried`. Each request asks the authorization
 * again, as each call of a machine's tool does, and checks again that the machine's person may manage
 * those secrets (ADR 0054), since that right may be lost after the machine was chosen. A machine
 * that is offline, refused, unknown to the principal or whose person may not manage a secret makes it
 * reject with a `MachineFetchError`, before anything reaches the machine; aborting the request's
 * signal stops it on the machine.
 */
export function machineFetch(
  deps: {
    readonly calls: MachineCalls
    readonly links: MachineLinks
    readonly authorization: Pick<Authorization, 'may'>
  },
  principal: MachinePrincipal,
  machineId: string,
  carried: readonly SecretRef[] = [],
): Fetch {
  return async (input, init) => {
    const request =
      input instanceof Request ? new Request(input, init) : new Request(String(input), init)
    const target = await usableMachine(deps, principal, machineId)
    if (!target.ok) throw new MachineFetchError(target.failure, machineId)
    if (target.value.kind === 'endpoint')
      throw new MachineFetchError({ _tag: 'ForwardingUnavailable' }, machineId)
    const withheld = await withheldSecret(deps, target.value, carried)
    if (!withheld.ok) throw new MachineFetchError(withheld.failure, machineId)
    if (withheld.value) throw new MachineFetchError(withheld.value, target.value.name)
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
