// The public API of the hub (ADR 0008): every action as JSON over HTTP, and every stream read from
// a position, over HTTP or a WebSocket. Its protocol lives in the published client
// (`@workers-intelligence-commons/wica-hub-client/api`); this file names what the API needs from
// the rest of the hub, which the composition root gives it.

import type { UpgradeWebSocket } from 'hono/ws'
import type { Agents } from '../agents/port.ts'
import type { Authenticator } from '../auth/port.ts'
import type { Consents } from '../consent/port.ts'
import type { Secrets } from '../secrets/port.ts'
import type { ServerSocket, StreamRights, SyncLog } from '../sync/port.ts'

/** The server side of one stream's socket, as the sync module serves it. */
export type StreamConnection = { receive(text: string): void; closed(): void }

/** Serves streams to sockets whose viewer is already authenticated: the sync module's server. */
export interface StreamServer {
  /** With `credential`, each check of the rights also checks the reader's credential. */
  accept(
    viewer: string,
    stream: string,
    socket: ServerSocket,
    credential?: () => Promise<boolean | null>,
  ): StreamConnection
}

export type ApiOptions = {
  readonly authenticator: Authenticator
  readonly agents: Agents
  /** The hub's clock, which dates consents. */
  readonly now: () => Date
  /** The streams' log, which HTTP reads use. */
  readonly log: SyncLog
  /** Who may read which stream; the same rights the stream server checks. */
  readonly rights: StreamRights
  /** Absent, the API serves streams over HTTP only. */
  readonly sockets?: {
    readonly server: StreamServer
    /** The platform's WebSocket upgrade, which the composition root chooses. */
    readonly upgradeWebSocket: UpgradeWebSocket
  }
  /** The person's secrets, written and never read back; absent, the API answers `NotOffered`. */
  readonly secrets?: Pick<Secrets, 'list' | 'write' | 'remove'>
  /**
   * The association's texts, the contributor setting and the contributions; absent, the hub
   * shows none, as a self-hosted hub.
   */
  readonly consents?: Consents
  /** The path of the agents' webhook addresses, joined to the hub's origin with the token. */
  readonly webhookPath?: (token: string) => string
}
