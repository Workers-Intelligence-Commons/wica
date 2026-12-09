// The public API of Wica (ADR 0008): every action as JSON over HTTP, and every stream read from
// a position, over HTTP or a WebSocket. Its protocol lives in the published client
// (`@workers-intelligence-commons/wica-client/api`); this file names what the API needs from
// the rest of Wica, which the composition root gives it.

import type { AgentResourcesView } from '@workers-intelligence-commons/wica-client/api'
import type { UpgradeWebSocket } from 'hono/ws'
import type { OrgStore } from '../orgs/port.ts'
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
  /** The roles of each person, for the route helpers of the authorization. */
  readonly orgs: Pick<OrgStore, 'viewer'>
  /**
   * Counts one message of the person today, sent by `request`, under a daily count of `limit` the
   * rules give them, such as a guest's: `false` when the person, or their browser, reached it.
   * Absent, nobody with such a limit sends anything.
   */
  readonly countMessage?: (
    personId: string,
    limit: number,
    request: Request,
  ) => Promise<Result<boolean, { readonly _tag: string }>>
  /** What a person may give their agents of each kind beside Connectors (ADR 0040). */
  readonly grantable: (
    personId: string,
  ) => Promise<Result<AgentResourcesView, { readonly _tag: string }>>
}
