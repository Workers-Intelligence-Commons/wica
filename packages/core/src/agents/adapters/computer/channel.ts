import type { Message } from '@workers-intelligence-commons/wica-client/notifications'
import type { MachineLinks, MachineStore } from '../../../machines/port.ts'
import { SHOW_NOTIFICATIONS } from '../../../protocol/index.ts'
import { fail, ok, type Result } from '../../../result.ts'
import type { ChannelFailure, ChannelTarget, NotificationChannel } from '../../port.ts'
import { newMessage, waitingMessage } from '../shown.ts'

type ComputerTarget = Extract<ChannelTarget, { channel: 'computer' }>

/** How long the application has to answer, since the person's next message waits for it. */
const ANSWER_MS = 10_000

const unavailable = (cause: unknown): Result<never, ChannelFailure> =>
  fail({ _tag: 'ChannelUnavailable', channel: 'computer', cause })

/**
 * Notifications on a computer where Wica's application runs (ADR 0094), over the connection the
 * computer keeps as one of the person's machines. The application shows them.
 */
export function computerChannel(options: {
  readonly machines: Pick<MachineStore, 'machine'>
  readonly links: Pick<MachineLinks, 'call'>
}): NotificationChannel<ComputerTarget> {
  const { machines, links } = options
  async function tell(target: ComputerTarget, message: Message) {
    const machine = await machines.machine(target.endpoint)
    if (!machine.ok) return unavailable(machine.failure)
    if (machine.value === null) return fail({ _tag: 'TargetGone', channel: 'computer' } as const)
    const told = await links.call(target.endpoint, {
      tool: SHOW_NOTIFICATIONS,
      input: message,
      wait: null,
      signal: AbortSignal.timeout(ANSWER_MS),
    })
    if (!told.ok) return unavailable(told.failure)
    return told.value.isError ? unavailable(told.value.content) : ok(undefined)
  }
  return {
    channel: 'computer',
    send: (target, notification, waiting, language) =>
      tell(target, newMessage(notification, waiting, language)),
    async takeBack(target, waiting) {
      const told = await tell(target, waitingMessage(waiting))
      return told.ok ? ok(true) : told
    },
    async belongsTo(endpoint, personId) {
      const machine = await machines.machine(endpoint)
      return machine.ok ? ok(machine.value?.owner === personId) : unavailable(machine.failure)
    },
  }
}
