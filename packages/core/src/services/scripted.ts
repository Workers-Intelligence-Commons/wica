// The tools of an agent as the functions of a script it wrote (ADR 0076): each call goes through the
// services as one of the agent's does, under its rights and the rules, and is kept to act once.

import { listedTools, type ToolSpec, type ToolsPort } from '@workers-intelligence-commons/harness'
import { calledTool, FIND_TOOLS, USE_TOOL } from '@workers-intelligence-commons/wica-client/api'
import { Effect, Result } from 'effect'
import {
  type Caller,
  type CallOutcome,
  CUT_SHORT,
  type ReadRun,
  type Services,
  type Wait,
} from './contract.ts'
import { isRecord } from './schema.ts'
import { kindOfTool, serviceOf } from './tools.ts'

/** What a call of a script came to. */
export type Scripted =
  | {
      readonly type: 'done'
      readonly value: unknown
      /** The people other than the agent's owner who wrote what is in it (ADR 0082). */
      readonly readFrom?: readonly string[]
    }
  | {
      readonly type: 'failed'
      readonly message: string
      /** The call began earlier and never ended: nobody knows whether it acted. */
      readonly unknown?: true
    }
  /** The rules or the person refused it. */
  | { readonly type: 'refused'; readonly message: string }
  | { readonly type: 'waiting'; readonly wait: Wait }

const failed = (message: string): Scripted => ({ type: 'failed', message })

/** The text of a tool, as the object or the list it is the JSON of, when it is one. */
function valueOf(text: string): unknown {
  if (!/^\s*[[{]/u.test(text)) return text
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

/** What a tool that answers in its own way gave the script. */
function ofRun(run: ReadRun): Scripted {
  if (run.type !== 'done')
    return failed('it does not end at once, so a script cannot use it: wake up and call it then')
  const text = run.output
    .map((part) => (part.type === 'text' ? part.text : `[${part.type}]`))
    .join('')
  const { readFrom } = run
  return run.isError
    ? failed(text)
    : { type: 'done', value: valueOf(text), ...(readFrom ? { readFrom } : {}) }
}

function ofOutcome(outcome: CallOutcome): Scripted {
  switch (outcome.type) {
    case 'done':
      return {
        type: 'done',
        value: outcome.value ?? null,
        ...(outcome.readFrom ? { readFrom: outcome.readFrom } : {}),
      }
    case 'refused': {
      const { error, reason } = outcome.refusal
      if (reason === CUT_SHORT) return { type: 'failed', message: reason, unknown: true }
      const message = reason === undefined ? error : `${error}: ${reason}`
      return { type: error === 'Forbidden' ? 'refused' : 'failed', message }
    }
    case 'ran':
      return ofRun(outcome.tool)
    case 'waiting':
      return outcome
  }
}

export function scriptedCalls(options: {
  readonly services: () => Services
  /** Every tool of the agent. */
  readonly tools: ToolsPort
  readonly conversationId: string
  readonly callerOf: (callId: string) => Caller
  readonly now: () => Date
}) {
  let listed: Promise<ReadonlyMap<string, ToolSpec>> | undefined
  const specs = async () => {
    const found = await Effect.runPromise(Effect.result(options.tools.list(options.conversationId)))
    if (Result.isFailure(found)) throw new Error('the tools could not be listed')
    return new Map(listedTools(found.success).map((spec) => [spec.name, spec]))
  }
  return async (
    callId: string,
    called: string,
    given: unknown,
    signal: AbortSignal,
  ): Promise<Scripted> => {
    const { tool: name, input } = calledTool(called, given)
    // Unwrapped once more by the tool itself, the inner call would pass for one of the agent's turn.
    if (name === USE_TOOL) return failed(`it uses any tool but itself`)
    if (!isRecord(input ?? {})) return failed('it takes one object, such as { query: "…" }')
    const way = { mode: 'awaited' as const, at: options.now().toISOString(), signal }
    const services = options.services()
    const service = services.all.get(name)
    if (service && service.kind !== 'answer')
      return ofOutcome(await services.call(options.callerOf(callId), name, input ?? {}, way))
    const tools = await (listed ??= specs())
    const spec = tools.get(name)
    if (!spec) {
      const names = [...tools.keys()].toSorted().join(', ')
      return failed(`you have no tool ${name}. You have ${names}, and those find_wica_tools gives`)
    }
    const ruled = { tool: name, annotations: spec.annotations ?? {}, meta: spec.meta ?? {} }
    // The tools of a Connector wait for the person until a rule answers, reading or not, as they
    // do in a conversation.
    const kind = name === FIND_TOOLS ? 'read' : (kindOfTool(ruled) ?? 'change')
    const came = ofOutcome(
      await services.call(
        options.callerOf(callId),
        serviceOf(options.tools, kind, ruled),
        input ?? {},
        way,
      ),
    )
    // One that says it only reads left nothing to look for.
    return came.type === 'failed' && ruled.annotations.readOnlyHint === true
      ? failed(came.message)
      : came
  }
}
