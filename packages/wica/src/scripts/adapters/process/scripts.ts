// Runs each script in a process of its own, which is killed when it computes for too long (ADR
// 0072). The process holds the in-place engine and nothing else; what it says is read as data from
// a stranger, so an engine that a script broke still reaches nothing but its own calls.

import {
  type Answer,
  exchangedBy,
  failed,
  LIMITS,
  type ScriptCall,
  type ScriptEnd,
  type ScriptFailure,
  type ScriptReply,
  type ScriptRun,
  type Scripts,
} from '../../port.ts'

/** A process that runs `serveScripts`, as a platform with processes starts it. */
export type ScriptProcess = {
  readonly send: (text: string) => void
  /** Gives each piece of text the process writes; called once, before anything is sent. */
  readonly read: (each: (text: string) => void) => void
  /** Resolves once the process ended, for whatever reason. */
  readonly ended: Promise<unknown>
  /** Ends the process at once, whatever it does. */
  readonly kill: () => void
}

type ToProcess = { readonly run: ScriptRun } | { readonly replies: readonly ScriptReply[] | null }
type FromProcess = { readonly calls: readonly ScriptCall[] } | { readonly end: ScriptEnd }

/** Everything a run may send in one message, with room for what JSON adds to it. */
const LINE_MAX = 4 * LIMITS.calls * LIMITS.input

const KINDS: ReadonlySet<unknown> = new Set<ScriptFailure['kind']>([
  'syntax',
  'threw',
  'time',
  'memory',
  'calls',
  'size',
  'stuck',
  'changed',
  'engine',
])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

function readCall(value: unknown): ScriptCall | null {
  if (!isRecord(value)) return null
  const { index, name, input } = value
  if (!Number.isInteger(index) || typeof name !== 'string' || typeof input !== 'string') return null
  try {
    JSON.parse(input)
  } catch {
    return null
  }
  return { index: index as number, name, input }
}

function readEnd(value: unknown): ScriptEnd | null {
  if (!isRecord(value)) return null
  if (value.type === 'paused') return { type: 'paused' }
  if (value.type === 'returned')
    return typeof value.value === 'string' && value.value.length <= LIMITS.returned
      ? { type: 'returned', value: value.value }
      : null
  const failure = value.failure
  if (value.type !== 'failed' || !isRecord(failure)) return null
  const { kind, message, line } = failure
  return KINDS.has(kind) && typeof message === 'string'
    ? failed(
        kind as ScriptFailure['kind'],
        message.slice(0, 4_000),
        typeof line === 'number' ? line : undefined,
      )
    : null
}

function readMessage(line: string): FromProcess | null {
  let said: unknown
  try {
    said = JSON.parse(line)
  } catch {
    return null
  }
  if (!isRecord(said)) return null
  if (Array.isArray(said.calls)) {
    const calls = said.calls.map(readCall)
    return calls.length > 0 && calls.length <= LIMITS.calls && calls.every((it) => it !== null)
      ? { calls }
      : null
  }
  const end = readEnd(said.end)
  return end === null ? null : { end }
}

/** Splits text that arrives in pieces into lines; `false` once a line is longer than `most`. */
function byLine(most: number, each: (line: string) => void): (text: string) => boolean {
  let held = ''
  return (text) => {
    const lines = (held + text).split('\n')
    held = lines.pop() ?? ''
    for (const line of lines) each(line)
    return held.length <= most
  }
}

/** A number of places: whoever asks for one when none is left waits, the first to ask first. */
function places(most: number) {
  let taken = 0
  const queue: (() => void)[] = []
  return {
    async take() {
      if (taken >= most) await new Promise<void>((go) => queue.push(go))
      else taken++
    },
    leave() {
      const next = queue.shift()
      if (next) next()
      else taken--
    },
  }
}

export function processScripts(options: {
  readonly start: () => ScriptProcess
  /** How long a run may compute in all, its calls left out, in milliseconds. */
  readonly computeMs?: number
  /** How many processes compute at once; the other runs wait for their turn. */
  readonly computing?: number
  /** How many processes are there at once, with those that wait for a reply. */
  readonly alive?: number
}): Scripts {
  const computeMs = options.computeMs ?? 5_000
  // A run that waits for a slow call takes no turn from the others: it only holds its memory.
  const computing = places(options.computing ?? 4)
  const alive = places(options.alive ?? 32)

  const runIn = (it: ScriptProcess, run: ScriptRun, answer: Answer) =>
    new Promise<ScriptEnd>((resolve) => {
      let left = computeMs
      let since = 0
      let clock: ReturnType<typeof setTimeout> | undefined
      let ended = false
      let computes = false
      const finish = (end: ScriptEnd) => {
        if (ended) return
        ended = true
        rest()
        resolve(end)
      }
      const compute = async (message: ToProcess) => {
        await computing.take()
        if (ended) return computing.leave()
        computes = true
        since = performance.now()
        clock = setTimeout(
          () =>
            finish(
              failed(
                'time',
                'The script computed for too long: it may loop without end, or do too much at once, such as searching a very long text many times.',
              ),
            ),
          left,
        )
        it.send(`${JSON.stringify(message)}\n`)
      }
      const rest = () => {
        clearTimeout(clock)
        if (computes) computing.leave()
        computes = false
        left -= performance.now() - since
      }
      const broken = (why: string) =>
        finish(failed('engine', `The engine that runs scripts failed: ${why}`))
      // The limits of the calls hold here too, so that an engine a script broke gains none.
      const indexes = new Set(run.exchanges.map(({ index }) => index))
      let exchanged = run.exchanges.reduce((sum, exchange) => sum + exchangedBy(exchange), 0)
      const mayAsk = (calls: readonly ScriptCall[]) =>
        calls.every(({ index, input }) => {
          const known = indexes.has(index) || index < 0 || index >= LIMITS.calls
          indexes.add(index)
          return !known && input.length <= LIMITS.input
        })
      const reply = async (calls: readonly ScriptCall[]) => {
        const replies = await answer(calls)
        if (ended) return
        exchanged += calls.reduce((sum, { input }, i) => {
          const given = replies?.[i]
          return sum + (given ? exchangedBy({ input, reply: given }) : 0)
        }, 0)
        await compute({ replies })
      }
      const lines = byLine(LINE_MAX, (line) => {
        // It speaks only when it is its turn, one message for each it is sent.
        if (ended) return
        if (!computes) return broken('it spoke out of turn')
        rest()
        const said = readMessage(line)
        if (said === null) return broken('it said something that cannot be read')
        if ('end' in said) return finish(said.end)
        if (!mayAsk(said.calls)) return broken('it made calls a script may not make')
        // The engine ends with its reason a run that a reply took over the limit; one that goes on
        // to call is broken.
        if (exchanged > LIMITS.exchanged) return broken('it went on over its limits')
        reply(said.calls).catch(() => broken('its calls could not be answered'))
      })
      it.read((text) => {
        if (!lines(text)) broken('it said too much')
      })
      void it.ended.then(() => broken('its process ended'))
      void compute({ run })
    }).finally(() => it.kill())

  return {
    async run(run, answer) {
      await alive.take()
      try {
        return await runIn(options.start(), run, answer)
      } catch (error) {
        return failed('engine', `The engine that runs scripts did not start: ${String(error)}`)
      } finally {
        alive.leave()
      }
    },
  }
}

/** The other side, in the process: runs the one script it is sent, and answers with its end. */
export async function serveScripts(
  scripts: Scripts,
  channel: Pick<ScriptProcess, 'send' | 'read'>,
): Promise<void> {
  const waiting: string[] = []
  let take: ((line: string) => void) | undefined
  channel.read(
    (
      (lines) => (text: string) =>
        void lines(text)
    )(
      byLine(Number.POSITIVE_INFINITY, (line) => {
        if (take) take(line)
        else waiting.push(line)
      }),
    ),
  )
  const next = async () => {
    const line =
      waiting.shift() ??
      (await new Promise<string>((resolve) => {
        take = resolve
      }))
    take = undefined
    return JSON.parse(line) as ToProcess
  }
  const say = (message: FromProcess) => channel.send(`${JSON.stringify(message)}\n`)
  const first = await next()
  if (!('run' in first)) return
  const end = await scripts.run(first.run, async (calls) => {
    say({ calls })
    const said = await next()
    return 'replies' in said ? said.replies : null
  })
  say({ end })
}
