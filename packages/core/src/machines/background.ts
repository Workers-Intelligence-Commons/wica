// Background calls on machines, kept in the storage until their outcome reaches their conversation,
// so that a restart of Wica loses none (ADR 0012). A call waits for its machine up to its
// deadline. After a restart, a call that never reached its machine waits again, and a call the
// machine had received ends with a failure that says it may have acted, because its answer went
// to the process that stopped.

import type { Part } from '@workers-intelligence-commons/harness'
import { toParts } from '@workers-intelligence-commons/harness/mcp'
import { fail, ok, type Result } from '../result.ts'
import {
  callMachinesTool,
  type MachinesMcpContext,
  type MachinesToolDeps,
  usableTarget,
} from './mcp.ts'
import type { BackgroundCall, StorageUnavailable } from './port.ts'

export type BackgroundMachineCallsDeps = MachinesToolDeps & {
  readonly now: () => Date
  /**
   * Whether the conversation may use a machine, as the authorization decides now; asked when the
   * call runs and again right before it goes to its machine, so a right lost while the call waited
   * stops it. Whoever asked for the call must also still be able to talk to the conversation
   * (ADR 0082). Absent, a conversation uses every machine its person reaches.
   */
  readonly mayUse?: (
    call: Pick<BackgroundCall, 'conversationId' | 'askedBy'>,
  ) => MachinesMcpContext['mayUse']
  /** Stops a call that runs once `mayUse` says no. */
  readonly whileAllowed?: MachinesMcpContext['whileAllowed']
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
  /**
   * Names this process when it holds a call, so that another process of the same server on the same
   * storage does not take up a call this one runs.
   */
  readonly holder: string
  /** How long a hold lasts before it is renewed; one minute when absent. */
  readonly holdMs?: number
}

export type BackgroundMachineCalls = {
  /**
   * Keeps the call, then runs it in the background. A call already kept under the same
   * conversation and identifier is not run a second time. Fails when the call cannot be kept,
   * and then nothing ran.
   */
  start(
    call: Omit<BackgroundCall, 'createdAt' | 'sentAt' | 'holder' | 'heldUntil'>,
  ): Promise<Result<void, StorageUnavailable>>
  /**
   * Takes up every kept call that no running process holds, as at the start of Wica, and
   * resolves with how many it took up. With `owner`, takes up only the calls on that person's
   * machines.
   */
  resume(owner?: string): Promise<Result<number, StorageUnavailable>>
}

/** What a conversation learns of a call whose answer Wica lost by restarting. */
export const LOST_ANSWER =
  'Wica restarted while the machine ran this call, so its result is lost; the machine may have acted.'

/** Tries to deliver an outcome this many times before giving up. */
const DELIVERY_TRIES = 3

const keyOf = (call: Pick<BackgroundCall, 'conversationId' | 'callId'>) =>
  JSON.stringify([call.conversationId, call.callId])

/** What running a call gives: its outcome, or nothing when another process sent it first. */
type Executed = { readonly output: readonly Part[]; readonly isError: boolean } | null

export function backgroundMachineCalls(deps: BackgroundMachineCallsDeps): BackgroundMachineCalls {
  const { store, now, holder } = deps
  const holdMs = deps.holdMs ?? 60_000
  /** The calls this process runs, by conversation and call identifier. */
  const running = new Set<string>()

  const claim = async (call: Pick<BackgroundCall, 'conversationId' | 'callId'>) => {
    const at = now()
    const claimed = await store.claimBackgroundCall(
      call.conversationId,
      call.callId,
      holder,
      new Date(at.getTime() + holdMs),
      at,
    )
    return claimed.ok && claimed.value
  }

  const execute = async (call: BackgroundCall): Promise<Executed> => {
    if (call.sentAt !== null)
      return { output: [{ type: 'text', text: LOST_ANSWER }], isError: true }
    let sentElsewhere = false
    const mayUse = deps.mayUse?.(call)
    const context: MachinesMcpContext = {
      owner: call.owner,
      conversationId: call.conversationId,
      askedBy: call.askedBy ?? [],
      ...(mayUse ? { mayUse } : {}),
      ...(deps.whileAllowed ? { whileAllowed: deps.whileAllowed } : {}),
    }
    try {
      const result = await callMachinesTool(deps, context, {
        name: call.tool,
        input: call.input,
        mode: { kind: 'background', deadline: call.deadline },
        // Only the process that marks the call sends it, and only to a machine the conversation
        // may still use: the call may have waited for it a long time.
        beforeSend: async () => {
          const machine = call.input['machine']
          if (typeof machine !== 'string') return 'refused'
          const usable = await usableTarget(deps, context, machine)
          if (!usable.ok) return usable.failure._tag === 'UnknownMachine' ? 'refused' : 'unrecorded'
          const marked = await store.markBackgroundCallSent(call.conversationId, call.callId, now())
          // Marked already, or forgotten once another process delivered its outcome.
          if (marked.ok ? !marked.value : marked.failure._tag === 'NotFound') sentElsewhere = true
          return marked.ok && marked.value ? 'send' : 'unrecorded'
        },
      })
      if (sentElsewhere) return null
      return { output: await toParts(result), isError: result.isError === true }
    } catch (error) {
      // The conversation waits for an outcome: a call that broke still gives one.
      const text = `The call on the machine failed: ${String(error)}`
      return { output: [{ type: 'text', text }], isError: true }
    }
  }

  /**
   * Runs a kept call to its end. Its record is forgotten once the outcome is delivered; an outcome
   * that never went through leaves it, so that the next start of Wica tells the conversation.
   */
  const run = (call: BackgroundCall): void => {
    const key = keyOf(call)
    running.add(key)
    // The hold is renewed while the call runs, however long its machine stays offline; the timer
    // alone keeps no process alive.
    const renewing = setInterval(() => void claim(call), holdMs / 3)
    ;(renewing as { unref?: () => void }).unref?.()
    deps.background(
      (async () => {
        try {
          const executed = await execute(call)
          // Another process sent it, and delivers its outcome.
          if (executed === null) return
          await deliver(deps, call.conversationId, call.callId, executed.output, executed.isError)
          await store.removeBackgroundCall(call.conversationId, call.callId)
        } finally {
          clearInterval(renewing)
          running.delete(key)
        }
      })(),
    )
  }

  /** Takes up a sent call once its holder's hold lapsed, unless the holder ended it first. */
  const takeUpLater = async (call: BackgroundCall): Promise<void> => {
    let until = call.heldUntil
    for (;;) {
      await sleep(Math.max(1000, (until?.getTime() ?? 0) - now().getTime()))
      const kept = await store.backgroundCalls()
      if (!kept.ok) return
      const current = kept.value.find((c) => keyOf(c) === keyOf(call))
      if (current === undefined || running.has(keyOf(call))) return
      if (await claim(current)) return run(current)
      until = current.heldUntil
    }
  }

  return {
    async start(call) {
      const at = now()
      const kept: BackgroundCall = {
        ...call,
        createdAt: at,
        sentAt: null,
        holder,
        heldUntil: new Date(at.getTime() + holdMs),
      }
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
        // A call not yet sent is taken up at once: only one process marks it sent and sends it.
        // A call already sent ends as lost, but only once no running process holds it any more,
        // since the one that does still waits for the machine's answer.
        if (call.sentAt !== null && !(await claim(call))) {
          deps.background(takeUpLater(call))
          continue
        }
        run(call)
        taken++
      }
      return ok(taken)
    },
  }
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    ;(timer as { unref?: () => void }).unref?.()
  })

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
