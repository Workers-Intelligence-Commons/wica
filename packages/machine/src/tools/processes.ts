// The commands the machine runs: a command awaited to its end, and long processes kept as tasks in
// the sense of the MCP Tasks extension, with an identifier, a state, and output read from a
// position. Tasks live in this process only: when the machine restarts, they are gone.
//
// This is the one place that runs a command, so it is the one place that checks it against the
// machine's settings, whoever asks (ADR 0052).

import { type ChildProcess, spawn, spawnSync } from 'node:child_process'
import { checkCommand } from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'
import type { ProcessTask, TaskStatus } from '@workers-intelligence-commons/wica-core/protocol'
import { allowedPath } from './files.ts'
import { authorize, type Guard, type ToolFailure } from './outcome.ts'

export type { ProcessTask, TaskStatus }

/** Output read from a position. `from` is later than the position asked when older output was dropped. */
export type ProcessOutput = {
  readonly output: string
  readonly from: number
  /** The position to read from next. */
  readonly next: number
  readonly status: TaskStatus
  readonly exitCode: number | null
}

/** A command as it starts: its shell line and its working folder. */
type Started = { readonly command: string; readonly cwd: string }

/** The variables of this process but Wica's own, some of which hold its passwords. */
const withoutWica = () =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('WICA_')))

const start = ({ command, cwd }: Started): ChildProcess =>
  // Its own process group, so that stopping it stops what the shell started too.
  spawn('/bin/sh', ['-c', command], {
    cwd,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: withoutWica(),
  })

function signalGroup({ pid }: ChildProcess, name: NodeJS.Signals): void {
  try {
    if (pid !== undefined) process.kill(-pid, name)
  } catch {
    // The group already ended.
  }
}

function stopGroup(child: ChildProcess, graceMs: number): void {
  signalGroup(child, 'SIGTERM')
  const timer = setTimeout(() => signalGroup(child, 'SIGKILL'), graceMs)
  child.once('close', () => clearTimeout(timer))
}

/** Runs a command through the shell and returns its output and exit code once it ends. */
function runCommand(
  started: Started,
  options: {
    readonly timeoutMs: number
    readonly maxOutput: number
    readonly signal?: AbortSignal | undefined
  },
): Promise<Result<string, ToolFailure>> {
  return new Promise((resolve) => {
    const child = start(started)
    let out = ''
    let dropped = 0
    const append = (chunk: Buffer) => {
      out += chunk.toString('utf8')
      if (out.length > options.maxOutput) {
        dropped += out.length - options.maxOutput
        out = out.slice(-options.maxOutput)
      }
    }
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      stopGroup(child, 2000)
    }, options.timeoutMs)
    const abort = () => stopGroup(child, 2000)
    options.signal?.addEventListener('abort', abort, { once: true })
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve(fail({ _tag: 'Failed', message: error.message }))
    })
    child.on('close', (code, signal) => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
      const head = dropped > 0 ? `[${dropped} earlier characters dropped]\n` : ''
      const end = timedOut
        ? `[stopped after ${options.timeoutMs} ms]`
        : `[exit code: ${code ?? signal}]`
      resolve(ok(`${head}${out}\n${end}`))
    })
  })
}

type Running = {
  task: ProcessTask
  child: ChildProcess
  /** Output kept, which starts at position `start`. */
  kept: string
  start: number
  stopping: boolean
  waiters: Set<() => void>
}

let known: string | null = null

/**
 * The name of the account this machine runs under, such as `ada`, or `computer\ada` on Windows, as
 * the system itself gives it: Bun's `userInfo()` reads it from the environment, which a process
 * started under another account can inherit. `null` when the system does not name it.
 */
export function runningAccount(): string | null {
  if (known !== null) return known
  const [program, args] = process.platform === 'win32' ? ['whoami', []] : ['id', ['-un']]
  const asked = spawnSync(program as string, args as string[], {
    encoding: 'utf8',
    timeout: 5000,
    windowsHide: true,
  })
  const name = asked.status === 0 ? asked.stdout.trim() : ''
  if (name !== '') known = name
  return known
}

/**
 * The commands of the machine: each one runs once the settings open the shell and the person
 * confirmed it when they ask to, and a long one stays a task whose output is read
 * from a position.
 */
export class Processes {
  readonly #guard: Guard
  readonly #tasks = new Map<string, Running>()
  readonly #retain: number

  /** `retain` is how many characters of output each task keeps; older output is dropped. */
  constructor(guard: Guard, options: { readonly retain?: number } = {}) {
    this.#guard = guard
    this.#retain = options.retain ?? 1_000_000
  }

  /**
   * How `command` starts, in its real working folder, once the settings open the shell to the
   * account this machine runs under, and confirmed when they say so. `cwd` is relative to the machine's working folder; absent, it is that folder.
   */
  async #allowed(
    command: string,
    cwd: string | undefined,
    action: 'command' | 'process',
  ): Promise<Result<Started, ToolFailure>> {
    const decision = checkCommand(this.#guard.policy, command, runningAccount())
    if (decision.kind === 'deny') return fail(decision.refusal)
    const verb = action === 'command' ? 'run' : 'start'
    // The command's own question or confirmation covers its working folder.
    const folder = await allowedPath(
      this.#guard,
      cwd ?? '.',
      'read',
      (real) => `${verb} "${command}" in ${real}`,
      false,
    )
    if (!folder.ok) return folder
    const asked = await authorize(
      this.#guard,
      decision,
      action,
      `${verb} "${command}" in ${folder.value}`,
    )
    return asked.ok ? ok({ command, cwd: folder.value }) : asked
  }

  /** Runs `command` in `cwd` and returns its output and exit code once it ends. */
  async run(
    command: string,
    cwd: string | undefined,
    options: {
      readonly timeoutMs: number
      readonly maxOutput: number
      readonly signal?: AbortSignal | undefined
    },
  ): Promise<Result<string, ToolFailure>> {
    const allowed = await this.#allowed(command, cwd, 'command')
    if (!allowed.ok) return allowed
    return runCommand(allowed.value, options)
  }

  /** Starts `command` in `cwd` as a task. */
  async start(command: string, cwd: string | undefined): Promise<Result<ProcessTask, ToolFailure>> {
    const allowed = await this.#allowed(command, cwd, 'process')
    if (!allowed.ok) return allowed
    return ok(this.#spawn(allowed.value))
  }

  #spawn(started: Started): ProcessTask {
    const taskId = crypto.randomUUID()
    const { command, cwd } = started
    const child = start(started)
    const running: Running = {
      task: { taskId, command, cwd, status: 'working', exitCode: null },
      child,
      kept: '',
      start: 0,
      stopping: false,
      waiters: new Set(),
    }
    const wake = () => {
      for (const waiter of running.waiters) waiter()
      running.waiters.clear()
    }
    const append = (chunk: Buffer) => {
      running.kept += chunk.toString('utf8')
      const over = running.kept.length - this.#retain
      if (over > 0) {
        running.kept = running.kept.slice(over)
        running.start += over
      }
      wake()
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    const end = (status: TaskStatus, exitCode: number | null) => {
      running.task = { ...running.task, status, exitCode }
      wake()
    }
    child.on('error', (error) => {
      running.kept += `[could not start: ${error.message}]\n`
      end('failed', null)
    })
    child.on('close', (code) => {
      if (running.stopping) end('cancelled', code)
      else end(code === 0 ? 'completed' : 'failed', code)
    })
    this.#tasks.set(taskId, running)
    return running.task
  }

  /**
   * The output after `position`. When there is none yet and the task is working, waits up to
   * `waitMs` for some.
   */
  async read(
    taskId: string,
    position: number,
    waitMs: number,
  ): Promise<Result<ProcessOutput, ToolFailure>> {
    const running = this.#tasks.get(taskId)
    if (running === undefined) return fail({ _tag: 'NotFound', what: `the task ${taskId}` })
    const end = () => running.start + running.kept.length
    if (position >= end() && running.task.status === 'working' && waitMs > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          running.waiters.delete(done)
          resolve()
        }, waitMs)
        const done = () => {
          clearTimeout(timer)
          resolve()
        }
        running.waiters.add(done)
      })
    }
    const from = Math.max(Math.min(position, end()), running.start)
    return ok({
      output: running.kept.slice(from - running.start),
      from,
      next: end(),
      status: running.task.status,
      exitCode: running.task.exitCode,
    })
  }

  stop(taskId: string): Result<ProcessTask, ToolFailure> {
    const running = this.#tasks.get(taskId)
    if (running === undefined) return fail({ _tag: 'NotFound', what: `the task ${taskId}` })
    if (running.task.status === 'working' && !running.stopping) {
      running.stopping = true
      stopGroup(running.child, 5000)
    }
    return ok(running.task)
  }

  list(): ProcessTask[] {
    return [...this.#tasks.values()].map((r) => r.task)
  }

  /** Stops every working task, as the machine does when it shuts down. */
  stopAll(): void {
    for (const id of this.#tasks.keys()) this.stop(id)
  }
}
