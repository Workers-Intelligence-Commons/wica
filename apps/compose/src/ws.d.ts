// The part of `ws` this application uses, which ships no types of its own.
declare module 'ws' {
  import type { WebSocketServerLike } from '@hono/node-server'

  export const WebSocketServer: new (options: { noServer: true }) => WebSocketServerLike
}
