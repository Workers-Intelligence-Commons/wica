// The machine links every platform shares: the sockets of the platform's adapter for paired
// machines, and the links over HTTP for the endpoints people registered.

import { httpLinks } from '../machines/adapters/http/links.ts'
import { endpointAddresses, machineAndEndpointLinks } from '../machines/links.ts'
import type { MachineLinks, MachineStore } from '../machines/port.ts'

export { httpLinks, type EndpointAddress } from '../machines/adapters/http/links.ts'
export { inProcessLinks, type InProcessLinks } from '../machines/adapters/in-process/links.ts'

/** The links of `sockets` for paired machines, and over HTTP for the endpoints in `store`. */
export function withEndpointLinks(
  store: MachineStore,
  sockets: MachineLinks,
  options: { readonly fetch?: (url: string | URL, init?: RequestInit) => Promise<Response> } = {},
): MachineLinks {
  return machineAndEndpointLinks({
    store,
    sockets,
    endpoints: httpLinks({
      endpoint: endpointAddresses(store),
      ...(options.fetch ? { fetch: options.fetch } : {}),
    }),
  })
}
