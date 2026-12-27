// Wica reaches a paired machine through the links of its platform, and a registered endpoint
// through the links over HTTP. This joins the two into the one `MachineLinks` Wica uses.

import { fail, ok, type Result } from '../result.ts'
import type { LinkUnavailable, MachineLinks, MachineStore } from './port.ts'

/**
 * The links of `sockets` for paired machines, and those of `endpoints` for the identifiers the
 * store holds as endpoints.
 */
export function machineAndEndpointLinks(deps: {
  readonly store: Pick<MachineStore, 'endpoint'>
  readonly sockets: MachineLinks
  readonly endpoints: MachineLinks
}): MachineLinks {
  const linksOf = async (machineId: string): Promise<Result<MachineLinks, LinkUnavailable>> => {
    const endpoint = await deps.store.endpoint(machineId)
    if (!endpoint.ok) return fail({ _tag: 'LinkUnavailable', cause: endpoint.failure.cause })
    return ok(endpoint.value === null ? deps.sockets : deps.endpoints)
  }
  return {
    async online(machineId) {
      const links = await linksOf(machineId)
      return links.ok ? links.value.online(machineId) : links
    },
    async call(machineId, call) {
      const links = await linksOf(machineId)
      return links.ok ? links.value.call(machineId, call) : links
    },
    async forward(machineId, request, signal) {
      const links = await linksOf(machineId)
      return links.ok ? links.value.forward(machineId, request, signal) : links
    },
    async pushLocalServers(machineId, servers) {
      const links = await linksOf(machineId)
      return links.ok ? links.value.pushLocalServers(machineId, servers) : links
    },
    async disconnect(machineId) {
      const links = await linksOf(machineId)
      return links.ok ? links.value.disconnect(machineId) : links
    },
  }
}

/** The address of each endpoint the store holds, for the links over HTTP. */
export const endpointAddresses =
  (store: Pick<MachineStore, 'endpoint'>) =>
  async (machineId: string): Promise<Result<{ url: string } | null, LinkUnavailable>> => {
    const endpoint = await store.endpoint(machineId)
    if (!endpoint.ok) return fail({ _tag: 'LinkUnavailable', cause: endpoint.failure.cause })
    return ok(endpoint.value === null ? null : { url: endpoint.value.url })
  }
