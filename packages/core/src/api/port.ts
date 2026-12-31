// The public API of Wica (ADR 0008): every action as JSON over HTTP, and every stream read from
// a position, over HTTP or a WebSocket. Its protocol lives in the published client
// (`@workers-intelligence-commons/wica-client/api`); this file names what the API needs from
// the rest of Wica, which the composition root gives it.

import type { UpgradeWebSocket } from 'hono/ws'
import type { Authenticator, Principal } from '../auth/port.ts'
import type { ServiceEntry } from '../services/port.ts'
import type { ReaderCredential, ServerSocket, StreamRights, SyncLog } from '../sync/port.ts'

/** The server side of one stream's socket, as the sync module serves it. */
export type StreamConnection = { receive(text: string): void; closed(): void }

/** Serves streams to sockets whose viewer is already authenticated: the sync module's server. */
export interface StreamServer {
  /** With `credential`, each check of the rights also checks the reader's credential. */
  accept(
    viewer: Principal,
    stream: string,
    socket: ServerSocket,
    credential?: ReaderCredential,
  ): StreamConnection
}

export type ApiOptions = {
  /**
   * The interface's page of the notifications, where a confirmed address leads;
   * `interfacePages.notifications` when absent.
   */
  readonly notificationsPage?: string
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
  /** The streams' log as readers outside Wica see it, which HTTP reads use. */
  readonly log: Pick<SyncLog, 'read' | 'snapshot'>
  /** Who may read which stream; the same rights the stream server checks. */
  readonly rights: StreamRights<Principal>
  /** Absent, the API serves streams over HTTP only. */
  readonly sockets?: {
    readonly server: StreamServer
    /** The platform's WebSocket upgrade, which the composition root chooses. */
    readonly upgradeWebSocket: UpgradeWebSocket
  }
}
