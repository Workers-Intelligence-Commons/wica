// The public API of Wica (ADR 0008): every action as JSON over HTTP, and every stream read from
// a position, over HTTP or a WebSocket. Its protocol lives in the published client
// (`@workers-intelligence-commons/wica-client/api`); this file names what the API needs from
// the rest of Wica, which the composition root gives it.

import type { UpgradeWebSocket } from 'hono/ws'
import type { Agents } from '../agents/port.ts'
import type { Authenticator, Principal } from '../auth/port.ts'
import type { Authorization } from '../authz/port.ts'
import type { Consents } from '../consent/port.ts'
import type { Secrets } from '../secrets/port.ts'
import type { ModelAccess } from '../models/port.ts'
import type { Result } from '../result.ts'
import type { ServerSocket, StreamRights, SyncLog } from '../sync/port.ts'

/** The server side of one stream's socket, as the sync module serves it. */
export type StreamConnection = { receive(text: string): void; closed(): void }

/** Serves streams to sockets whose viewer is already authenticated: the sync module's server. */
export interface StreamServer {
  /** With `credential`, each check of the rights also checks the reader's credential. */
  accept(
    viewer: Principal,
    stream: string,
    socket: ServerSocket,
    credential?: () => Promise<boolean | null>,
  ): StreamConnection
}

export type ApiOptions = {
  /**
   * The interface's page of the notifications, where a confirmed address leads;
   * `interfacePages.notifications` when absent.
   */
  readonly notificationsPage?: string
  readonly authenticator: Authenticator
  /** Decides every route before it acts. */
  readonly authorization: Authorization
  readonly agents: Agents
  /** Whether a message's model is one its agent's access reaches. */
  readonly models: Pick<ModelAccess, 'reaches'>
  /** Wica's clock, which dates consents. */
  readonly now: () => Date
  /** The streams' log, which HTTP reads use. */
  readonly log: SyncLog
  /** Who may read which stream; the same rights the stream server checks. */
  readonly rights: StreamRights<Principal>
  /** Absent, the API serves streams over HTTP only. */
  readonly sockets?: {
    readonly server: StreamServer
    /** The platform's WebSocket upgrade, which the composition root chooses. */
    readonly upgradeWebSocket: UpgradeWebSocket
  }
  /** The person's secrets, written and never read back; absent, the API answers `NotOffered`. */
  readonly secrets?: Pick<Secrets, 'list' | 'write' | 'remove'>
  /**
   * The association's texts, the contributor setting and the contributions; absent, Wica
   * shows none, as a self-hosted instance.
   */
  readonly consents?: Consents
  /** The path of the agents' webhook addresses, joined to Wica's origin with the token. */
  readonly webhookPath?: (token: string) => string
  /**
   * Counts one message of a guest today, sent by `request`: `false` when the guest, or its
   * browser, has reached its daily count.
   * Absent, guests send nothing.
   */
  readonly guestMessage?: (
    guestId: string,
    request: Request,
  ) => Promise<Result<boolean, { readonly _tag: string }>>
}
