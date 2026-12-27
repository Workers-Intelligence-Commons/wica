import type { FrameSocket } from '@workers-intelligence-commons/wica-core/protocol'

export type SocketEvents = {
  readonly open: () => void
  readonly bytes: (bytes: Uint8Array<ArrayBuffer>) => void
  readonly close: (code: number, reason: string) => void
}

/**
 * Opens a socket to `url`, offering `protocols` as its WebSocket subprotocols. The events arrive
 * until `close`, which arrives once.
 */
export type OpenSocket = (
  url: string,
  protocols: readonly string[],
  events: SocketEvents,
) => FrameSocket

/** A socket over the runtime's standard WebSocket, which Bun, Node and browsers offer. */
export const openWebSocket: OpenSocket = (url, protocols, events) => {
  const socket = new WebSocket(url, [...protocols])
  socket.binaryType = 'arraybuffer'
  let closed = false
  const close = (code: number, reason: string) => {
    if (closed) return
    closed = true
    events.close(code, reason)
  }
  socket.addEventListener('open', () => events.open())
  socket.addEventListener('message', (event) => {
    // Every frame is binary (ADR 0046): a text message is none, and the wire refuses it.
    events.bytes(event.data instanceof ArrayBuffer ? new Uint8Array(event.data) : new Uint8Array(0))
  })
  socket.addEventListener('close', (event) => close(event.code, event.reason))
  socket.addEventListener('error', () => close(1006, 'connection failed'))
  return {
    send: (bytes) => socket.send(bytes),
    close: (code, reason) => {
      try {
        socket.close(code, reason)
      } finally {
        close(code ?? 1000, reason ?? '')
      }
    },
  }
}

/**
 * The WebSocket address where `machineId` connects to a server, from Wica's address. The address
 * names the machine so that a server such as Cloudflare's routes the socket to where the machine's
 * connection lives before the handshake proves who connects.
 */
export function connectUrl(wica: string, machineId: string): string {
  const url = new URL(
    `machines/connect/${encodeURIComponent(machineId)}`,
    wica.endsWith('/') ? wica : `${wica}/`,
  )
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}
