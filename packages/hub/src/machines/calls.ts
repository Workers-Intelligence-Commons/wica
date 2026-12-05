// Calls from the hub to a person's machines. A call to an offline machine fails or waits, depending
// on how it was made: an awaited call fails at once, a background call waits for the machine up to
// its deadline. The hub records which process task belongs to which conversation.

import { fail, ok } from '../result.ts'
import type { MachineLinks } from './links.ts'
import type { MachineCalls, MachineStore, ToolResult } from './port.ts'

/** The task a successful `start_process` returned, as the machine's tools write it. */
function startedTask(result: ToolResult): string | null {
  if (result.isError) return null
  const first = result.content[0] as { type?: string; text?: string } | undefined
  if (first?.type !== 'text' || first.text === undefined) return null
  try {
    const task = JSON.parse(first.text) as { taskId?: unknown }
    return typeof task.taskId === 'string' ? task.taskId : null
  } catch {
    return null
  }
}

export function machineCalls(deps: {
  readonly store: MachineStore
  readonly links: MachineLinks
  readonly now: () => Date
}): MachineCalls {
  const { store, links, now } = deps
  const find: MachineCalls['find'] = async (owner, machine) => {
    const owned = await store.machines(owner)
    if (!owned.ok) return fail({ _tag: 'StorageUnavailable', cause: owned.failure.cause })
    const found =
      owned.value.find((m) => m.id === machine) ?? owned.value.find((m) => m.name === machine)
    return found ? ok(found) : fail({ _tag: 'UnknownMachine', machine })
  }
  return {
    find,
    async call(call) {
      const machine = await find(call.owner, call.machine)
      if (!machine.ok) return machine
      const id = machine.value.id
      const link =
        call.mode.kind === 'awaited'
          ? links.get(id)
          : await links.waitFor(id, call.mode.deadline, now(), call.signal)
      if (!link) {
        return fail(
          call.mode.kind === 'awaited'
            ? { _tag: 'MachineOffline', machine: call.machine }
            : { _tag: 'DeadlineExceeded', machine: call.machine },
        )
      }
      let result: ToolResult
      try {
        result = await link.call(call.tool, call.input, call.signal)
      } catch (cause) {
        return fail({ _tag: 'ConnectionLost', machine: call.machine, cause })
      }
      const taskId = call.tool === 'start_process' ? startedTask(result) : null
      const current = await store.machine(id)
      if (taskId !== null && current.ok && current.value?.bootId) {
        // The process runs whether or not this record is written; a failure here only loses which
        // conversation it belongs to.
        await store.recordTask({
          machineId: id,
          taskId,
          conversationId: call.conversationId,
          bootId: current.value.bootId,
          createdAt: now(),
        })
      }
      return ok(result)
    },
  }
}
