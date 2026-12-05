// The processes the machine runs: a command awaited to its end, and long processes kept as tasks in
// the sense of the MCP Tasks extension, with an identifier, a state, and output read from a
// position. Tasks live in this process only: when the machine restarts, they are gone.

import { type ChildProcess, spawn } from 'node:child_process'
import { fail, ok, type Result } from '../result.ts'
import type { ToolFailure } from './outcome.ts'

/** The states of an MCP task that a process can be in. */
export type TaskStatus = 'working' | 'completed' | 'failed' | 'cancelled'

export type ProcessTask = {
  readonly taskId: string
  readonly command: string
  readonly cwd: string
  readonly status: TaskStatus
  readonly exitCode: number | null
}

/** Output read from a position. `from` is later than the position asked when older output was dropped. */
export type ProcessOutput = {
  readonly output: string
  readonly from: number
  /** The position to read from next. */
  readonly next: number
  readonly status: TaskStatus
  readonly exitCode: number | null
}

const shell = (command: string, cwd: string): ChildProcess =>
  // Its own process group, so that stopping it stops what the shell started too.
  spawn('/bin/sh', ['-c', command], { cwd, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })

function stopGroup(child: ChildProcess, graceMs: number): void {
  const signal = (name: NodeJS.Signals) => {
    try {
      if (child.pid !== undefined) process.kill(-child.pid, name)
    } catch {
      // The group already ended.
    }
  }
  signal('SIGTERM')
  const timer = setTimeout(() => signal('SIGKILL'), graceMs)
  child.once('close', () => clearTimeout(timer))
}

/** Runs a command through the shell and returns its output and exit code once it ends. */
export function runCommand(
  command: string,
  cwd: string,
  options: {
    readonly timeoutMs: number
    readonly maxOutput: number
    readonly signal?: AbortSignal
  },
): Promise<Result<string, ToolFailure>> {
  return new Promise((resolve) => {
    const child = shell(command, cwd)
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

/** The long processes of the machine, each a task whose output is read from a position. */
export class Processes {
  readonly #tasks = new Map<string, Running>()
  readonly #retain: number

  /** `retain` is how many characters of output each task keeps; older output is dropped. */
  constructor(options: { readonly retain?: number } = {}) {
    this.#retain = options.retain ?? 1_000_000
  }

  start(command: string, cwd: string): ProcessTask {
    const taskId = crypto.randomUUID()
    const child = shell(command, cwd)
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
