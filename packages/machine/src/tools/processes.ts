// The commands the machine runs: a command awaited to its end, and long processes kept as tasks in
// the sense of the MCP Tasks extension, with an identifier, a state, and output read from a
// position. Tasks live in this process only: when the machine restarts, they are gone.
//
// This is the one place that runs a command, so it is the one place that checks it against the
// machine's settings, whoever asks (ADR 0052).

import { type ChildProcess, spawn } from 'node:child_process'
import { checkCommand } from '../policy/policy.ts'
import { fail, ok, type Result } from '../result.ts'
import type { ProcessTask, TaskStatus } from '../protocol/tools.ts'
import { type ClosedSpace, type CommandLine, placed, type WhenNotKept } from './closed-space.ts'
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

/** A command as it starts: its line, its working folder, and the closed space it runs in, if any. */
type Started = { readonly line: CommandLine; readonly cwd: string; readonly space?: ClosedSpace }

/** The variables of this process but Wica's own, some of which hold its passwords. */
const withoutWica = () =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('WICA_')))

const start = ({ line, cwd, space }: Started): ChildProcess =>
  // Its own process group, so that stopping it stops what the shell started too.
  spawn(line.command, line.args, {
    cwd,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...(space ? { env: withoutWica() } : {}),
  })

function signalGroup(group: number | undefined, name: NodeJS.Signals): void {
  try {
    if (group !== undefined) process.kill(-group, name)
  } catch {
    // The group already ended.
  }
}

function stopGroup(child: ChildProcess, graceMs: number, space: ClosedSpace | undefined): void {
  const { pid } = child
  // In a closed space the command leads a group of its own, which ends before the space does; the
  // end of the space then ends everything left in it.
  if (space === undefined || pid === undefined) signalGroup(pid, 'SIGTERM')
  else void space.groupOf(pid).then((group) => signalGroup(group ?? pid, 'SIGTERM'))
  const timer = setTimeout(() => signalGroup(pid, 'SIGKILL'), graceMs)
  child.once('close', () => clearTimeout(timer))
}

/** Runs a program of the machine's own to its end, such as a try of the closed space. */
export const runs = (
  line: CommandLine,
): Promise<{ readonly code: number | null; readonly error: string }> =>
  new Promise((resolve) => {
    const child = spawn(line.command, line.args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      timeout: 10_000,
    })
    let error = ''
    child.stderr.on('data', (chunk: Buffer) => (error += chunk.toString('utf8')))
    child.once('error', ({ message }) => resolve({ code: null, error: message }))
    child.once('close', (code) => resolve({ code, error: error.trim().split('\n')[0] ?? '' }))
  })

/** Added to the output of a command that could not write, whose agent may not know why. */
const WRITES =
  '[Here, a command writes only in the folders this machine exposes, in its temporary folder and in the caches of package managers.]'
const READ_ONLY = /read-only file system|EROFS/iu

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
      stopGroup(child, 2000, started.space)
    }, options.timeoutMs)
    const abort = () => stopGroup(child, 2000, started.space)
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
      const why = started.space && READ_ONLY.test(out) ? `${WRITES}\n` : ''
      resolve(ok(`${head}${out}\n${why}${end}`))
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
  readonly space: ClosedSpace | undefined
  waiters: Set<() => void>
}

/**
 * The commands of the machine: each one runs once the settings, the person's answer or their
 * confirmation let it run in its working folder, and a long one stays a task whose output is read
 * from a position.
 *
 * With a `space`, each one runs closed in it, away from Wica's own files and the machine's key.
 * Where the computer cannot keep it there, `whenNotKept` decides: as on the computer of a local Wica,
 * the person is asked each time and no rule allows it in advance (ADR 0056); otherwise it runs as it
 * would without the space.
 */
export class Processes {
  readonly #guard: Guard
  readonly #tasks = new Map<string, Running>()
  readonly #retain: number
  readonly #space: ClosedSpace | undefined
  readonly #whenNotKept: WhenNotKept

  /** `retain` is how many characters of output each task keeps; older output is dropped. */
  constructor(
    guard: Guard,
    options: {
      readonly retain?: number
      readonly space?: ClosedSpace | undefined
      readonly whenNotKept?: WhenNotKept
    } = {},
  ) {
    this.#guard = guard
    this.#space = options.space
    this.#whenNotKept = options.whenNotKept ?? 'ask'
    this.#retain = options.retain ?? 1_000_000
  }

  /**
   * How `command` starts, in its real working folder, once the settings let it run there: one they
   * deny is refused, one they do not decide is asked about, and an allowed one is confirmed when they
   * say so. `cwd` is relative to the machine's working folder; absent, it is that folder.
   */
  async #allowed(
    command: string,
    cwd: string | undefined,
    action: 'command' | 'process',
  ): Promise<Result<Started, ToolFailure>> {
    const decision = checkCommand(this.#guard.policy, command)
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
    const line = { command: '/bin/sh', args: ['-c', command] }
    const space = this.#space
    const at = await placed(space, this.#whenNotKept, line, this.#guard.policy)
    const asked = await authorize(
      this.#guard,
      decision,
      action,
      `${verb} "${command}" in ${folder.value}`,
      at.eachTime,
    )
    if (!asked.ok) return asked
    return ok(
      space && at.closed
        ? { line: at.line, cwd: folder.value, space }
        : { line, cwd: folder.value },
    )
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
    return ok(this.#spawn(command, allowed.value))
  }

  #spawn(command: string, started: Started): ProcessTask {
    const taskId = crypto.randomUUID()
    const { cwd, space } = started
    const child = start(started)
    const running: Running = {
      task: { taskId, command, cwd, status: 'working', exitCode: null },
      child,
      kept: '',
      start: 0,
      stopping: false,
      space,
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
      stopGroup(running.child, 5000, running.space)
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
