// The Hub MCP (ADR 0017): the MCP server the hub exposes to other tools, so that they drive a
// person's agents. This file names what it needs from the rest of the hub.

import type { Agents } from '../agents/port.ts'
import type { Authenticator } from '../auth/port.ts'
import type { Authorization } from '../authz/port.ts'
import type { SyncLog } from '../sync/port.ts'

export type HubMcpOptions = {
  /** Tells who a request acts as; the Hub MCP serves only people, through a bearer token. */
  readonly authenticator: Authenticator
  /** Decides each tool's action before it acts. */
  readonly authorization: Authorization
  readonly agents: Agents
  /** The streams' log, from which the conversations are read. */
  readonly log: SyncLog
  readonly now: () => Date
  /** How long a client waits between two polls of a task. */
  readonly pollIntervalMs?: number
  /** How long `tasks/result` waits for a task to end before it gives up. */
  readonly resultWaitMs?: number
  /** Waits `ms`; given so a test drives the time. */
  readonly sleep?: (ms: number) => Promise<void>
}
