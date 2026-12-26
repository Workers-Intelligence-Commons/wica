// The contract of the engine that runs a script an agent wrote (ADR 0072). A script reaches nothing
// but the functions it calls, whose answers the caller of the engine gives; everything that goes in
// or out is plain data.

/**
 * What one run of a script may use. Each is a number of things done rather than a time, so that a
 * script passes or fails alike on every platform; an engine may also hold a clock of its own for
 * what counts badly, such as one long search through a text.
 */
export const LIMITS = {
  /** Characters of the script. */
  source: 32_000,
  /** How many times the engine looks up from its work, about ten thousand steps apart. */
  looks: 1_000,
  /** Pieces of work put off by `await` and promises. */
  jobs: 100_000,
  memoryBytes: 16 * 1024 * 1024,
  calls: 50,
  /** Characters of what one call sends, as JSON. */
  input: 32_000,
  /** Characters of what one call gives back, as JSON. */
  reply: 200_000,
  /** Characters of everything the calls of a run send and give back. */
  exchanged: 400_000,
  /** Characters of what the script returns, as JSON. */
  returned: 16_000,
} as const

export type ScriptCall = {
  /** Its place among the calls of the run, from 0: the same at each replay. */
  readonly index: number
  readonly name: string
  /** What the script gave the function, as JSON. */
  readonly input: string
}

export type ScriptReply =
  /** What the function gives back, as JSON. */
  | { readonly ok: true; readonly value: string }
  /** The function failed, and the script receives an error with this message. */
  | { readonly ok: false; readonly message: string }

/** A call of a run with its reply. */
export type Exchange = ScriptCall & { readonly reply: ScriptReply }

export type ScriptRun = {
  /** The body of an async function that takes `tools` and `remembered`. */
  readonly source: string
  /** The only time the script reads, in milliseconds since 1970. */
  readonly at: number
  /** What it receives as `remembered`, as JSON. */
  readonly remembered: string
  /**
   * The calls already made, when the run goes on after a pause: the script starts again from its
   * first line, and each of these calls gets its reply from here without being made.
   */
  readonly exchanges: readonly Exchange[]
}

/**
 * Why a run ended without an answer:
 * - `syntax`: the script does not parse;
 * - `threw`: it threw an error, or a function it called failed;
 * - `time`, `memory`, `calls`, `size`: it passed a limit;
 * - `stuck`: it waits for something that never comes;
 * - `changed`: started again after a pause, it did not make the same calls;
 * - `engine`: the engine itself failed.
 */
export type ScriptFailure = {
  readonly kind:
    | 'syntax'
    | 'threw'
    | 'time'
    | 'memory'
    | 'calls'
    | 'size'
    | 'stuck'
    | 'changed'
    | 'engine'
  /** What happened and where in the script, for the agent that wrote it. */
  readonly message: string
  /** The line of the script, from 1, when the engine knows it. */
  readonly line?: number
}

export type ScriptEnd =
  /** What the script returned, as JSON. */
  | { readonly type: 'returned'; readonly value: string }
  /** The caller gave no reply, so the run stops here; it can go on later from its exchanges. */
  | { readonly type: 'paused' }
  | { readonly type: 'failed'; readonly failure: ScriptFailure }

/**
 * Answers the calls a script waits for, one reply for each, in their order; `null` pauses the run.
 * It never rejects.
 */
export type Answer = (calls: readonly ScriptCall[]) => Promise<readonly ScriptReply[] | null>

export interface Scripts {
  /** Runs a script to its end or its pause. It never rejects. */
  run(run: ScriptRun, answer: Answer): Promise<ScriptEnd>
}

export const failed = (
  kind: ScriptFailure['kind'],
  message: string,
  line?: number,
): ScriptEnd & { readonly type: 'failed' } => ({
  type: 'failed',
  failure: { kind, message, ...(line === undefined ? {} : { line }) },
})

/** Characters a call and its reply take among those a run may exchange. */
export const exchangedBy = ({ input, reply }: Pick<Exchange, 'input' | 'reply'>): number =>
  input.length + (reply.ok ? reply.value : reply.message).length

/** Whether these exchanges stay within the limits, so that they can be kept for a pause. */
export const withinLimits = (exchanges: readonly Exchange[]): boolean =>
  exchanges.length <= LIMITS.calls &&
  exchanges.every(({ reply }) => (reply.ok ? reply.value : reply.message).length <= LIMITS.reply) &&
  exchanges.reduce((sum, it) => sum + exchangedBy(it), 0) <= LIMITS.exchanged
