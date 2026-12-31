// Runs the checks of the agents (ADR 0076): scripts that decide, without a model, whether to wake
// their agent. A run keeps each call with its reply, sealed, before its script goes on, so that it
// goes on from there after a restart of Wica or once the person answered, and makes no call twice.

import {
  calledTool,
  SHOW_PAGE,
  STAY_SILENT,
  UPDATE_PAGE,
} from '@workers-intelligence-commons/wica-client/api'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import { fail, ok, type Result } from '../result.ts'
import type { Exchange, ScriptCall, ScriptEnd, ScriptReply, Scripts } from '../scripts/port.ts'
import { LIMITS } from '../scripts/port.ts'
import type { Secrets } from '../secrets/port.ts'
import { type Scripted, writersNamed } from '../services/port.ts'
import type {
  AgentStore,
  Check,
  CheckAnswer,
  CheckChange,
  CheckKey,
  CheckRun,
  Conversation,
  StorageUnavailable,
  Wake,
} from './port.ts'
import { heldRun } from './runs.ts'
import { asAgent, isRepeated, readIn, union } from '../authz/port.ts'
import { askerOfLater, keptSince, MIN_PERIOD_MS } from './timers.ts'
import { type AgentChecks, COMPACT } from './tools.ts'
import { checkWake } from './wakes.ts'

/** Calls any tool of a check's agent, under the agent's own rights and rules. */
export type CheckCall = (
  callId: string,
  name: string,
  input: unknown,
  signal: AbortSignal,
) => Promise<Scripted>

/** What is kept of the calls of one check, so that each is made once. */
export type KeptCalls = {
  /** Takes back those that wait for the person, and leaves those that were made. */
  readonly withdraw: () => Promise<Result<void, { readonly _tag: string }>>
  /** Erases these calls, or every call of the check. */
  readonly forget: (callIds?: readonly string[]) => Promise<Result<void, { readonly _tag: string }>>
}

/** What the checks need besides their agents: the engine, the seal and the functions. */
export type CheckOptions = {
  readonly scripts: Scripts
  /** Seals what is put away; a run whose calls do not open again does not go on. */
  readonly seal: Pick<Secrets, 'seal' | 'open'>
  /** Told that a check has a new time to be looked at, for a platform that sets an alarm. */
  readonly scheduled?: () => void
  /**
   * Awaited before a script runs, once the run is written: a platform that may end everything while
   * the script computes makes sure there that the run is on disk and will be looked at again.
   */
  readonly begins?: () => Promise<unknown>
}

/** Checks one agent may have. */
export const MOST_CHECKS = 10
const NOTE_MAX = 500
const PROMPT_MAX = 4_000
/** Characters of what a script remembers, as JSON. */
const REMEMBER_MAX = 8_000
/** Runs that fail or are cut short in a row before the check stops and its agent repairs it. */
const MOST_FAILURES = 3
/** How long a run may go without a sign of life before it counts as cut short. */
const LEASE_MS = 5 * 60_000
/** How long one call may take; longer than any command a machine waits for would hold the run. */
const CALL_MS = 120_000
/** How long a run may last in all, the time it waits for the person left out. */
const RUN_MS = 10 * 60_000
/** Runs of one person's checks at once in this process. */
const MOST_AT_ONCE = 2
/** How long the first run of a check waits for others of its person to end. */
const PLACE_MS = 60_000
/** How often whatever waits looks again: a call for a stop, a first run for its place. */
const WATCH_MS = 1_000
/** How often what is left of the checks that can no longer be put back is erased. */
const SWEEP_MS = 60 * 60_000

const TURN_ONLY = 'only works while you are awake: return { wake: true, prompt } and do it then'
/** The tools that act on the turn of a conversation, which a script has none of. */
const TURN_TOOLS: ReadonlySet<string> = new Set([
  ASK_USER_TOOL,
  COMPACT,
  SHOW_PAGE,
  UPDATE_PAGE,
  STAY_SILENT,
])

/** Text every storage keeps: without the characters that are no text. */
const clean = (text: string) =>
  text
    .replaceAll('\0', '')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/gu, '\uFFFD')

const messageOf = (end: ScriptEnd & { readonly type: 'failed' }) => end.failure.message

type Verdict =
  | { readonly answer: 'no'; readonly remember?: string }
  | { readonly answer: 'yes'; readonly prompt: string; readonly remember?: string }
  | { readonly answer: 'failed'; readonly reason: string; readonly last?: true }

const wrong = (reason: string): Verdict => ({ answer: 'failed', reason })

/** What the script returned, once it is what a check returns. */
export function verdictOf(json: string): Verdict {
  try {
    return readVerdict(json)
  } catch {
    return wrong('What the script returned is nested too deep: return flat data.')
  }
}

function readVerdict(json: string): Verdict {
  const value = JSON.parse(json) as unknown
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return wrong(
      'The script must end with `return { wake: false }` or `return { wake: true, prompt: "…" }`.',
    )
  const { wake, prompt, remember, ...others } = value as Record<string, unknown>
  const [unknown] = Object.keys(others)
  if (unknown !== undefined)
    return wrong(`The script returned a field ${unknown}: it returns wake, prompt and remember.`)
  if (typeof wake !== 'boolean') return wrong('The script must return `wake` as true or false.')
  const kept = remember === undefined ? undefined : JSON.stringify(remember)
  if (kept !== undefined && kept.length > REMEMBER_MAX)
    return wrong(
      `\`remember\` takes ${kept.length} characters as JSON, over ${REMEMBER_MAX}: keep only what tells what changed, such as the last identifier seen.`,
    )
  const memory = kept === undefined ? {} : { remember: kept }
  if (!wake) return { answer: 'no', ...memory }
  if (typeof prompt !== 'string' || prompt.trim() === '')
    return wrong('With `wake: true`, the script must return a `prompt`: the words that wake you.')
  if (prompt.length > PROMPT_MAX)
    return wrong(`\`prompt\` has ${prompt.length} characters, over ${PROMPT_MAX}: make it shorter.`)
  return { answer: 'yes', prompt: clean(prompt), ...memory }
}

const leaseFrom = (at: Date) => new Date(at.getTime() + LEASE_MS)

const inMinutes = (ms: number) => (ms === 60_000 ? 'every minute' : `every ${ms / 60_000} minutes`)

const notSet = (said: string) => ({ ok: false, said: `The check was not set: ${said}` })

/** A value as a script receives it; one nested too deep has no JSON. */
function asReply(value: unknown): ScriptReply {
  try {
    return { ok: true, value: JSON.stringify(value) ?? 'null' }
  } catch {
    return { ok: false, message: 'what it gave back is nested too deep to be read' }
  }
}

/** The tool a call reaches, by its own name or through the one that uses any. */
const reached = (call: ScriptCall) => calledTool(call.name, JSON.parse(call.input)).tool

/** The first time after `now` among those that follow `from` every `everyMs`. */
const nextTime = (from: Date, everyMs: number, now: Date) =>
  new Date(
    from.getTime() +
      everyMs * (Math.floor(Math.max(0, now.getTime() - from.getTime()) / everyMs) + 1),
  )

const callIdOf = (run: CheckRun, index: number) => `${run.id}:${index}`

/** Whether the run of this check was cut short, or is about to be taken up for that. */
const wasCut = ({ run }: Check) => run !== null && (run.tries > 0 || run.state === 'running')

/** What the sealed calls of a run belong to: they open for no other run, script or memory. */
const sealedFor = (check: Check, run: CheckRun) =>
  JSON.stringify([
    'check',
    check.agentId,
    check.id,
    run.id,
    run.at.toISOString(),
    check.script,
    check.remembered,
  ])

/** A call of a run as it is put away, with who wrote what it gave. */
type KeptExchange = Exchange & { readonly readFrom?: readonly string[] }

/** How a run ended for whoever started it. */
type Outcome =
  | {
      readonly type: 'answered'
      readonly verdict: Verdict
      /** Who wrote what the run read, which its answer may hold. */
      readonly readFrom: readonly string[]
    }
  | { readonly type: 'waiting'; readonly services: readonly string[] }
  /** Someone stopped it, or another process took it over. */
  | { readonly type: 'left' }

/** What stops the script of a run. */
type Stop =
  | Exclude<Outcome, { readonly type: 'answered' }>
  | { readonly type: 'answered'; readonly verdict: Verdict }

type Start = { readonly first?: boolean; readonly held?: boolean }

export type ChecksDeps = CheckOptions & {
  readonly store: AgentStore
  /** `readFrom`: who wrote what the script read so far, whose rights its next calls have too. */
  readonly callOf: (
    agent: Conversation,
    check: Check,
    readFrom: readonly string[],
  ) => Promise<CheckCall>
  readonly keptOf: (check: CheckKey) => KeptCalls
  /** Whether the agent's person may talk to it now. */
  readonly mayWake: (agentId: string) => Promise<Result<boolean, { readonly _tag: string }>>
  /** Whether those who asked may still talk to the agent (ADR 0082). */
  readonly mayAsk: (
    agentId: string,
    askers: readonly string[],
  ) => Promise<Result<boolean, { readonly _tag: string }>>
  /** Runs the queue of an agent a check just woke. */
  readonly drain: (agentId: string) => void
  /** Tells the agent's person something, unless they hid the agent. */
  readonly notify: (
    agent: Conversation,
    waits: {
      readonly checkId: string
      readonly calls: readonly string[]
      /** What the check watches for, as its agent wrote it, and what it needs an agreement for. */
      readonly note: string
      readonly services: string
    },
  ) => Promise<void>
  readonly background: (work: Promise<unknown>) => void
  /** What a person is called. */
  readonly personName: (personId: string) => Promise<string>
  readonly now: () => Date
  readonly newId: () => string
}

export function createChecks(deps: ChecksDeps) {
  const { store, now } = deps
  /** The runs of each person under way in this process. */
  const running = new Map<string, number>()

  /**
   * Takes a place among the runs of a person, when one is left. A run that was cut short takes them
   * all: beside another that ends everything as it computes, it would be blamed each time.
   */
  const takePlace = (owner: string, alone: boolean): boolean => {
    const taken = running.get(owner) ?? 0
    if (taken + (alone ? MOST_AT_ONCE : 1) > MOST_AT_ONCE) return false
    running.set(owner, taken + (alone ? MOST_AT_ONCE : 1))
    return true
  }
  /** The same for a first run, once another ends; `false` when that takes too long. */
  const placeSoon = async (owner: string): Promise<boolean> => {
    for (let waited = 0; !takePlace(owner, false); waited += WATCH_MS) {
      if (waited >= PLACE_MS) return false
      await new Promise((resolve) => setTimeout(resolve, WATCH_MS))
    }
    return true
  }
  const leavePlace = (owner: string, alone: boolean) => {
    const left = (running.get(owner) ?? 0) - (alone ? MOST_AT_ONCE : 1)
    if (left > 0) running.set(owner, left)
    else running.delete(owner)
  }
  /** The agent, when its checks may run now. */
  async function awake(agentId: string): Promise<Conversation | null> {
    const found = await store.conversation(agentId)
    if (!found.ok || found.value === null) return null
    if (found.value.stopped || found.value.deletedAt !== null) return null
    const allowed = await deps.mayWake(agentId)
    return allowed.ok && allowed.value ? found.value : null
  }

  /** The same for this check, which ends with the access of whoever asked for it (ADR 0082). */
  async function mayRun(check: Check): Promise<Conversation | null | 'ended'> {
    const agent = await awake(check.agentId)
    if (agent === null || check.askedBy === null) return agent
    const allowed = await deps.mayAsk(check.agentId, [check.askedBy])
    if (!allowed.ok) return null
    return allowed.value ? agent : 'ended'
  }

  /** Changes the check whatever changed meanwhile, as long as `change` still wants to. */
  async function change(
    agentId: string,
    checkId: string,
    wanted: (check: Check) => CheckChange | null,
  ): Promise<Result<Check | null, StorageUnavailable>> {
    for (;;) {
      const found = await store.check(agentId, checkId)
      if (!found.ok || found.value === null) return found
      const patch = wanted(found.value)
      if (patch === null) return ok(null)
      const moved = await store.moveCheck(found.value, patch)
      if (!moved.ok || moved.value !== null) return moved
    }
  }

  const newRun = (at: Date): CheckRun => ({
    id: deps.newId(),
    at,
    state: 'running',
    tries: 0,
    stops: 0,
    sealed: null,
    asks: [],
    answered: false,
    unknown: [],
  })

  /** Whether nothing is kept of the check any more, so that no one can put it back. */
  async function isErased({ agentId, id }: CheckKey): Promise<boolean> {
    const found = await store.check(agentId, id)
    if (!found.ok || found.value !== null) return false
    const ended = await store.endedChecks({ agentId })
    return ended.ok && !ended.value.some((it) => it.id === id)
  }

  /** Takes back what a stopped check asks its person; the calls it made stay, to be made once. */
  async function takeBack(check: CheckKey): Promise<void> {
    if (await isErased(check)) {
      await deps.keptOf(check).forget()
      return
    }
    await deps.keptOf(check).withdraw()
    // Put back meanwhile, it may have asked again just before that: it then asks once more.
    await checks.answered(check.agentId, check.id)
  }

  let swept = 0
  /** Erases the checks that can no longer be put back, with the calls they had made. */
  async function sweep(): Promise<void> {
    const at = now().getTime()
    if (at - swept < SWEEP_MS) return
    swept = at
    const before = new Date(keptSince(now()).getTime() - SWEEP_MS)
    const gone = await store.endedChecks({ before })
    if (!gone.ok || gone.value.length === 0) return
    for (const check of gone.value) if (!(await deps.keptOf(check).forget()).ok) return
    await store.eraseEndedChecks(before)
  }

  /** Takes a due check for a run of its own; `null` when someone else did. */
  async function claim(check: Check): Promise<Check | null> {
    const at = now()
    const run: CheckRun =
      check.run === null
        ? newRun(at)
        : {
            ...check.run,
            state: 'running',
            answered: false,
            tries: check.run.tries + (check.run.state === 'running' ? 1 : 0),
          }
    const taken = await store.moveCheck(check, { nextAt: leaseFrom(at), run })
    return taken.ok ? taken.value : null
  }

  /**
   * Runs a claimed check to its answer, or until it waits. `first` is its run as it is set, and
   * `held` says that it was stopped since it last asked something.
   */
  async function execute(
    claimed: Check,
    agent: Conversation,
    { first = false, held = false }: Start,
  ): Promise<Outcome> {
    let current = claimed
    const run = claimed.run as CheckRun
    /** Who wrote what the script read so far in this run (ADR 0082). */
    let readFrom: readonly string[] = []
    let callTool = await deps.callOf(agent, claimed, readFrom)
    const reads = async (people: readonly string[]) => {
      const all = union(readFrom, people)
      if (all.length === readFrom.length) return
      readFrom = all
      callTool = await deps.callOf(agent, claimed, readFrom)
    }
    const until = now().getTime() + RUN_MS
    let exchanges: readonly KeptExchange[] = []
    let made = run.sealed !== null
    let asks: readonly string[] = []
    let { unknown } = run
    let stop: Stop | null = null

    const isSame = (check: Check | null) =>
      check?.run?.id === run.id &&
      check.run.tries === run.tries &&
      check.run.stops === run.stops &&
      check.run.state === 'running'
    /** Writes a change of this run, and nothing once the run is no longer this one's. */
    const advance = async (
      wanted: (check: Check) => CheckChange,
      wake?: Wake,
    ): Promise<boolean> => {
      for (;;) {
        const moved = await store.moveCheck(
          current,
          wanted(current),
          wake ? { wake, at: now() } : undefined,
        )
        if (!moved.ok) return false
        if (moved.value !== null) {
          current = moved.value
          return true
        }
        const found = await store.check(claimed.agentId, claimed.id)
        if (!found.ok || found.value === null || !isSame(found.value)) return false
        current = found.value
      }
    }
    /** Whether the run is still this one's, of an agent that is awake. */
    const goesOn = async () => {
      const found = await store.check(claimed.agentId, claimed.id)
      if (!found.ok || !isSame(found.value)) return false
      const may = await mayRun(claimed)
      return may !== null && may !== 'ended'
    }

    const end = async (verdict: Verdict): Promise<Outcome> => {
      const at = now()
      // A run cut short is a failure too, whether or not it ended once taken up again.
      const failures = verdict.answer === 'failed' ? current.failures + run.tries + 1 : 0
      const stops =
        !first &&
        verdict.answer === 'failed' &&
        (verdict.last === true || failures >= MOST_FAILURES)
      const last: CheckAnswer = {
        at,
        answer: verdict.answer,
        text:
          verdict.answer === 'yes'
            ? verdict.prompt
            : verdict.answer === 'failed'
              ? clean(verdict.reason)
              : null,
        ...(readFrom.length === 0 ? {} : { readFrom }),
      }
      const wakes = !first && (verdict.answer === 'yes' || stops || unknown.length > 0)
      const ended = await advance(
        () => ({
          nextAt: stops ? null : nextTime(run.at, claimed.everyMs, at),
          run: null,
          failures,
          last,
          ...(verdict.answer !== 'failed' && verdict.remember !== undefined
            ? { remembered: verdict.remember }
            : {}),
        }),
        wakes
          ? checkWake(
              claimed,
              run.id,
              last,
              // What a call gave back may be in these words, and nobody vouches for it.
              made || claimed.trust === 'untrusted' ? 'untrusted' : 'known',
              { stops, unknown },
              readFrom,
            )
          : undefined,
      )
      if (!ended) return { type: 'left' }
      if (made)
        await deps
          .keptOf(claimed)
          .forget(Array.from({ length: LIMITS.calls }, (_, index) => callIdOf(run, index)))
      if (wakes) deps.drain(claimed.agentId)
      return { type: 'answered', verdict, readFrom }
    }

    /** Leaves the run where it is, for whoever takes it up later, if anyone may. */
    const left = async (): Promise<Outcome> => {
      const found = await store.check(claimed.agentId, claimed.id)
      // Stopped while it ran, it may have asked something since.
      if (found.ok && (found.value === null || found.value.run?.state === 'held'))
        await takeBack(claimed)
      // Taken up again, it was not cut short: its person was out of reach, for example.
      else if (found.ok && isSame(found.value))
        await advance((check) => ({
          run: { ...(check.run as CheckRun), tries: run.tries - 1 },
        }))
      return { type: 'left' }
    }

    if (run.tries > 0 && claimed.failures + run.tries >= MOST_FAILURES)
      return end({
        answer: 'failed',
        last: true,
        reason: `The run never ended: it was cut short ${run.tries === 1 ? 'once' : `${run.tries} times`}, as this Wica does when a script computes for too long. Have it do less.`,
      })
    if (run.sealed !== null) {
      const opened = await deps.seal.open(sealedFor(claimed, run), run.sealed)
      if (!opened.ok)
        return opened.failure._tag === 'SealBroken'
          ? end(wrong('What the run had kept was changed outside Wica, so it did not go on.'))
          : left()
      exchanges = JSON.parse(opened.value) as readonly KeptExchange[]
      await reads(exchanges.flatMap((it) => it.readFrom ?? []))
    }

    const one = async (call: ScriptCall, stopped: AbortSignal): Promise<Scripted> => {
      if (TURN_TOOLS.has(reached(call)))
        return { type: 'failed', message: `${reached(call)} ${TURN_ONLY}` }
      const late = AbortSignal.timeout(CALL_MS)
      const signal = AbortSignal.any([stopped, late])
      const ended = new Promise<Scripted>((resolve) =>
        signal.addEventListener('abort', () =>
          resolve({
            type: 'failed',
            message: `it took longer than ${CALL_MS / 60_000} minutes, and may have acted`,
          }),
        ),
      )
      const called = callTool(
        callIdOf(run, call.index),
        call.name,
        JSON.parse(call.input),
        signal,
      ).catch((): Scripted => ({ type: 'failed', message: 'Wica could not make this call' }))
      return Promise.race([called, ended])
    }

    const leave = (outcome: Stop) => {
      stop = outcome
      return null
    }
    const answer = async (batch: readonly ScriptCall[]) => {
      try {
        return await answerAll(batch)
      } catch {
        return leave({
          type: 'answered',
          verdict: wrong('Wica could not make the calls of this run.'),
        })
      }
    }
    const answerAll = async (
      batch: readonly ScriptCall[],
    ): Promise<readonly ScriptReply[] | null> => {
      if (!(await goesOn())) return leave({ type: 'left' })
      if (now().getTime() > until)
        return leave({
          type: 'answered',
          verdict: wrong(`The run lasted more than ${RUN_MS / 60_000} minutes: make fewer calls.`),
        })
      made = true
      const stopped = new AbortController()
      let looking = false
      const watch = setInterval(() => {
        if (looking) return
        looking = true
        void goesOn()
          .then((on) => {
            if (!on) stopped.abort()
          })
          .finally(() => {
            looking = false
          })
      }, WATCH_MS)
      const called = await Promise.all(batch.map((call) => one(call, stopped.signal))).finally(() =>
        clearInterval(watch),
      )
      if (stopped.signal.aborted) return leave({ type: 'left' })
      // Asked again at the next run, the person would refuse the same thing over and over.
      const refused = batch.findIndex(
        (call, i) => called[i]?.type === 'refused' && run.asks.includes(callIdOf(run, call.index)),
      )
      const why = called[refused]
      if (why?.type === 'refused')
        return leave({
          type: 'answered',
          verdict: {
            answer: 'failed',
            last: true,
            reason: `The person refused the call of ${reached(batch[refused] as ScriptCall)}: ${why.message}`,
          },
        })
      unknown = [
        ...unknown,
        ...batch.flatMap((call, i) => {
          const it = called[i]
          return it?.type === 'failed' && it.unknown ? [reached(call)] : []
        }),
      ]
      const replies = called.map((it): ScriptReply | null =>
        it.type === 'waiting'
          ? null
          : it.type === 'done'
            ? asReply(it.value)
            : { ok: false, message: it.message },
      )
      exchanges = [
        ...exchanges,
        ...batch.flatMap((call, i) => {
          const [reply, it] = [replies[i], called[i]]
          const from = it?.type === 'done' && it.readFrom ? { readFrom: it.readFrom } : {}
          return reply ? [{ ...call, reply, ...from }] : []
        }),
      ].toSorted((a, b) => a.index - b.index)
      await reads(exchanges.flatMap((it) => it.readFrom ?? []))
      // A reply over the limits ends the run in the engine, so there is nothing to put away.
      const tooMuch = exchanges.some(
        ({ reply }) => (reply.ok ? reply.value : reply.message).length > LIMITS.reply,
      )
      const sealed = tooMuch
        ? ok(null)
        : await deps.seal.seal(sealedFor(claimed, run), JSON.stringify(exchanges))
      if (!sealed.ok) return leave({ type: 'left' })
      const waiting = batch.filter((_, i) => called[i]?.type === 'waiting')
      if (waiting.length === 0) {
        const kept = await advance((check) => ({
          nextAt: leaseFrom(now()),
          run: { ...(check.run as CheckRun), sealed: sealed.value, unknown },
        }))
        return kept ? (replies as readonly ScriptReply[]) : leave({ type: 'left' })
      }
      asks = waiting.map((call) => callIdOf(run, call.index))
      const put = await advance((check) => ({
        // The person may have answered before the run was put away: it then goes on at once.
        nextAt: check.run?.answered ? now() : null,
        run: {
          ...(check.run as CheckRun),
          state: 'waiting',
          answered: false,
          sealed: sealed.value,
          asks,
          unknown,
        },
      }))
      return leave(put ? { type: 'waiting', services: waiting.map(reached) } : { type: 'left' })
    }

    if (!(await goesOn())) return left()
    const ended = await deps.scripts.run(
      {
        source: claimed.script,
        at: run.at.getTime(),
        remembered: claimed.remembered ?? 'null',
        exchanges,
      },
      answer,
    )
    const stoppedAs = stop as Stop | null
    if (stoppedAs?.type === 'answered') return end(stoppedAs.verdict)
    if (stoppedAs?.type === 'waiting') {
      if (held || asks.some((it) => !run.asks.includes(it)))
        await deps.notify(agent, {
          checkId: claimed.id,
          calls: asks,
          note: claimed.note,
          services: stoppedAs.services.join(', '),
        })
      return stoppedAs
    }
    if (stoppedAs !== null || ended.type === 'paused') {
      return left()
    }
    return end(ended.type === 'failed' ? wrong(messageOf(ended)) : verdictOf(ended.value))
  }

  /** Runs a claimed check, whose place is taken, then looks at what is due since. */
  async function counted(
    check: Check,
    agent: Conversation,
    alone: boolean,
    start: Start,
  ): Promise<Outcome> {
    try {
      await deps.begins?.()
      return await execute(check, agent, start)
    } finally {
      leavePlace(agent.owner, alone)
      schedule()
    }
  }

  /** Erases a check whose first run found no place, unless someone stopped it since. */
  async function giveUp({ agentId, id, version }: Check): Promise<boolean> {
    const taken = await change(agentId, id, (it) =>
      it.version === version ? { nextAt: null, run: null } : null,
    )
    if (!taken.ok || taken.value === null) return false
    const erased = await store.cancelCheck(agentId, id, null)
    return erased.ok && erased.value
  }

  const schedule = () => {
    if (deps.scheduled) deps.scheduled()
    else deps.background(runDue())
  }

  /**
   * Starts the checks that are due, and returns the agents whose checks wait: their person may not
   * talk to them now, or enough of that person's checks run already.
   */
  async function runDue(): Promise<Result<ReadonlySet<string>, StorageUnavailable>> {
    const waiting = new Set<string>()
    await sweep()
    for (;;) {
      const due = await store.dueChecks(now(), 50, [...waiting])
      if (!due.ok) return due
      if (due.value.length === 0) return ok(waiting)
      for (const check of due.value) {
        if (waiting.has(check.agentId)) continue
        const agent = await mayRun(check)
        if (agent === 'ended') {
          const ended = await checks.cancel(check.agentId, check.id)
          if (!ended.ok) return ended
          continue
        }
        const alone = wasCut(check)
        if (agent === null || !takePlace(agent.owner, alone)) {
          waiting.add(check.agentId)
          continue
        }
        const claimed = await claim(check)
        if (claimed === null) {
          leavePlace(agent.owner, alone)
          waiting.add(check.agentId)
        } else
          deps.background(counted(claimed, agent, alone, { held: check.run?.state === 'held' }))
      }
    }
  }

  const checks = {
    runDue,

    /** The checks as the tools of `agent` set them, in a turn of this trust or in a script. */
    forAgent: (
      agent: Conversation,
      trust: () => Promise<Check['trust']>,
      inScript = false,
    ): AgentChecks => ({
      async set(request) {
        const unavailable = notSet("Wica's storage did not answer.")
        const note = clean(request.note).trim()
        const script = clean(request.script)
        if (note === '' || note.length > NOTE_MAX)
          return notSet(`give a note of 1 to ${NOTE_MAX} characters.`)
        if (script.trim() === '' || script.length > LIMITS.source)
          return notSet(`give a script of 1 to ${LIMITS.source} characters.`)
        const everyMs = Math.round(request.everyMinutes * 60_000)
        if (!(everyMs >= MIN_PERIOD_MS && everyMs <= Number.MAX_SAFE_INTEGER / 1_000))
          return notSet('it runs at most once a minute: give every_minutes, 1 or more.')
        const { replaces } = request
        if (replaces !== undefined && inScript)
          return notSet('a script replaces no check: return wake: true and do it once awake.')
        const others = await store.checksOf(agent.id)
        if (!others.ok) return unavailable
        if (replaces !== undefined && !others.value.some(({ id }) => id === replaces))
          return notSet(`you have no check ${replaces}; list_timers gives them.`)
        const setBy = await trust()
        const principal = asAgent(agent)
        const read = readIn(principal)
        const who = await writersNamed(read, deps.personName)
        const asker = askerOfLater(agent.askedBy, read, who, '', isRepeated(principal))
        if ('error' in asker) return notSet(asker.error)
        const at = now()
        const check: Check = {
          id: `check-${deps.newId()}`,
          agentId: agent.id,
          note,
          script,
          everyMs,
          // Its first run is taken already, so that no one else starts it.
          nextAt: inScript ? at : leaseFrom(at),
          trust: setBy,
          askedBy: asker.askedBy,
          remembered: null,
          failures: 0,
          last: null,
          run: inScript ? null : newRun(at),
          version: 1,
          createdAt: at,
        }
        const { id } = check
        // One that takes the place of another is beside it until its first run worked.
        const most = replaces === undefined ? MOST_CHECKS : MOST_CHECKS + 1
        const added = await store.addCheck(check, most)
        if (!added.ok) return unavailable
        if (!added.value)
          return notSet(`you have ${MOST_CHECKS} checks already: cancel one with cancel_timer.`)
        if (inScript) {
          schedule()
          return { ok: true, said: `Check ${id} set, ${inMinutes(everyMs)}. It runs soon.` }
        }
        // It is kept before it waits for its place, so that a stop meanwhile finds it.
        const placed = await placeSoon(agent.owner)
        const outcome: Outcome = placed
          ? await counted(check, agent, false, { first: true })
          : { type: 'left' }
        const stays = replaces === undefined ? '' : ` ${replaces} stays as it was.`
        if (!placed && (await giveUp(check)))
          return notSet(`other checks run now: call it again in a few minutes.${stays}`)
        if (outcome.type === 'answered' && outcome.verdict.answer === 'failed') {
          await store.cancelCheck(agent.id, id, null)
          await deps.keptOf(check).forget()
          return {
            ...notSet(`its first run failed. ${outcome.verdict.reason}${stays}`),
            ...(outcome.readFrom.length > 0 ? { readFrom: outcome.readFrom } : {}),
          }
        }
        // Whoever stopped it may put it back, now or later, so it never goes away by itself.
        if (outcome.type === 'left') {
          const found = await store.check(agent.id, id)
          if (!found.ok) return unavailable
          if (found.value === null)
            return {
              ok: false,
              said: `Check ${id} was stopped during its first run, so nothing watches this. It can be put back for a day, and then goes on from there: set it again only if the person asks for it.${stays}`,
            }
        }
        if (replaces !== undefined) await checks.cancel(agent.id, replaces)
        const set = `Check ${id} set, ${inMinutes(everyMs)}.`
        if (outcome.type === 'left')
          return {
            ok: true,
            said: `${set} Its first run was stopped before its end, and the check was kept: it goes on from there by itself, without making again the calls it made, and wakes you when it answers yes.`,
          }
        if (outcome.type === 'waiting')
          return {
            ok: true,
            said: `${set} Its first run waits for the person to agree to ${outcome.services.join(', ')}, and goes on once they answer. It does not run again meanwhile.`,
          }
        const verdict = outcome.type === 'answered' ? outcome.verdict : null
        return {
          ok: true,
          said:
            verdict?.answer === 'yes'
              ? `${set} Its first run answered yes, which wakes you only from the next run on. Its prompt was:\n${verdict.prompt}`
              : `${set} Its first run answered no.`,
          ...(outcome.type === 'answered' && outcome.readFrom.length > 0
            ? { readFrom: outcome.readFrom }
            : {}),
        }
      },
    }),

    /**
     * Ends a check, takes back what it asked the person, and keeps it a day for `restore` with the
     * calls it made. A run under way stops at its next call.
     */
    async cancel(agentId: string, checkId: string) {
      const cancelled = await store.cancelCheck(agentId, checkId, now())
      if (cancelled.ok && cancelled.value) await takeBack({ agentId, id: checkId })
      return cancelled
    },

    /**
     * Puts back a check ended less than a day ago, whose run goes on from the calls it made; `null`
     * when it is gone, and `full` when the agent has enough of them.
     */
    async restore(agentId: string, checkId: string) {
      const restored = await store.restoreCheck(agentId, checkId, keptSince(now()), MOST_CHECKS)
      if (restored.ok && restored.value) schedule()
      return restored
    },

    /**
     * Holds the runs under way of the agent, and takes back what they asked the person. They go on
     * from the calls they made at the next time of their check, or once `resume` is called.
     */
    async stop(agentId: string): Promise<void> {
      const found = await store.checksOf(agentId)
      if (!found.ok) return
      for (const { id } of found.value) {
        const stopped = await change(agentId, id, ({ run, everyMs }) =>
          run === null || run.state === 'held'
            ? null
            : { run: heldRun(run), nextAt: nextTime(run.at, everyMs, now()) },
        )
        if (stopped.ok && stopped.value) await takeBack({ agentId, id })
      }
      schedule()
    },

    /** Goes on at once with the runs that were held, as their agent comes back. */
    async resume(agentId: string): Promise<void> {
      const found = await store.checksOf(agentId)
      if (!found.ok) return
      for (const { id } of found.value)
        await change(agentId, id, ({ run }) => (run?.state === 'held' ? { nextAt: now() } : null))
      schedule()
    },

    /** Erases the checks of an agent that is erased, those it could put back included. */
    async erase(agentId: string): Promise<Result<void, StorageUnavailable>> {
      const [live, ended] = await Promise.all([
        store.checksOf(agentId),
        store.endedChecks({ agentId }),
      ])
      if (!live.ok) return live
      if (!ended.ok) return ended
      for (const { id } of live.value) {
        const cancelled = await store.cancelCheck(agentId, id, null)
        if (!cancelled.ok) return cancelled
      }
      for (const { id } of [...live.value, ...ended.value]) {
        const forgotten = await deps.keptOf({ agentId, id }).forget()
        if (!forgotten.ok) return fail({ _tag: 'StorageUnavailable', cause: forgotten.failure })
      }
      return ok(undefined)
    },

    /** Goes on with the run that waits for a call the person just answered. */
    async answered(agentId: string, checkId: string): Promise<Result<void, StorageUnavailable>> {
      const moved = await change(agentId, checkId, ({ run }) =>
        run === null || run.state === 'held'
          ? null
          : run.state === 'waiting'
            ? { nextAt: now() }
            : { run: { ...run, answered: true } },
      )
      if (!moved.ok) return moved
      schedule()
      return ok(undefined)
    },
  }
  return checks
}

export type Checks = ReturnType<typeof createChecks>
