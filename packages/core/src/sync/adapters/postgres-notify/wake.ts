import { fail, ok, type Result } from '../../../result.ts'
import type { Wake, WakeEvent, WakeFailure } from '../../port.ts'
import { inProcessWake } from '../in-process/wake.ts'

/**
 * The two operations of a Postgres client this adapter uses; postgres.js and PGlite each give
 * them under other names, and the composition root adapts them.
 */
export interface PostgresNotifications {
  /** Runs `LISTEN channel` and calls `onPayload` with each payload, until the returned function. */
  listen(channel: string, onPayload: (payload: string) => void): Promise<() => Promise<void>>
  /** Runs `pg_notify(channel, payload)`. */
  notify(channel: string, payload: string): Promise<void>
}

/** Postgres refuses a NOTIFY payload of 8000 bytes or more. */
const maxPayloadBytes = 7999

const isEvent = (value: unknown): value is { stream: string; event: WakeEvent } =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as { stream?: unknown }).stream === 'string' &&
  typeof (value as { event?: { kind?: unknown } }).event?.kind === 'string'

/**
 * Wakes the listeners of every server process that shares one Postgres, through `LISTEN/NOTIFY` on
 * one channel. Each process listens once and hands the events to its own listeners.
 */
export async function postgresWake(
  pg: PostgresNotifications,
  channel = 'wica_sync',
): Promise<Result<{ wake: Wake; close: () => Promise<void> }, WakeFailure>> {
  const local = inProcessWake()
  let unlisten: () => Promise<void>
  try {
    unlisten = await pg.listen(channel, (payload) => {
      let message: unknown
      try {
        message = JSON.parse(payload)
      } catch {
        return
      }
      if (isEvent(message)) void local.notify(message.stream, message.event)
    })
  } catch (cause) {
    return fail({ _tag: 'WakeUnavailable', cause })
  }
  const wake: Wake = {
    async notify(stream, event) {
      const payload = JSON.stringify({ stream, event })
      if (new TextEncoder().encode(payload).length > maxPayloadBytes)
        return fail({ _tag: 'WakeUnavailable', cause: new Error('the wake event is too large') })
      try {
        await pg.notify(channel, payload)
        return ok(undefined)
      } catch (cause) {
        return fail({ _tag: 'WakeUnavailable', cause })
      }
    },
    listen: (stream, listener) => local.listen(stream, listener),
  }
  return ok({ wake, close: () => unlisten() })
}
