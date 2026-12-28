// What one Wicamarade says to another, as a person reads it. The SDK's lineage tools wrap a task or
// a question in lines meant for the model: which conversation sent it, and how to answer. The room
// shows the task or the question alone, under the name of who sent it, and the whole text stays in
// the room's full text. Pure.

import type { Item } from '@workers-intelligence-commons/wica-client'

/** The tools that leave a Wicamarade waiting for another one's answer. */
export const GIVE_TASK = 'create_child'
export const ASK_ANOTHER = 'ask'

/** What a Wicamarade received from another one. */
export type FromAnother = {
  readonly kind: 'task' | 'question' | 'message'
  readonly text: string
}

const TASK =
  /^Task from conversation "[^"]*", which created you:\n\n([\s\S]*)\n\nWhen you are done, report your result\. Reply with the answer tool, giving conversation "[^"]*" and question "[^"]*"\.$/u
const QUESTION =
  /^Question from conversation "[^"]*":\n\n([\s\S]*)\n\nReply with the answer tool, giving conversation "[^"]*" and question "[^"]*"\.$/u

/** The task or the question inside the text a Wicamarade received; any other text is as it came. */
export function fromAnother(text: string): FromAnother {
  const task = TASK.exec(text)?.[1]
  if (task !== undefined) return { kind: 'task', text: task }
  const question = QUESTION.exec(text)?.[1]
  if (question !== undefined) return { kind: 'question', text: question }
  return { kind: 'message', text }
}

/**
 * The program that wrote a message, as Wica names it in the conversation (ADR 0056), such as
 * `Program “Garden script”` for `program “Garden script”`; `null` for what a Wicamarade wrote.
 */
export const programOf = (from: string): string | null =>
  /^program[ “]/u.test(from) ? `P${from.slice(1)}` : null

/** Who sent it and what it is, as the label over the text says it. */
export function senderLabel(kind: FromAnother['kind'], sender: string | null): string {
  const who = sender ?? 'Another Wicamarade'
  switch (kind) {
    case 'task':
      return `${who} gave this task`
    case 'question':
      return `${who} asks`
    case 'message':
      return `${who} says`
  }
}

/** Who asks the person, with those the Wicamarade asks for when they are not its owner. */
export function asksFor(from: string, askedBy: readonly string[] = []): string {
  const [last, ...others] = askedBy.toReversed()
  if (last === undefined) return from
  return `${from}, for ${others.length === 0 ? last : `${others.toReversed().join(', ')} and ${last}`}`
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
  for (const item of items) {
    if (item.kind === 'tool_call' && (item.tool === GIVE_TASK || item.tool === ASK_ANOTHER))
      open.set(item.callId, {
        callId: item.callId,
        name: item.tool === GIVE_TASK ? wordIn(item.input, 'name') : null,
        reference:
          item.tool === GIVE_TASK
            ? item.callId
            : (wordIn(item.input, 'conversation') ?? item.callId),
        holds: item.mode === 'awaited',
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
  if (rest.length > 0) return `Waits for ${awaited.length} others`
  return `Waits for ${first.name ?? 'another Wicamarade'}`
}
