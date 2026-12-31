// The programs a conversation started on a machine and left running (ADR 0012), which end with the
// right to have them (ADR 0082): when the conversation is put away or may no longer use the machine,
// or when whoever asked for one may no longer talk to its agent. A machine that is away then is told
// later, so a program is forgotten only once its machine answered.

import type {
  MachineConnection,
  MachineLinks,
  MachineStore,
  MachineTask,
  StorageUnavailable,
} from './port.ts'
import type { Result } from '../result.ts'

/** Whether something is so, or `null` when that cannot be known now, and nothing ends for it. */
type Asked = Promise<boolean | null>

export type StartedProgramsDeps = {
  readonly store: Pick<MachineStore, 'startedTasks' | 'leaveTasks' | 'removeTask'>
  readonly links: Pick<MachineLinks, 'call' | 'online'>
  /** Whether the conversation may use the machine now. */
  readonly mayUse: (conversationId: string, machineId: string) => Asked
  /** Whether each of these people may still talk to the conversation. */
  readonly mayAsk: (conversationId: string, askedBy: readonly string[]) => Asked
  readonly now: () => Date
}

export type StartedPrograms = {
  /**
   * Stops the programs that lost their right, and says when to look again: a right that ends at a
   * date tells nobody. `changed` names a conversation whose accesses just changed: a program of it
   * that does not say who asked for it ends too, since they may be the one who lost theirs.
   */
  look(changed?: string): Promise<Date | null>
  /**
   * Has the programs of these conversations stop, as the conversations are put away: at once, or
   * when their machine is back. Once this succeeded, erasing a conversation forgets none of them.
   */
  leave(conversationIds: readonly string[]): Promise<Result<void, StorageUnavailable>>
}

/** Whether the machine answered that the program is stopped, or that it runs none of that name. */
async function stopTask(
  store: Pick<MachineStore, 'removeTask'>,
  call: (tool: string, input: Record<string, unknown>) => Promise<{ readonly ok: boolean }>,
  { machineId, taskId }: MachineTask,
): Promise<boolean> {
  const stopped = await call('stop_process', { task_id: taskId }).catch(() => ({ ok: false }))
  return stopped.ok && (await store.removeTask(machineId, taskId)).ok
}

/** Stops on a machine that just connected the programs whose conversation was put away meanwhile. */
export async function stopLeftPrograms(
  store: Pick<MachineStore, 'tasks' | 'removeTask'>,
  link: Pick<MachineConnection, 'machineId' | 'call'>,
): Promise<void> {
  const started = await store.tasks(link.machineId)
  const left = started.ok ? started.value.filter((task) => task.conversationId === null) : []
  const call = async (tool: string, input: Record<string, unknown>) => {
    await link.call(tool, input)
    return { ok: true }
  }
  await Promise.all(left.map((task) => stopTask(store, call, task)))
}

/** How long until the programs that others asked for are looked at again. */
export const LOOK_AGAIN_MS = 5 * 60_000
/** The same for a program to stop whose machine did not answer. */
const TRY_AGAIN_MS = 60_000

export function startedPrograms(deps: StartedProgramsDeps): StartedPrograms {
  /** Whether the program lost its right, by what is known now. */
  async function isOver(
    { conversationId, machineId, askedBy }: MachineTask,
    changed: string | undefined,
  ): Promise<boolean> {
    if (conversationId === null) return true
    if (askedBy === null && conversationId === changed) return true
    if ((await deps.mayUse(conversationId, machineId)) === false) return true
    return (await deps.mayAsk(conversationId, askedBy ?? [])) === false
  }

  const stop = (task: MachineTask) =>
    stopTask(
      deps.store,
      (tool, input) => deps.links.call(task.machineId, { tool, input, wait: null }),
      task,
    )

  /** How long until the program is tried again; `null` when what makes it stop will say so. */
  async function ended(task: MachineTask): Promise<number | null> {
    if (task.conversationId !== null) return (await stop(task)) ? null : TRY_AGAIN_MS
    // A machine that is away stops these by itself when it connects.
    const online = await deps.links.online(task.machineId)
    if (online.ok && !online.value) return null
    return (await stop(task)) ? null : TRY_AGAIN_MS
  }

  return {
    async look(changed) {
      const after = (ms: number) => new Date(deps.now().getTime() + ms)
      const started = await deps.store.startedTasks()
      if (!started.ok) return after(TRY_AGAIN_MS)
      const waits = await Promise.all(
        started.value.map(async (task) => {
          if (await isOver(task, changed)) return ended(task)
          return (task.askedBy ?? []).length > 0 ? LOOK_AGAIN_MS : null
        }),
      )
      const soonest = Math.min(...waits.filter((wait) => wait !== null))
      return Number.isFinite(soonest) ? after(soonest) : null
    },
    leave: (conversationIds) => deps.store.leaveTasks(conversationIds),
  }
}
