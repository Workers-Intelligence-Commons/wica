// Wica's HTTP server on Node. A request may take as long as it needs to arrive while it advances,
// since a large file on a slow line takes long; one that stops advancing is cut, so that a sender
// who gives almost nothing holds no connection.

import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { serve } from '@hono/node-server'
import { WebSocketServer } from 'ws'

type Fetch = Parameters<typeof serve>[0]['fetch']

/** How long a sender may go on under `SLOWEST`. */
const SILENCE_MS = 60_000
/** The slowest a sender may be, in bytes per second. */
const SLOWEST = 1000
/** How long a request may take to arrive in all: what Wica gives the bytes of a file (ADR 0072). */
const WHOLE_MS = 3_600_000

/** Cuts the requests of `server` whose body advances slower than `SLOWEST` for `silenceMs`. */
function cutStalled(server: Server, silenceMs: number): void {
  server.on('request', (incoming: IncomingMessage, outgoing: ServerResponse) => {
    const { headers, socket } = incoming
    if (headers['content-length'] === undefined && headers['transfer-encoding'] === undefined)
      return
    let seen = socket.bytesRead
    const looking = setInterval(() => {
      if (incoming.complete || socket.destroyed) return clearInterval(looking)
      const came = socket.bytesRead - seen
      seen = socket.bytesRead
      // What came and was not read yet waits for Wica, not for the sender.
      if (came >= (SLOWEST * silenceMs) / 1000 || incoming.readableLength > 0) return
      clearInterval(looking)
      if (!outgoing.headersSent)
        socket.write('HTTP/1.1 408 Request Timeout\r\nconnection: close\r\n\r\n')
      socket.destroySoon()
    }, silenceMs)
    looking.unref()
    incoming.once('close', () => clearInterval(looking))
  })
}

/** Serves `fetch` on `port`, or on a free one for `0`. */
export function serveNode(fetch: Fetch, port: number, silenceMs = SILENCE_MS): Server {
  const server = serve({
    fetch,
    port,
    websocket: { server: new WebSocketServer({ noServer: true }) },
    serverOptions: {
      requestTimeout: WHOLE_MS,
      headersTimeout: silenceMs,
      connectionsCheckingInterval: silenceMs / 4,
    },
  }) as Server
  cutStalled(server, silenceMs)
  return server
}
