// How a conversation is cut into turns (the wica-interface skill, "The whole conversation, in the
// order it happened"): what started each one, the steps of the work in order, what waits for the
// person, and the answer, which is the last thing the Wicamarade says. Pure, like the view it reads.

import type { Item } from '@workers-intelligence-commons/wica-client'
import {
  MODEL_CALL_META,
  type ModelCallMeta,
  TOOL_RUN_META,
  type ToolRunMeta,
} from '@workers-intelligence-commons/wica-client/api'
import type { Stopper } from '@workers-intelligence-commons/wica-client/api'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import { awaitingWords } from './another.ts'
import { say } from '../language/i18n.ts'
import { didWords, durationWords, stoppedWords } from './step-words.ts'
import { ownTool, readsOnly } from './tool-label.ts'
import { type ConversationView, type Entry, isRequest, type Request } from './view.ts'

type Of<T extends Entry['type']> = Extract<Entry, { type: T }>

/** One thing that happened during the work, under the key of its entry. */
export type Step = Of<
  'reasoning' | 'assistant' | 'tool' | 'answered' | 'failure' | 'interrupted' | 'compacted'
>

export type Turn = {
  readonly key: string
  /** What started it: a message of the person or of another Wicamarade, or a wake-up. */
  readonly start: Of<'person' | 'agent' | 'wake'> | null
  readonly steps: readonly Step[]
  /** What waits for the person, which never goes in a fold. */
  readonly requests: readonly Request[]
  /** What the Wicamarade says at the end; a reply may come in several parts. */
  readonly answer: readonly Of<'assistant'>[]
  /** The failure or the stop it ended on. */
  readonly ends: readonly Of<'failure' | 'interrupted'>[]
  /** Whether it is the last turn, and whether its work goes on. */
  readonly newest: boolean
  readonly running: boolean
}

const isStart = (entry: Entry | undefined): entry is NonNullable<Turn['start']> =>
  entry?.type === 'person' || entry?.type === 'agent' || entry?.type === 'wake'

function turnOf(entries: readonly Entry[], newest: boolean, working: boolean): Turn {
  const [first] = entries
  const start = isStart(first) ? first : null
  const requests = entries.filter(isRequest)
  const running = newest && working
  const steps: Step[] = entries.flatMap((entry) =>
    isRequest(entry) ||
    isStart(entry) ||
    // The answer that follows a question says it whole.
    (entry.type === 'tool' &&
      entry.tool === ASK_USER_TOOL &&
      entries.some((e) => e.key === `${entry.key}:answered`))
      ? []
      : [entry],
  )
  const ends: Of<'failure' | 'interrupted'>[] = []
  const answer: Of<'assistant'>[] = []
  if (!running)
    for (
      let last = steps.at(-1);
      last?.type === 'failure' || last?.type === 'interrupted';
      last = steps.at(-1)
    ) {
      ends.unshift(last)
      steps.pop()
    }
  // What it said before it asks something led to the question: the answer is still to come.
  if (requests.length === 0)
    for (let last = steps.at(-1); last?.type === 'assistant'; last = steps.at(-1)) {
      answer.unshift(last)
      steps.pop()
    }
  return {
    key: start?.key ?? `first:${first?.key}`,
    start,
    steps,
    requests,
    answer,
    ends,
    newest,
    running,
  }
}

export function turnsOf(view: ConversationView): readonly Turn[] {
  const pieces: Entry[][] = []
  for (const entry of view.entries) {
    if (isStart(entry) || pieces.length === 0) pieces.push([])
    pieces.at(-1)!.push(entry)
  }
  return pieces.map((piece, i) => turnOf(piece, i === pieces.length - 1, view.working))
}

/** Who stopped a turn, whether in the middle of a reply or while a step ran. */
export const stopperOf = (turn: Turn): Stopper | undefined =>
  [...turn.steps, ...turn.answer, ...turn.ends].flatMap((entry) =>
    (entry.type === 'reasoning' || entry.type === 'assistant' || entry.type === 'interrupted') &&
    entry.stopped !== undefined
      ? [entry.stopped]
      : [],
  )[0]

/** Whether a turn holds a reply that was stopped, which says so itself. */
export const hasStoppedReply = (turn: Turn): boolean =>
  [...turn.steps, ...turn.answer].some(
    (entry) => (entry.type === 'reasoning' || entry.type === 'assistant') && entry.stopped,
  )

/**
 * Whether a turn has a line of work. A note that the conversation was shortened is no work of the
 * Wicamarade's: alone, it stands in the turn as it is.
 */
export const hasWork = (turn: Turn): boolean =>
  turn.steps.some((s) => s.type !== 'compacted' && s.type !== 'interrupted')

/**
 * What a turn ended on, that its own words do not already say. A stop that landed while a step ran
 * is said on the closed line of the work, so the sentence under it would say it twice; a stopped
 * reply says so itself.
 */
export const endsDrawn = (turn: Turn): Turn['ends'] => {
  const lineSaysStop = hasWork(turn) && !turn.running && turn.requests.length === 0
  return turn.ends.filter(
    (entry) => entry.type !== 'interrupted' || !(hasStoppedReply(turn) || lineSaysStop),
  )
}

/** A step that went wrong; a call the person or a rule refused did not. */
export const wentWrong = (step: Step): boolean =>
  step.type === 'failure' ||
  (step.type === 'tool' && step.state === 'error' && step.refusedBy === null)

/** Whether a turn's work is open before the person touches it. */
export const opensByItself = (turn: Turn, view: ConversationView): boolean =>
  turn.running ||
  turn.requests.length > 0 ||
  (turn.newest && view.awaited.length > 0 && turn.answer.length === 0)

/** What the line of a turn's work says. */
export type WorkLine = {
  readonly title: string
  readonly summary: string | undefined
  /** What went wrong, which shows without opening anything. */
  readonly alert: string | undefined
}

export function workLine(
  turn: Turn,
  view: ConversationView,
  times: Times,
  nameOf: (conversationId: string) => string | null = () => null,
  /** Whether several people act there. */
  several = false,
): WorkLine {
  // What did not happen is not counted: a message that could not leave was not sent.
  const calls = turn.steps.filter((s) => s.type === 'tool')
  const tools = calls.filter(happened).map((s) => s.tool)
  const refused = calls.filter((s) => s.refusedBy !== null && s.refusedBy !== 'words').length
  const answered = turn.steps.filter((s) => s.type === 'answered').length
  const wrong = turn.steps.filter(wentWrong).length
  return {
    title: titleOf(turn, view, times, calls.length + answered > 0, nameOf, several),
    summary:
      turn.running && turn.requests.length > 0
        ? say('steps:meanwhile', { doing: nowWords(view) })
        : didWords(tools, answered, refused) || undefined,
    alert: wrong === 0 ? undefined : say('steps:failed', { count: wrong }),
  }
}

/** Whether a call did what its name says; one that only reads was made, even when it failed. */
const happened = (call: Of<'tool'>): boolean =>
  call.state === 'done' ||
  (call.state === 'elsewhere' && ownTool(call.tool) !== undefined) ||
  (call.state === 'error' && call.refusedBy === null && readsOnly(call.tool))

/** What the Wicamarade does now, without the dots of its live line. */
export const nowWords = (view: ConversationView) => (view.doing ?? '').replace(/…$/u, '')

function titleOf(
  turn: Turn,
  view: ConversationView,
  times: Times,
  acted: boolean,
  nameOf: (conversationId: string) => string | null,
  several: boolean,
): string {
  if (turn.requests.length > 0) return say('steps:waitsForYou')
  if (turn.running) return nowWords(view)
  const stopper = stopperOf(turn)
  if (stopper !== undefined) return stoppedWords(stopper, nameOf, several)
  const others = turn.newest && turn.answer.length === 0 ? awaitingWords(view.awaited) : null
  if (others !== null) return others
  const ms = times.turns.get(turn.key)
  const thought = turn.steps.every((s) => s.type === 'reasoning')
  if (thought && !acted) {
    const each = turn.steps.map((s) => times.steps.get(s.key))
    const known = each.every((t) => t !== undefined)
    return known
      ? say('steps:thoughtFor', { time: durationWords(each.reduce((sum, t) => sum + t, 0)) })
      : say('steps:thoughtFirst')
  }
  return ms === undefined
    ? say('steps:worked')
    : say('steps:workedFor', { time: durationWords(ms) })
}

/** The durations the journal holds; one that was not measured is absent. */
export type Times = {
  /** How long each turn worked, without the time it waited, by the turn's key. */
  readonly turns: ReadonlyMap<string, number>
  /** How long each thought took, by the key of its step. */
  readonly steps: ReadonlyMap<string, number>
}

const measured = <T>(item: Item, key: string): T | undefined =>
  (item.meta as Record<string, T> | undefined)?.[key]

const RESPONSE = new Set<Item['kind']>(['text', 'reasoning', 'tool_call'])

/**
 * The durations of `turns`, from what Wica measured of each model call and each run of a tool
 * (ADR 0011: the stored items are the source of truth, so every device reads the same). A turn
 * with one call or one run that was not measured has no duration rather than a false one.
 */
export function timesOf(items: readonly Item[], turns: readonly Turn[]): Times {
  const starts = new Set(turns.map((turn) => turn.key))
  const total = new Map<string, number>()
  const steps = new Map<string, number>()
  const unknown = new Set<string>()
  /** The calls whose result comes from elsewhere than a run: a person, another Wicamarade. */
  const elsewhere = new Set<string>()
  let turn = turns[0]?.key
  /** The model response being read, with what was measured of it. */
  let response: { call: ModelCallMeta | undefined; readonly thoughts: string[] } | undefined
  const add = (ms: number | undefined) => {
    if (turn === undefined) return
    if (ms === undefined) unknown.add(turn)
    else total.set(turn, (total.get(turn) ?? 0) + ms)
  }
  const endResponse = () => {
    if (response === undefined) return
    add(response.call?.durationMs)
    const [only, ...others] = response.thoughts
    const ms = response.call?.reasoningMs
    if (only !== undefined && others.length === 0 && ms !== undefined) steps.set(only, ms)
    response = undefined
  }
  items.forEach((item, i) => {
    if (RESPONSE.has(item.kind)) {
      response ??= { call: undefined, thoughts: [] }
      if (item.kind === 'reasoning' && item.text?.trim())
        response.thoughts.push(`thought:${items[i - 1]?.id ?? 'start'}`)
      response.call ??= measured<ModelCallMeta>(item, MODEL_CALL_META)
      if (item.kind === 'tool_call' && item.tool === ASK_USER_TOOL) elsewhere.add(item.callId)
      return
    }
    endResponse()
    if (starts.has(item.id)) turn = item.id
    if (item.kind === 'function_call' && item.tool === ASK_USER_TOOL) elsewhere.add(item.callId)
    if (item.kind === 'tool_running') elsewhere.add(item.callId)
    if (item.kind === 'permission' && item.answer === 'deny') elsewhere.add(item.callId)
    if (item.kind === 'model_failed' || item.kind === 'interrupted') add(undefined)
    if (item.kind === 'tool_result' && !elsewhere.has(item.callId))
      add(measured<ToolRunMeta>(item, TOOL_RUN_META)?.durationMs)
  })
  endResponse()
  for (const key of unknown) total.delete(key)
  return { turns: total, steps }
}

/** The durations of both, for turns and steps that have different keys. */
export const mergeTimes = (a: Times, b: Times): Times => ({
  turns: new Map([...a.turns, ...b.turns]),
  steps: new Map([...a.steps, ...b.steps]),
})

/** The words of a step that only show once it is open, for the room's search. */
export const hiddenWords = (step: Step): string => {
  switch (step.type) {
    case 'reasoning':
    case 'assistant':
    case 'failure':
      return step.text
    case 'answered':
      return `${step.question}\n${step.text}`
    case 'tool':
      return [JSON.stringify(step.input), ...(step.output ?? [])]
        .map((part) => (typeof part === 'string' ? part : part.type === 'text' ? part.text : ''))
        .join('\n')
    default:
      return ''
  }
}
