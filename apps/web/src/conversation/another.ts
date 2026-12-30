// What a room says of the Wicamarades that talk to each other: who sent a task or a question, and
// whose answer one waits for. Pure.

import type { Item } from '@workers-intelligence-commons/wica-client'
import { isCall } from '@workers-intelligence-commons/wica-client/api'
import type { FromAnother } from '@workers-intelligence-commons/wica-client/said'
import { listed } from '../language/format.ts'
import { say } from '../language/i18n.ts'

/** The tools that leave a Wicamarade waiting for another one's answer. */
export const GIVE_TASK = 'create_child'
export const ASK_ANOTHER = 'ask'

/**
 * The program that wrote a message, as Wica names it in the conversation (ADR 0056), such as
 * `Program “Garden script”` for `program “Garden script”`; `null` for what a Wicamarade wrote.
 */
export const programOf = (from: string): string | null =>
  /^program[ “]/u.test(from)
    ? say('conversation:program', { rest: from.slice('program'.length) })
    : null

/** Who sent it and what it is, as the label over the text says it. */
export function senderLabel(kind: FromAnother['kind'], sender: string | null): string {
  const who = sender ?? say('conversation:anotherWicamarade')
  switch (kind) {
    case 'task':
      return say('conversation:gaveTask', { who })
    case 'question':
      return say('conversation:asks', { who })
    case 'message':
      return say('conversation:says', { who })
  }
}

/** Who asks the person, with those the Wicamarade asks for when they are not its owner. */
export function asksFor(from: string, askedBy: readonly string[] = []): string {
  return askedBy.length === 0 ? from : say('conversation:asksFor', { from, who: listed(askedBy) })
}

/** A Wicamarade whose answer another one waits for. */
export type Awaited = {
  readonly callId: string
  /** The name it was given when it was started, `null` when it was there before. */
  readonly name: string | null
  /** What the call calls it: an identifier, or the call that started it. */
  readonly reference: string
  /** Whether the Wicamarade does nothing else until the answer comes, so stopping it has a use. */
  readonly holds: boolean
}

const wordIn = (input: unknown, key: string): string | null => {
  const value = (input as Record<string, unknown> | null)?.[key]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

/** The answers a conversation waits for from others, in the order it asked for them. */
export function awaitedIn(items: readonly Item[]): Awaited[] {
  const open = new Map<string, Awaited>()
  const waiting = new Set<string>()
  /** The scripts the Wicamarade does nothing else than wait for. */
  const held = new Set<string>()
  for (const item of items) {
    if (item.kind === 'tool_call' && item.mode === 'awaited') held.add(item.callId)
    if (isCall(item) && (item.tool === GIVE_TASK || item.tool === ASK_ANOTHER))
      open.set(item.callId, {
        callId: item.callId,
        name: item.tool === GIVE_TASK ? wordIn(item.input, 'name') : null,
        reference:
          item.tool === GIVE_TASK
            ? item.callId
            : (wordIn(item.input, 'conversation') ?? item.callId),
        holds: held.has(item.kind === 'function_call' ? item.within : item.callId),
      })
    // The call reached the other one: until then it may still wait for the person to allow it.
    else if (item.kind === 'tool_running') waiting.add(item.callId)
    else if (item.kind === 'tool_outcome' || (item.kind === 'tool_result' && item.receipt !== true))
      open.delete(item.callId)
  }
  return [...open.values()].filter((asked) => waiting.has(asked.callId))
}

/** The row of the one that is awaited, whether named by its identifier or by the call. */
export const awaitedRow = <R extends { readonly id: string }>(
  asked: Awaited,
  conversationId: string,
  rows: readonly R[],
): R | undefined =>
  rows.find((row) => row.id === asked.reference) ??
  rows.find((row) => row.id === `${conversationId}/${asked.reference}`)

/** What a row or a door says of a Wicamarade that waits for others. */
export function awaitingWords(awaited: readonly Awaited[]): string | null {
  const [first, ...rest] = awaited
  if (first === undefined) return null
  if (rest.length > 0) return say('conversation:waitsForOthers', { count: awaited.length })
  return first.name === null
    ? say('conversation:waitsForAnother')
    : say('conversation:waitsFor', { name: first.name })
}
