// Calls from Wica to a person's machines. A call to an offline machine fails or waits, depending
// on how it was made: an awaited call fails at once, a background call waits for the machine up to
// its deadline. Wica records which process task belongs to which conversation.

import { startedTaskId } from '../protocol/index.ts'
import { fail, ok, type Result } from '../result.ts'
import type {
  CallFailure,
  MachineEndpoint,
  Machine,
  MachineTarget,
  SendDecision,
  LinkCall,
  LinkFailure,
  MachineCall,
  MachineCalls,
  MachineLinks,
  MachineStore,
  ToolResult,
} from './port.ts'

/** How often a call that must run a step before it is sent asks whether its machine came back. */
const ONLINE_POLL_MS = 1000

const linkCall = (call: MachineCall, wait: Date | null): LinkCall => ({
  tool: call.tool,
  input: call.input,
  wait,
  // A program starts at once, and one whose start was cut short would run with nothing to say so.
  ...(call.signal && call.tool !== 'start_process' ? { signal: call.signal } : {}),
})

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', done, { once: true })
    function done() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
  })

/** A paired machine as a call's target. */
const paired = (m: Machine): MachineTarget => ({
  id: m.id,
  name: m.name,
  kind: 'machine',
  owner: m.owner,
  visibility: m.visibility,
})

export type MachineNamesOptions = {
  readonly store: MachineStore
  /**
   * The organizations of a person, whose shared machines they reach; absent, a person reaches
   * their own machines and those shared with the instance.
   */
  readonly organizationsOf?: (
    personId: string,
  ) => Promise<Result<readonly string[], { readonly _tag: string; readonly cause: unknown }>>
}

/** The machines a person reaches, and the one a name of theirs means. */
export function machineNames(deps: MachineNamesOptions): Pick<MachineCalls, 'find' | 'reachable'> {
  const { store } = deps
  const reachable: MachineCalls['reachable'] = async (owner) => {
    const organizations = deps.organizationsOf ? await deps.organizationsOf(owner) : ok([])
    if (!organizations.ok)
      return fail({ _tag: 'StorageUnavailable', cause: organizations.failure.cause })
    const found = await store.machinesFor(owner, organizations.value)
    if (!found.ok) return fail({ _tag: 'StorageUnavailable', cause: found.failure.cause })
    // The person's own machines come first, so their name wins over a shared one's.
    return ok([
      ...found.value.filter((m) => m.owner === owner),
      ...found.value.filter((m) => m.owner !== owner),
    ])
  }
  const find: MachineCalls['find'] = async (owner, machine) => {
    const machines = await reachable(owner)
    if (!machines.ok) return machines
    const registered = await store.endpoints(owner)
    if (!registered.ok) return fail({ _tag: 'StorageUnavailable', cause: registered.failure.cause })
    const endpoint = (e: MachineEndpoint): MachineTarget => ({
      id: e.id,
      name: e.name,
      kind: 'endpoint',
      owner,
      visibility: { level: 'private' },
    })
    const own = machines.value.filter((m) => m.owner === owner)
    const shared = machines.value.filter((m) => m.owner !== owner)
    const machineById = machines.value.find((m) => m.id === machine)
    if (machineById) return ok(paired(machineById))
    const endpointById = registered.value.find((e) => e.id === machine)
    if (endpointById) return ok(endpoint(endpointById))
    const ownMachine = own.find((m) => m.name === machine)
    if (ownMachine) return ok(paired(ownMachine))
    const ownEndpoint = registered.value.find((e) => e.name === machine)
    if (ownEndpoint) return ok(endpoint(ownEndpoint))
    // A name two shared machines carry names neither: the agent names it by its identifier.
    const named = shared.filter((m) => m.name === machine)
    return named.length === 1 && named[0]
      ? ok(paired(named[0]))
      : fail({ _tag: 'UnknownMachine', machine })
  }
  return { find, reachable }
}

export function machineCalls(
  deps: MachineNamesOptions & {
    readonly links: MachineLinks
    readonly now: () => Date
    /** Told once a program that was started is kept, whose right may have ended meanwhile. */
    readonly started?: () => void
  },
): MachineCalls {
  const { store, links, now } = deps
  const { find, reachable } = machineNames(deps)
  /**
   * Runs `beforeSend` once the machine is online, then sends the call without waiting, so that
   * nothing reaches the machine before `beforeSend` succeeded. The links wait for a machine only
   * as part of a call, so a call that must wait asks whether the machine is online until its
   * deadline. A machine that went offline in between received nothing, so the call waits again.
   */
  const sendAfter = async (
    beforeSend: () => Promise<SendDecision>,
    id: string,
    call: MachineCall,
  ): Promise<
    Result<
      ToolResult,
      LinkFailure | { readonly _tag: 'NotRecorded' } | { readonly _tag: 'Refused' }
    >
  > => {
    const deadline = call.mode.kind === 'awaited' ? null : call.mode.deadline
    for (;;) {
      const online = await links.online(id)
      if (!online.ok) return online
      if (online.value) {
        const decision = await beforeSend()
        if (decision === 'refused') return fail({ _tag: 'Refused' })
        if (decision === 'unrecorded') return fail({ _tag: 'NotRecorded' })
        const sent = await links.call(id, linkCall(call, null))
        if (sent.ok || sent.failure._tag !== 'MachineOffline' || deadline === null) return sent
      } else if (deadline === null) return fail({ _tag: 'MachineOffline' })
      const left = deadline.getTime() - now().getTime()
      if (left <= 0 || call.signal?.aborted) return fail({ _tag: 'DeadlineExceeded' })
      await pause(Math.min(ONLINE_POLL_MS, left), call.signal)
    }
  }
  return {
    find,
    reachable,
    async call(call) {
      const target = await find(call.owner, call.machine)
      if (!target.ok) return target
      const id = target.value.id
      const result = call.beforeSend
        ? await sendAfter(call.beforeSend, id, call)
        : await links.call(
            id,
            linkCall(call, call.mode.kind === 'awaited' ? null : call.mode.deadline),
          )
      if (!result.ok) {
        const failure = result.failure
        const mapped: CallFailure =
          failure._tag === 'Refused'
            ? { _tag: 'UnknownMachine', machine: target.value.name }
            : failure._tag === 'NotRecorded'
              ? {
                  _tag: 'StorageUnavailable',
                  cause: new Error('the call could not be recorded as sent'),
                }
              : failure._tag === 'LinkUnavailable'
                ? failure
                : failure._tag === 'ConnectionLost'
                  ? { _tag: 'ConnectionLost', machine: target.value.name, cause: failure.cause }
                  : { _tag: failure._tag, machine: target.value.name }
        return fail(mapped)
      }
      const taskId =
        target.value.kind === 'machine' && call.tool === 'start_process'
          ? startedTaskId(result.value)
          : null
      const current = taskId === null ? null : await store.machine(id)
      if (taskId !== null && current?.ok && current.value?.bootId) {
        // The process runs whether or not this record is written. One whose conversation was erased
        // meanwhile is kept under none, and so stops.
        const task = {
          machineId: id,
          taskId,
          conversationId: call.conversationId,
          askedBy: call.askedBy,
          bootId: current.value.bootId,
          createdAt: now(),
        }
        const recorded = await store.recordTask(task)
        if (!recorded.ok) await store.recordTask({ ...task, conversationId: null })
        deps.started?.()
      }
      return ok(result.value)
    },
  }
}
