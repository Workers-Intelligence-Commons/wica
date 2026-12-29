// Starts the engine in a process of its own and starts it again when it dies (ADR 0091), until it is
// stopped. It holds what the engine last said, for the windows to show.

import { utilityProcess, type UtilityProcess } from 'electron'
import type { Answer } from '@workers-intelligence-commons/wica-machine'
import { say } from '../language.ts'
import type {
  EngineConfig,
  EngineFailure,
  FromEngine,
  Link,
  Offer,
  OfferChange,
  Question,
  ToEngine,
} from '../engine/port.ts'

/** The first wait before starting a dead engine again; each failure in a row doubles it. */
const FIRST_WAIT_MS = 300
const LONGEST_WAIT_MS = 30_000
/** An engine that lived this long had started well. */
const WELL_MS = 60_000
/** How long an engine asked to stop may take to finish what it does. */
const STOP_MS = 8000

export type EngineState = {
  readonly status:
    | { readonly state: 'none' | 'starting' | 'running' }
    | { readonly state: 'failed'; readonly failure: EngineFailure }
  readonly launch: string | null
  readonly copy: string | null
  readonly link: Link
  readonly machineId: string | null
  readonly offer: Offer | null
  readonly questions: readonly Question[]
}

const NOTHING: EngineState = {
  status: { state: 'none' },
  launch: null,
  copy: null,
  link: { state: 'connecting' },
  machineId: null,
  offer: null,
  questions: [],
}

export type EngineKeeper = {
  readonly now: () => EngineState
  /** Runs the engine for `config`, read at each start, in place of the one that runs. */
  readonly run: (config: () => EngineConfig) => Promise<void>
  readonly stop: () => Promise<void>
  readonly answer: (id: string, answer: Answer | null) => void
  readonly change: (change: OfferChange) => Promise<string | null>
  readonly pair: () => void
}

export function engineKeeper(options: {
  /** The built program of the engine. */
  readonly program: string
  readonly log: (line: string) => void
  readonly changed: (state: EngineState, message: FromEngine | null) => void
}): EngineKeeper {
  let state = NOTHING
  let child: UtilityProcess | null = null
  let wanted: (() => EngineConfig) | null = null
  let wait = FIRST_WAIT_MS
  let again: ReturnType<typeof setTimeout> | undefined
  const changes = new Map<string, (problem: string | null) => void>()

  const set = (next: Partial<EngineState>, message: FromEngine | null = null) => {
    state = { ...state, ...next }
    options.changed(state, message)
  }
  const send = (message: ToEngine) => child?.postMessage(message)

  function hear(message: FromEngine) {
    switch (message.t) {
      case 'ready':
        return set(
          {
            status: { state: 'running' },
            launch: message.launch,
            copy: message.copy ?? state.copy,
          },
          message,
        )
      case 'failed':
        wanted = null
        return set({ status: { state: 'failed', failure: message.failure } }, message)
      case 'link':
        return set({ link: message.link, machineId: message.machineId }, message)
      case 'offer':
        return set({ offer: message.offer }, message)
      case 'question':
        return set({ questions: [...state.questions, message.question] }, message)
      case 'changed':
        changes.get(message.id)?.(message.problem)
        changes.delete(message.id)
        return
      case 'notify':
        return options.changed(state, message)
      case 'log':
        return options.log(message.line)
      case 'stopped':
    }
  }

  function start(config: () => EngineConfig) {
    set({ ...NOTHING, copy: state.copy, status: { state: 'starting' } })
    const started = Date.now()
    const engine = utilityProcess.fork(options.program, [], {
      serviceName: 'Wica',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child = engine
    for (const stream of [engine.stdout, engine.stderr])
      stream?.on('data', (data: Buffer) => options.log(data.toString().trimEnd()))
    engine.on('message', (message: FromEngine) => {
      if (child === engine) hear(message)
    })
    engine.once('exit', (code) => {
      if (child !== engine) return
      child = null
      for (const done of changes.values()) done(say('desktop', 'restarted'))
      changes.clear()
      if (wanted === null) return
      if (Date.now() - started > WELL_MS) wait = FIRST_WAIT_MS
      options.log(`Wica stopped by itself (code ${code}) and starts again in ${wait} ms.`)
      set({ status: { state: 'starting' }, questions: [], offer: null })
      again = setTimeout(() => {
        if (wanted !== null) start(wanted)
      }, wait)
      wait = Math.min(wait * 2, LONGEST_WAIT_MS)
    })
    engine.postMessage({ t: 'start', config: config() } satisfies ToEngine)
  }

  async function stop() {
    wanted = null
    clearTimeout(again)
    const engine = child
    if (engine !== null) {
      const gone = new Promise<void>((resolve) => engine.once('exit', () => resolve()))
      send({ t: 'stop' })
      const late = setTimeout(() => engine.kill(), STOP_MS)
      await gone
      clearTimeout(late)
    }
    child = null
    set({ ...NOTHING, copy: state.copy })
  }

  return {
    now: () => state,
    async run(config) {
      await stop()
      wanted = config
      wait = FIRST_WAIT_MS
      start(config)
    },
    stop,
    answer(id, answer) {
      send({ t: 'answer', id, answer })
      set({ questions: state.questions.filter((it) => it.id !== id) })
    },
    change(change) {
      if (child === null) return Promise.resolve(say('desktop', 'notRunning'))
      const id = crypto.randomUUID()
      return new Promise((resolve) => {
        changes.set(id, resolve)
        send({ t: 'change', id, change })
      })
    },
    pair: () => send({ t: 'pair' }),
  }
}
