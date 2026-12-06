// Calls from the hub to a person's machines. A call to an offline machine fails or waits, depending
// on how it was made: an awaited call fails at once, a background call waits for the machine up to
// its deadline. The hub records which process task belongs to which conversation.

import { startedTaskId } from '@workers-intelligence-commons/wica-machine/protocol'
import { fail, ok } from '../result.ts'
import type { CallFailure, MachineCalls, MachineLinks, MachineStore } from './port.ts'

export function machineCalls(deps: {
  readonly store: MachineStore
  readonly links: MachineLinks
  readonly now: () => Date
}): MachineCalls {
  const { store, links, now } = deps
  const find: MachineCalls['find'] = async (owner, machine) => {
    const owned = await store.machines(owner)
    if (!owned.ok) return fail({ _tag: 'StorageUnavailable', cause: owned.failure.cause })
    const paired =
      owned.value.find((m) => m.id === machine) ?? owned.value.find((m) => m.name === machine)
    if (paired) return ok({ id: paired.id, name: paired.name, kind: 'machine' })
    const registered = await store.endpoints(owner)
    if (!registered.ok) return fail({ _tag: 'StorageUnavailable', cause: registered.failure.cause })
    const endpoint =
      registered.value.find((e) => e.id === machine) ??
      registered.value.find((e) => e.name === machine)
    return endpoint
      ? ok({ id: endpoint.id, name: endpoint.name, kind: 'endpoint' })
      : fail({ _tag: 'UnknownMachine', machine })
  }
  return {
    find,
    async call(call) {
      const target = await find(call.owner, call.machine)
      if (!target.ok) return target
      const id = target.value.id
      const result = await links.call(id, {
        tool: call.tool,
        input: call.input,
        wait: call.mode.kind === 'awaited' ? null : call.mode.deadline,
        ...(call.signal ? { signal: call.signal } : {}),
      })
      if (!result.ok) {
        const failure = result.failure
        const mapped: CallFailure =
          failure._tag === 'LinkUnavailable'
            ? failure
            : failure._tag === 'ConnectionLost'
              ? { _tag: 'ConnectionLost', machine: call.machine, cause: failure.cause }
              : { _tag: failure._tag, machine: call.machine }
        return fail(mapped)
      }
      const taskId =
        target.value.kind === 'machine' && call.tool === 'start_process'
          ? startedTaskId(result.value)
          : null
      const current = taskId === null ? null : await store.machine(id)
      if (taskId !== null && current?.ok && current.value?.bootId) {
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
      return ok(result.value)
    },
  }
}
