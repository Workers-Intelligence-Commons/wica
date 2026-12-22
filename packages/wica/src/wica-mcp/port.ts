// The Wica MCP (ADR 0017): the MCP server Wica exposes to other tools, so that they drive a
// person's agents. This file names what it needs from the rest of Wica.

import type { Authenticator, Principal } from '../auth/port.ts'
import type { Caller, Services } from '../services/port.ts'

export type WicaMcpOptions = {
  /** Tells who a request acts as; the Wica MCP serves only people, through a bearer token. */
  readonly authenticator: Authenticator
  readonly services: Pick<Services, 'callOfProgram'>
  /** The program a request comes from, as a caller whose calls carry `callId`. */
  readonly programOf: (principal: Principal, callId: string) => Caller
  readonly now: () => Date
  /** How long a client waits between two polls of a task. */
  readonly pollIntervalMs?: number
  /** How long `tasks/result` waits for a task to end before it gives up. */
  readonly resultWaitMs?: number
  /** Waits `ms`; given so a test drives the time. */
  readonly sleep?: (ms: number) => Promise<void>
}
