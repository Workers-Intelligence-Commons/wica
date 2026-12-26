// Runs a script in a QuickJS engine compiled to WebAssembly, in the process or the Worker that
// calls it (ADR 0072). Each run has an engine and a memory of its own. Only text crosses: the names
// and the JSON of the calls one way, the JSON of the replies the other.
//
// The engine stops a script that computes for long by counting its steps, but it does not count
// inside one long native operation, such as a search through a large text. Where processes exist,
// the process adapter runs this one in a process it kills; on Workers, the platform ends the request.

import { type JSValueHandle, JSException, QuickJS } from 'quickjs-wasi'
import {
  exchangedBy,
  failed,
  LIMITS,
  type ScriptCall,
  type ScriptEnd,
  type ScriptFailure,
  type ScriptReply,
  type Scripts,
} from '../../port.ts'

const FILE = 'script'

/**
 * Makes the functions of a script over `ask`, the one function of the host. Any name is a function,
 * since only the host knows them. The error of a call is made as the call is, where the stack still
 * says which line of the script made it.
 */
const SETUP = `(ask) => {
  const { parse, stringify } = JSON
  const callOf = (name) => (input = {}) => {
    const error = new Error()
    const asked = ask(name, stringify(input))
    return (async () => {
      const reply = parse(await asked)
      if (reply.ok) return parse(reply.value)
      error.message = name + ': ' + reply.message
      throw error
    })()
  }
  const tools = new Proxy(Object.freeze(Object.create(null)), {
    get: (_, name) => (typeof name === 'string' && name !== 'then' ? callOf(name) : undefined),
    has: (_, name) => typeof name === 'string',
  })
  globalThis.console = Object.freeze(
    Object.fromEntries(['log', 'info', 'warn', 'error', 'debug'].map((it) => [it, () => {}])),
  )
  return (main, remembered) =>
    (async () => {
      const value = stringify(await main(tools, parse(remembered)))
      return value === undefined ? 'null' : value
    })()
}`

/** The only clock and the only randomness of a run, so that a replay reads the same ones. */
const fixed = (at: number) => (memory: WebAssembly.Memory) => ({
  clock_time_get(_clock: number, _precision: bigint, result: number) {
    new DataView(memory.buffer).setBigUint64(result, BigInt(Math.trunc(at)) * 1_000_000n, true)
    return 0
  },
  random_get(start: number, length: number) {
    new Uint8Array(memory.buffer, start, length).fill(7)
    return 0
  },
  // What the engine would print goes nowhere.
  fd_write(_fd: number, vectors: number, count: number, written: number) {
    const view = new DataView(memory.buffer)
    let total = 0
    for (let i = 0; i < count; i++) total += view.getUint32(vectors + i * 8 + 4, true)
    view.setUint32(written, total, true)
    return 0
  },
})

/** The first place of the script in a stack, whose first line is the engine's wrapper. */
function placeIn(stack: string, source: string): { line: number; said: string } | null {
  for (const [, row, column] of stack.matchAll(/\bscript:(\d+):(\d+)/gu)) {
    const line = Number(row) - 1
    const text = source.split('\n')[line - 1]
    if (text === undefined) continue
    const shown = text.trim().slice(0, 120)
    return { line, said: ` (line ${line}, column ${column}: ${shown})` }
  }
  return null
}

type Thrown = { readonly name: string; readonly message: string; readonly stack: string }

/** What a script threw, read as text alone: its own getters may run, within the limits. */
function thrownBy(error: JSValueHandle): Thrown {
  const read = (key: string) =>
    error.getProp(key).consume((value) => (value.isString ? value.toString() : ''))
  if (error.isString) return { name: 'Error', message: error.toString(), stack: '' }
  if (error.isNull || error.isUndefined)
    return { name: 'Error', message: 'the script threw nothing', stack: '' }
  return { name: read('name') || 'Error', message: read('message'), stack: read('stack') }
}

/** Why the run's promise failed; nothing when it did not. */
async function rejectionOf(it: QuickJS, result: JSValueHandle): Promise<Thrown> {
  const none = { name: '', message: '', stack: '' }
  if (result.promiseState !== 2) return none
  const settled = await it.resolvePromise(result)
  return 'error' in settled ? thrownBy(settled.error) : none
}

export function inPlaceScripts(
  engine: () => WebAssembly.Module | Promise<WebAssembly.Module>,
): Scripts {
  return {
    async run({ source, at, remembered, exchanges }, answer) {
      if (source.length > LIMITS.source)
        return failed('size', `The script is longer than ${LIMITS.source} characters: shorten it.`)
      let vm: QuickJS | undefined
      /** What ends the run whatever the script does next. */
      let over: ScriptFailure | undefined
      const end = (kind: ScriptFailure['kind'], message: string) =>
        (over ??= failed(kind, message).failure)
      const tooLong = () =>
        end('time', 'The script computed for too long: it may loop without end, or do too much.')
      let looks = 0
      let jobs = 0
      let exchanged = 0
      let made = 0
      let asked: (ScriptCall & { settle: (reply: ScriptReply) => void })[] = []
      let lastCall: ScriptCall | undefined

      const failure = (thrown: Thrown): ScriptEnd => {
        const place = placeIn(thrown.stack, source)
        const where =
          place?.said ??
          (lastCall === undefined ? '' : ` (after call ${lastCall.index + 1}, to ${lastCall.name})`)
        // A loop keeps no trace of the line it is at, only of the last one that called something.
        if (over?.kind === 'time')
          return failed(
            'time',
            `${over.message}${where.replace(/^ \((?=line)/u, ' (last seen at, or after, ')}`,
            place?.line,
          )
        if (over !== undefined) return failed(over.kind, `${over.message}${where}`, place?.line)
        if (thrown.name === 'InternalError' && /out of memory|too long/u.test(thrown.message))
          return failed(
            'memory',
            `The script used more memory than it may: keep less at once${where}.`,
            place?.line,
          )
        const kind = thrown.name === 'SyntaxError' && looks <= 1 && made === 0 ? 'syntax' : 'threw'
        const said = `${thrown.name}: ${thrown.message}`.slice(0, 1_500)
        return failed(kind, `${said}${where}`, place?.line)
      }

      try {
        const it = await QuickJS.create({
          wasm: await engine(),
          memoryLimit: LIMITS.memoryBytes,
          timezoneOffset: 0,
          wasi: fixed(at),
          interruptHandler: () => {
            if (++looks > LIMITS.looks) tooLong()
            return over !== undefined
          },
        })
        vm = it
        const ask = it.newFunction('ask', (name, input) => {
          if (made >= LIMITS.calls)
            end('calls', `The script made more than ${LIMITS.calls} calls: make fewer.`)
          const sent = name?.isString && input?.isString ? [name.toString(), input.toString()] : []
          const [called = '', given = ''] = sent
          // What the script gives has no JSON when it is, for example, a function.
          if (sent.length === 0) throw new Error('A function takes one object of plain data')
          if (given.length > LIMITS.input || called.length > 200)
            end('size', `A call sent more than ${LIMITS.input} characters: send less.`)
          if (over !== undefined) throw new Error(over.message)
          const settled = it.newPromise()
          const call = { index: made++, name: called, input: given }
          lastCall = call
          asked.push({
            ...call,
            settle: (reply) =>
              it.newString(JSON.stringify(reply)).consume((text) => settled.resolve(text)),
          })
          return settled.handle
        })
        const setup = it.evalCode(`(${SETUP})`, 'setup')
        const start = it.callFunction(setup, it.undefined, ask)
        const main = it.evalCode(`(async function (tools, remembered) {\n${source}\n})`, FILE)
        const result = it.callFunction(start, it.undefined, main, it.newString(remembered))

        for (;;) {
          // The jobs set `over`, which the linter cannot see.
          // oxlint-disable-next-line no-unmodified-loop-condition
          while (over === undefined && it.executePendingJob()) if (++jobs > LIMITS.jobs) tooLong()
          if (over !== undefined) return failure(await rejectionOf(it, result))
          if (asked.length === 0) break
          const batch = asked
          asked = []
          const replies = new Map<number, ScriptReply>()
          for (const call of batch) {
            const kept = exchanges.find(({ index }) => index === call.index)
            if (kept === undefined) continue
            if (kept.name !== call.name || kept.input !== call.input)
              return failed(
                'changed',
                `Started again after a pause, the script called ${call.name} where it had called ${kept.name} before, or with something else, so it was ended.`,
              )
            replies.set(call.index, kept.reply)
          }
          const open = batch.filter(({ index }) => !replies.has(index))
          if (open.length > 0) {
            const given = await answer(
              open.map(({ index, name, input }) => ({ index, name, input })),
            )
            if (given === null) return { type: 'paused' }
            open.forEach(({ index }, i) => {
              const reply = given[i]
              if (reply !== undefined) replies.set(index, reply)
            })
          }
          // A call nobody waits for any more has no one to tell of its failure.
          const settledBefore = result.promiseState !== 0
          for (const { settle, ...call } of batch) {
            const reply = replies.get(call.index) ?? { ok: false, message: 'it gave no answer' }
            const length = (reply.ok ? reply.value : reply.message).length
            exchanged += exchangedBy({ ...call, reply })
            if (length > LIMITS.reply)
              return failed(
                'size',
                `${call.name} gave back ${length} characters, and a call may give at most ${LIMITS.reply}: ask it for less.`,
              )
            if (exchanged > LIMITS.exchanged)
              return failed(
                'size',
                `The calls sent and gave back more than ${LIMITS.exchanged} characters in all, up to ${call.name}: ask for less, or make fewer.`,
              )
            if (settledBefore && !reply.ok)
              return failed('threw', `${call.name}, called without await, failed: ${reply.message}`)
            settle(reply)
          }
        }

        if (result.promiseState === 0)
          return failed(
            'stuck',
            'The script waits for something that never comes, such as a promise nothing resolves. Only the functions of tools can be waited for.',
          )
        if (result.promiseState === 1) {
          const settled = await it.resolvePromise(result)
          if ('error' in settled) return failure(thrownBy(settled.error))
          const { value } = settled
          if (!value.isString) return failed('threw', 'The script gave back no plain data.')
          const text = value.toString()
          return text.length > LIMITS.returned
            ? failed(
                'size',
                `The script returned ${text.length} characters, and it may return at most ${LIMITS.returned}: return less.`,
              )
            : { type: 'returned', value: text }
        }
        return failure(await rejectionOf(it, result))
      } catch (error) {
        if (error instanceof JSException)
          return failure({
            name: error.name,
            message: error.message,
            stack: error.stack ?? '',
          })
        // The host's own stack ends before the engine's for a value nested very deep.
        if (error instanceof RangeError)
          return failed('memory', 'The script nests calls or data too deep.')
        return failed('engine', `The engine that runs scripts failed: ${String(error)}`)
      } finally {
        try {
          vm?.dispose()
        } catch {
          // The engine is gone already, as after its host's stack ended.
        }
      }
    },
  }
}
