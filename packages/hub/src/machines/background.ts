// Background calls on machines, kept in the storage until their outcome reaches their conversation,
// so that a restart of the hub loses none (ADR 0012). A call waits for its machine up to its
// deadline. After a restart, a call that never reached its machine waits again, and a call the
// machine had received ends with a failure that says it may have acted, because its answer went
// to the process that stopped.

import type { Part } from '@workers-intelligence-commons/harness'
import { toParts } from '@workers-intelligence-commons/harness/mcp'
import { fail, ok, type Result } from '../result.ts'
import { callMachinesTool, type MachinesToolDeps } from './mcp.ts'
import type { BackgroundCall, StorageUnavailable } from './port.ts'

export type BackgroundMachineCallsDeps = MachinesToolDeps & {
  readonly now: () => Date
  /**
   * Delivers the end of a background call to the conversation that made it; a result that is not
   * `ok`, or a throw, means it was not delivered.
   */
  readonly outcome: (
    conversationId: string,
    callId: string,
    output: readonly Part[],
    isError: boolean,
  ) => Promise<{ readonly ok: boolean } | undefined>
  /** Keeps a background call going after the request that started it ended. */
  readonly background: (work: Promise<unknown>) => void
}

export type BackgroundMachineCalls = {
  /**
   * Keeps the call, then runs it in the background. A call already kept under the same
   * conversation and identifier is not run a second time. Fails when the call cannot be kept,
   * and then nothing ran.
   */
  start(
    call: Omit<BackgroundCall, 'createdAt' | 'sentAt'>,
  ): Promise<Result<void, StorageUnavailable>>
  /**
   * Takes up every kept call this process does not run, as at the start of the hub, and resolves
   * with how many it took up. With `owner`, takes up only the calls on that person's machines.
   */
  resume(owner?: string): Promise<Result<number, StorageUnavailable>>
}

/** What a conversation learns of a call whose answer the hub lost by restarting. */
export const LOST_ANSWER =
  'The hub restarted while the machine ran this call, so its result is lost; the machine may have acted.'

/** Tries to deliver an outcome this many times before giving up. */
const DELIVERY_TRIES = 3

const keyOf = (call: Pick<BackgroundCall, 'conversationId' | 'callId'>) =>
  JSON.stringify([call.conversationId, call.callId])

export function backgroundMachineCalls(deps: BackgroundMachineCallsDeps): BackgroundMachineCalls {
  const { store, now } = deps
  /** The calls this process runs, by conversation and call identifier. */
  const running = new Set<string>()

  const execute = async (
    call: BackgroundCall,
  ): Promise<{ output: readonly Part[]; isError: boolean }> => {
    if (call.sentAt !== null)
      return { output: [{ type: 'text', text: LOST_ANSWER }], isError: true }
    try {
      const result = await callMachinesTool(
        deps,
        { owner: call.owner, conversationId: call.conversationId },
        {
          name: call.tool,
          input: call.input,
          mode: { kind: 'background', deadline: call.deadline },
          beforeSend: async () =>
            (await store.markBackgroundCallSent(call.conversationId, call.callId, now())).ok,
        },
      )
      return { output: await toParts(result), isError: result.isError === true }
    } catch (error) {
      // The conversation waits for an outcome: a call that broke still gives one.
      const text = `The call on the machine failed: ${String(error)}`
      return { output: [{ type: 'text', text }], isError: true }
    }
  }

  /**
   * Runs a kept call to its end. Its record is forgotten once the outcome is delivered; an outcome
   * that never went through leaves it, so that the next start of the hub tells the conversation.
   */
  const run = (call: BackgroundCall): void => {
    const key = keyOf(call)
    running.add(key)
    deps.background(
      (async () => {
        try {
          const { output, isError } = await execute(call)
          await deliver(deps, call.conversationId, call.callId, output, isError)
          await store.removeBackgroundCall(call.conversationId, call.callId)
        } finally {
          running.delete(key)
        }
      })(),
    )
  }

  return {
    async start(call) {
      const kept: BackgroundCall = { ...call, createdAt: now(), sentAt: null }
      const recorded = await store.recordBackgroundCall(kept)
      if (!recorded.ok) return recorded
      if (recorded.value.created) run(kept)
      return ok(undefined)
    },
    async resume(owner) {
      const kept = await store.backgroundCalls()
      if (!kept.ok) return fail(kept.failure)
      let taken = 0
      for (const call of kept.value) {
        if (running.has(keyOf(call)) || (owner !== undefined && call.owner !== owner)) continue
        run(call)
        taken++
      }
      return ok(taken)
    },
  }
}

/**
 * Delivers an outcome, trying again when the storage refused it, and rejects when it never went
 * through, so that the platform's `background` reports a conversation left waiting.
 */
async function deliver(
  deps: Pick<BackgroundMachineCallsDeps, 'outcome'>,
  conversationId: string,
  callId: string,
  output: readonly Part[],
  isError: boolean,
): Promise<void> {
  let last: unknown = null
  for (let tries = 0; tries < DELIVERY_TRIES; tries++) {
    try {
      const delivered = await deps.outcome(conversationId, callId, output, isError)
      if (delivered === undefined || delivered.ok) return
      last = delivered
    } catch (error) {
      last = error
    }
  }
  throw new Error(
    `The outcome of the background call ${callId} could not reach ${conversationId}`,
    { cause: last },
  )
}
