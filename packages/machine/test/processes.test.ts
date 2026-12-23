import { expect, test } from 'bun:test'
import { tmpdir } from 'node:os'
import { closedPolicy } from '../src/policy/policy.ts'
import { Processes, runningAccount } from '../src/tools/processes.ts'

/** A machine whose settings let every command run in the temporary folder. */
const everything = {
  policy: {
    ...closedPolicy,
    folders: [{ path: tmpdir(), readOnly: false }],
    shell: runningAccount(),
  },
  confirm: async () => false,
}

const start = async (processes: Processes, command: string) => {
  const started = await processes.start(command, tmpdir())
  if (!started.ok) throw new Error(started.failure._tag)
  return started.value
}

const read = async (processes: Processes, id: string, position: number, waitMs = 0) => {
  const result = await processes.read(id, position, waitMs)
  if (!result.ok) throw new Error(result.failure._tag)
  return result.value
}

test('stopping a task stops what its shell started, and the task ends cancelled', async () => {
  const processes = new Processes(everything)
  // The shell starts a child that would outlive the shell if only the shell were stopped.
  const task = await start(processes, 'sleep 30 & echo $!; wait')
  const child = Number((await read(processes, task.taskId, 0, 5000)).output.trim())
  expect(child).toBeGreaterThan(0)
  processes.stop(task.taskId)
  let state = await read(processes, task.taskId, 0)
  for (let i = 0; i < 100 && state.status === 'working'; i++) {
    await Bun.sleep(20)
    state = await read(processes, task.taskId, 0)
  }
  expect(state.status).toBe('cancelled')
  const alive = () => {
    try {
      process.kill(child, 0)
      return true
    } catch {
      return false
    }
  }
  expect(alive()).toBe(false)
})

test('a reader behind the output a task kept resumes where the kept output starts', async () => {
  const processes = new Processes(everything, { retain: 10 })
  const task = await start(processes, 'printf 0123456789abcdefghij')
  let state = await read(processes, task.taskId, 0, 5000)
  while (state.status === 'working') state = await read(processes, task.taskId, state.next, 5000)
  expect(await read(processes, task.taskId, 0)).toEqual({
    output: 'abcdefghij',
    from: 10,
    next: 20,
    status: 'completed',
    exitCode: 0,
  })
  expect(await read(processes, task.taskId, 15)).toEqual(
    expect.objectContaining({ output: 'fghij', from: 15 }),
  )
})

test('a task that fails ends failed with its exit code', async () => {
  const processes = new Processes(everything)
  const task = await start(processes, 'echo no >&2; exit 3')
  let state = await read(processes, task.taskId, 0, 5000)
  while (state.status === 'working') state = await read(processes, task.taskId, state.next, 5000)
  expect([state.status, state.exitCode]).toEqual(['failed', 3])
  expect((await read(processes, task.taskId, 0)).output).toBe('no\n')
})
