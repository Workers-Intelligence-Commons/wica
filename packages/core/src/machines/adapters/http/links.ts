// The machine links to MCP servers people registered at an address (ADR 0006): Wica opens the
// connection over the Streamable HTTP transport, directly or through a tunnel such as Cloudflare
// Tunnel or Tailscale, whose address is an address like any other.

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { fail, ok, type Result } from '../../../result.ts'
import type { LinkUnavailable, MachineLinks, ToolResult } from '../../port.ts'

/** Where an endpoint's server answers, with the headers each request carries. */
export type EndpointAddress = {
  readonly url: string
  readonly headers?: Readonly<Record<string, string>>
}

export type HttpLinksOptions = {
  /** The address of the endpoint `machineId`, or `null` when there is none. */
  readonly endpoint: (machineId: string) => Promise<Result<EndpointAddress | null, LinkUnavailable>>
  /** The fetch the transport uses; the runtime's when absent. */
  readonly fetch?: (url: string | URL, init?: RequestInit) => Promise<Response>
  /** How often a waiting call tries an unreachable endpoint again. */
  readonly retryMs?: number
}

/** Generous, because a command or a build can run for long; a lost connection still ends the call. */
const CALL_TIMEOUT_MS = 24 * 60 * 60 * 1000

/** Waits `ms`, or less when `signal` aborts. */
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
  })

export function httpLinks(options: HttpLinksOptions): MachineLinks {
  const retryMs = options.retryMs ?? 30_000

  /** A client connected to the endpoint, `null` when it does not answer, so nothing ran. */
  const open = async (
    machineId: string,
    signal?: AbortSignal,
  ): Promise<Result<Client | null, LinkUnavailable>> => {
    const address = await options.endpoint(machineId)
    if (!address.ok || address.value === null) return address as Result<null, LinkUnavailable>
    const { url, headers } = address.value
    const client = new Client({ name: 'wica', version: '0.0.0' })
    const transport = new StreamableHTTPClientTransport(new URL(url), {
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(headers ? { requestInit: { headers: { ...headers } } } : {}),
    })
    try {
      await client.connect(transport, signal ? { signal } : {})
      return ok(client)
    } catch {
      await client.close().catch(() => undefined)
      return ok(null)
    }
  }

  return {
    async online(machineId) {
      const client = await open(machineId)
      if (!client.ok) return client
      await client.value?.close().catch(() => undefined)
      return ok(client.value !== null)
    },
    async call(machineId, call) {
      for (;;) {
        const client = await open(machineId, call.signal)
        if (!client.ok) return client
        if (client.value !== null) {
          try {
            const result = await client.value.callTool(
              { name: call.tool, arguments: call.input },
              { timeout: CALL_TIMEOUT_MS, ...(call.signal ? { signal: call.signal } : {}) },
            )
            return ok(result as ToolResult)
          } catch (cause) {
            return fail({ _tag: 'ConnectionLost', cause })
          } finally {
            await client.value.close().catch(() => undefined)
          }
        }
        if (call.wait === null) return fail({ _tag: 'MachineOffline' })
        const left = call.wait.getTime() - Date.now()
        if (left <= 0 || call.signal?.aborted) return fail({ _tag: 'DeadlineExceeded' })
        await pause(Math.min(retryMs, left), call.signal)
      }
    },
    // An endpoint's server is not a Wica machine: it runs no Local servers, keeps no socket, and
    // forwards no HTTP request.
    forward: async () => fail({ _tag: 'ForwardingUnavailable' }),
    pushLocalServers: async () => ok(undefined),
    disconnect: async () => ok(undefined),
  }
}
