// The messages of a sync stream's WebSocket (ADR 0011). Wica serves this protocol and the client
// speaks it, so it lives in the published client and Wica imports it from here.

export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json }

/** The value an entry of a stream holds under its key. */
export type Entry = { readonly key: string; readonly value: Json }

/**
 * One numbered change of a stream. Positions start at 1 and follow each other without holes; a
 * stream that never changed is at position 0.
 */
export type Change =
  | { readonly position: number; readonly key: string; readonly op: 'put'; readonly value: Json }
  | { readonly position: number; readonly key: string; readonly op: 'delete' }

/**
 * Why Wica closed a stream. `unavailable` passes; `reauthenticate` means the credential the
 * socket opened with no longer holds, such as an expired access token, so the client opens a new
 * socket with a fresh one; `forbidden` holds until rights change.
 */
export type CloseReason = 'forbidden' | 'unavailable' | 'reauthenticate'

/**
 * What the client sends. `open` starts reading after `after`, or from a reload when `after` is
 * `null`; a later `open` replaces the earlier one. Every message Wica sends for that reading
 * carries its `attempt`, so the client tells it from the answers to an earlier `open`.
 */
export type ClientMessage =
  | { readonly t: 'open'; readonly attempt: number; readonly after: number | null }
  | { readonly t: 'ping' }

/**
 * What Wica sends.
 * - `reload`: the whole state at `head`, in `parts` messages numbered from 0.
 * - `changes`: changes in order, each right after the one before it. The first answer to an
 *   `open` from a client already up to date holds none.
 * - `live` and `live-end`: text that streams while the model writes, its reply and its reasoning
 *   each on their own channel (`replyChannel`, `reasoningChannel`). It is never the source of
 *   truth and may be dropped; `offset` places `text` in the channel's text.
 * - `pong`: answers a ping. `sent` is the last position Wica sent for `attempt`, and `live` the
 *   channels still streaming.
 * - `closed`: Wica stopped the reading of `attempt`.
 */
export type WicaMessage =
  | {
      readonly t: 'reload'
      readonly attempt: number
      readonly head: number
      readonly part: number
      readonly parts: number
      readonly entries: readonly Entry[]
    }
  | { readonly t: 'changes'; readonly attempt: number; readonly changes: readonly Change[] }
  | {
      readonly t: 'live'
      readonly attempt: number
      readonly channel: string
      readonly offset: number
      readonly text: string
    }
  | { readonly t: 'live-end'; readonly attempt: number; readonly channel: string }
  | {
      readonly t: 'pong'
      readonly attempt: number | null
      readonly sent: number | null
      readonly live: readonly string[]
    }
  | { readonly t: 'closed'; readonly attempt: number; readonly reason: CloseReason }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

const isEntry = (value: unknown): value is Entry =>
  isRecord(value) && typeof value.key === 'string' && 'value' in value

const isChange = (value: unknown): value is Change =>
  isRecord(value) &&
  isCount(value.position) &&
  typeof value.key === 'string' &&
  (value.op === 'delete' || (value.op === 'put' && 'value' in value))

function parse(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text)
    return isRecord(value) ? value : null
  } catch {
    return null
  }
}

/** The message `text` carries, or `null` when it is not a client message. */
export function parseClientMessage(text: string): ClientMessage | null {
  const m = parse(text)
  if (m === null) return null
  if (m.t === 'ping') return { t: 'ping' }
  if (m.t === 'open' && isCount(m.attempt) && (m.after === null || isCount(m.after)))
    return { t: 'open', attempt: m.attempt, after: m.after }
  return null
}

/** The message `text` carries, or `null` when it is not a server message. */
export function parseWicaMessage(text: string): WicaMessage | null {
  const m = parse(text)
  if (m === null) return null
  switch (m.t) {
    case 'reload':
      return isCount(m.attempt) &&
        isCount(m.head) &&
        isCount(m.part) &&
        isCount(m.parts) &&
        m.part < m.parts &&
        Array.isArray(m.entries) &&
        m.entries.every(isEntry)
        ? (m as WicaMessage)
        : null
    case 'changes':
      return isCount(m.attempt) && Array.isArray(m.changes) && m.changes.every(isChange)
        ? (m as WicaMessage)
        : null
    case 'live':
      return isCount(m.attempt) &&
        typeof m.channel === 'string' &&
        isCount(m.offset) &&
        typeof m.text === 'string'
        ? (m as WicaMessage)
        : null
    case 'live-end':
      return isCount(m.attempt) && typeof m.channel === 'string' ? (m as WicaMessage) : null
    case 'pong':
      return (m.attempt === null || isCount(m.attempt)) &&
        (m.sent === null || isCount(m.sent)) &&
        Array.isArray(m.live) &&
        m.live.every((c) => typeof c === 'string')
        ? (m as WicaMessage)
        : null
    case 'closed':
      return isCount(m.attempt) &&
        (m.reason === 'forbidden' || m.reason === 'unavailable' || m.reason === 'reauthenticate')
        ? (m as WicaMessage)
        : null
    default:
      return null
  }
}

/**
 * The stream of a journal of a conversation, one entry per item keyed by the item's identifier.
 * Name a journal with `journalId`: the first journal of a conversation has the conversation's
 * identifier.
 */
export const conversationStream = (journal: string): string => `conversation:${journal}`

/** The stream of the shelf of a room (ADR 0073), one entry per thing, keyed by its identifier. */
export const shelfStream = (room: string): string => `shelf:${room}`

/**
 * The identifier of a conversation's journal after `rewrites` rewrites by the person (ADR 0033):
 * the conversation's own identifier before the first, then `<id>~<rewrites>`. Only the last one is
 * shown and continued.
 */
export const journalId = (conversationId: string, rewrites: number): string =>
  rewrites === 0 ? conversationId : `${conversationId}~${rewrites}`

/**
 * The seat of `agentId` in the channel `channelId`: the agent's own conversation of the channel,
 * which holds what it asks the person (ADR 0057). One per agent and channel.
 */
export const seatId = (channelId: string, agentId: string): string => `${channelId}:${agentId}`

/** The conversation and the rewrite a journal identifier names, as `journalId` builds it. */
export function journalOf(journal: string): {
  readonly conversationId: string
  readonly rewrites: number
} {
  const found = /^(.+)~(\d+)$/u.exec(journal)
  return found
    ? { conversationId: found[1] as string, rewrites: Number(found[2]) }
    : { conversationId: journal, rewrites: 0 }
}

/**
 * The live channel of the reply, or of the reasoning, that a model writes after the item `after`,
 * the last one of the journal; `undefined` when the journal holds none.
 */
export const replyChannel = (after: string | undefined): string => `after:${after ?? 'start'}`
export const reasoningChannel = (after: string | undefined): string =>
  `reasoning-after:${after ?? 'start'}`
export const isReasoningChannel = (channel: string): boolean =>
  channel.startsWith('reasoning-after:')

/** The index stream of a person: their agents and settings. */
export const indexStream = (personId: string): string => `index:${personId}`
