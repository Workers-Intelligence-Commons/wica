// The programs a conversation started on a machine and left running (ADR 0012), which end with the
// right to have them (ADR 0082): when the conversation may no longer use the machine, or when
// whoever asked for one may no longer talk to its agent. A machine that is away then is told later,
// so a program is forgotten only once its machine answered.

import type { MachineLinks, MachineStore, MachineTask } from './port.ts'

/** Whether something is so, or `null` when that cannot be known now, and nothing ends for it. */
type Asked = Promise<boolean | null>

export type StartedProgramsDeps = {
  readonly store: Pick<MachineStore, 'startedTasks' | 'removeTask'>
  readonly links: Pick<MachineLinks, 'call'>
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
}

/** How long until the programs that others asked for are looked at again. */
export const LOOK_AGAIN_MS = 5 * 60_000
/** The same for a program to stop whose machine did not answer. */
const TRY_AGAIN_MS = 60_000

export function startedPrograms(deps: StartedProgramsDeps): StartedPrograms {
  /** Whether the program lost its right, by what is known now. */
  async function isOver(task: MachineTask, changed: string | undefined): Promise<boolean> {
    if (task.askedBy === null && task.conversationId === changed) return true
    if ((await deps.mayUse(task.conversationId, task.machineId)) === false) return true
    return (await deps.mayAsk(task.conversationId, task.askedBy ?? [])) === false
  }

  /** Whether the machine answered that the program is stopped, or that it runs none of that name. */
  async function stop({ machineId, taskId }: MachineTask): Promise<boolean> {
    const input = { task_id: taskId }
    const stopped = await deps.links
      .call(machineId, { tool: 'stop_process', input, wait: null })
      .catch((cause: unknown) => ({ ok: false, failure: cause }) as const)
    if (!stopped.ok) return false
    return (await deps.store.removeTask(machineId, taskId)).ok
  }

  return {
    async look(changed) {
      const after = (ms: number) => new Date(deps.now().getTime() + ms)
      const started = await deps.store.startedTasks()
      if (!started.ok) return after(TRY_AGAIN_MS)
      const waits = await Promise.all(
        started.value.map(async (task) => {
          if (await isOver(task, changed)) return (await stop(task)) ? null : TRY_AGAIN_MS
          return (task.askedBy ?? []).length > 0 ? LOOK_AGAIN_MS : null
        }),
      )
      const soonest = Math.min(...waits.filter((wait) => wait !== null))
      return Number.isFinite(soonest) ? after(soonest) : null
    },
  }
}
