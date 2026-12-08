import type { FrameSocket } from '../protocol/wire.ts'

export type SocketEvents = {
  readonly open: () => void
  readonly text: (text: string) => void
  readonly close: (code: number, reason: string) => void
}

/** Opens a socket to `url`. The events arrive until `close`, which arrives once. */
export type OpenSocket = (url: string, events: SocketEvents) => FrameSocket

/** A socket over the runtime's standard WebSocket, which Bun, Node and browsers offer. */
export const openWebSocket: OpenSocket = (url, events) => {
  const socket = new WebSocket(url)
  let closed = false
  const close = (code: number, reason: string) => {
    if (closed) return
    closed = true
    events.close(code, reason)
  }
  socket.addEventListener('open', () => events.open())
  socket.addEventListener('message', (event) => {
    if (typeof event.data === 'string') events.text(event.data)
  })
  socket.addEventListener('close', (event) => close(event.code, event.reason))
  socket.addEventListener('error', () => close(1006, 'connection failed'))
  return {
    send: (text) => socket.send(text),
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
