// The Durable Object the machine links' conformance suite runs in Miniflare: Wica's own handling
// of a machine's object (`receiveLinkRequest` over in-process links), as Cloudflare runs it. The
// machine behind it is the suite's fake machine, in the test process, which reaches the object
// over a WebSocket; this relay turns the object's calls and forwarded requests into messages on
// it. The tests bundle this file.

import {
  decodeForwardMessage,
  encodeForwardMessage,
  ForwardRequester,
} from '@workers-intelligence-commons/wica-machine/protocol'
import {
  isLinkRequest,
  receiveLinkRequest,
} from '../../src/machines/adapters/durable-object/links.ts'
import { inProcessLinks } from '../../src/machines/adapters/in-process/links.ts'
import type { MachineConnection, ToolResult } from '../../src/machines/port.ts'
import { type Control, CONTROL, FORWARD, framed, unframed } from './relay.ts'

type ServerSocket = {
  accept(): void
  send(data: ArrayBuffer | Uint8Array): void
  close(code?: number, reason?: string): void
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  addEventListener(type: 'close' | 'error', listener: (event: Event) => void): void
}

declare const WebSocketPair: new () => Record<0 | 1, ServerSocket>

export class MachineObject {
  readonly #local = inProcessLinks()

  async fetch(request: Request): Promise<Response> {
    if (isLinkRequest(request)) return receiveLinkRequest(request, this.#local)
    const machineId = new URL(request.url).searchParams.get('machine')
    if (machineId === null || request.headers.get('upgrade') !== 'websocket')
      return new Response(null, { status: 400 })
    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]
    server.accept()
    const send = (control: Control) => server.send(framed(CONTROL, control))
    const calls = new Map<
      number,
      { resolve: (r: ToolResult) => void; reject: (e: Error) => void }
    >()
    let next = 1
    let open = true
    const forwarding = new ForwardRequester((message) => {
      if (open) server.send(framed(FORWARD, encodeForwardMessage(message)))
    })
    const local = this.#local
    const connection: MachineConnection = {
      machineId,
      owner: 'ada',
      call: (tool, input, signal) =>
        new Promise((resolve, reject) => {
          const id = next++
          calls.set(id, { resolve, reject })
          signal?.addEventListener('abort', () => send({ k: 'abort', id }), { once: true })
          send({ k: 'call', id, tool, input })
        }),
      forward: (forwarded, signal) => forwarding.forward(forwarded, signal),
      pushLocalServers: (servers) => send({ k: 'push', servers }),
      close: () => {
        send({ k: 'close' })
        local.detach(connection)
      },
    }
    const ended = () => {
      if (!open) return
      open = false
      for (const call of calls.values()) call.reject(new Error('the connection dropped'))
      calls.clear()
      forwarding.lost(new Error('the connection dropped'))
      local.detach(connection)
    }
    server.addEventListener('message', (event) => {
      const message = unframed(event.data)
      if (message === null) return
      if (message.kind === FORWARD) {
        const forwarded = decodeForwardMessage(message.bytes)
        if (forwarded) forwarding.receive(forwarded)
        return
      }
      const control = message.control
      if (control.k === 'result') calls.get(control.id)?.resolve(control.result)
      else if (control.k === 'lost') calls.get(control.id)?.reject(new Error(control.message))
      if (control.k === 'result' || control.k === 'lost') calls.delete(control.id)
    })
    server.addEventListener('close', ended)
    server.addEventListener('error', ended)
    local.attach(connection)
    send({ k: 'attached' })
    return new Response(null, { status: 101, webSocket: client } as ResponseInit)
  }
}

export default { fetch: () => new Response(null, { status: 404 }) }
