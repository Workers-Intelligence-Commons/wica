import type { Connect } from './follower.ts'

/**
 * Connects to `url(stream)` through `open`, the platform's `WebSocket` by default. A platform that
 * sends a credential with the socket, such as a bearer header in React Native or Bun, passes its
 * own `open`. Messages sent before the socket opens are dropped: the follower sends nothing it
 * needs before `open`.
 */
export function webSocketConnect(
  url: (stream: string) => string,
  open: (url: string) => WebSocket = (address) => new WebSocket(address),
): Connect {
  return (stream, handlers) => {
    const socket = open(url(stream))
    let closed = false
    const close = () => {
      if (closed) return
      closed = true
      handlers.close()
    }
    socket.addEventListener('open', () => handlers.open())
    socket.addEventListener('message', (event) => {
      if (typeof event.data === 'string') handlers.message(event.data)
    })
    socket.addEventListener('close', close)
    socket.addEventListener('error', close)
    return {
      send(text) {
        if (socket.readyState === WebSocket.OPEN) socket.send(text)
      },
      close() {
        closed = true
        socket.close()
      },
    }
  }
}
