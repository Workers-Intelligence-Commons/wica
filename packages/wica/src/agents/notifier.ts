// Carries notifications from agents and from Wica to the person, through the channels the
// composition root chose, as the person's settings route them.

import { fail, ok, type Result } from '../result.ts'
import type {
  AgentStore,
  ChannelFailure,
  ChannelTarget,
  Notification,
  NotificationChannel,
  StorageUnavailable,
} from './port.ts'
import { usable } from './port.ts'
import { route } from './routing.ts'

/** What became of one notification: sent to targets, some of which failed, or held. */
export type Delivery =
  | {
      readonly kind: 'sent'
      readonly sent: number
      readonly failures: readonly ChannelFailure[]
    }
  | { readonly kind: 'held'; readonly until: Date }

export type Notifier = {
  notify(notification: Notification): Promise<Result<Delivery, StorageUnavailable>>
  /** Sends the held notifications whose quiet hours ended at `now`. */
  releaseHeld(): Promise<Result<number, StorageUnavailable>>
}

export function createNotifier(deps: {
  readonly store: AgentStore
  readonly channels: readonly NotificationChannel[]
  readonly now: () => Date
  readonly newId: () => string
}): Notifier {
  const channelOf = (target: ChannelTarget) =>
    deps.channels.find((c) => c.channel === target.channel) as
      | NotificationChannel<typeof target>
      | undefined

  async function send(
    targets: readonly ChannelTarget[],
    notification: Notification,
  ): Promise<Delivery> {
    const failures: ChannelFailure[] = []
    let sent = 0
    for (const target of targets) {
      // An address not yet proved to be the person's receives nothing but its confirmation.
      if (!usable(target)) continue
      const channel = channelOf(target)
      if (channel === undefined) {
        failures.push({
          _tag: 'ChannelUnavailable',
          channel: target.channel,
          cause: 'this server has no such channel',
        })
        continue
      }
      const result = await channel.send(target, notification)
      if (result.ok) sent++
      else failures.push(result.failure)
    }
    return { kind: 'sent', sent, failures }
  }

  return {
    async notify(notification) {
      const settings = await deps.store.notificationSettings(notification.personId)
      if (!settings.ok) return settings
      const now = deps.now()
      const decided = route(settings.value, notification.urgency, now)
      if (decided.kind === 'hold') {
        const held = await deps.store.holdNotification({
          ...notification,
          id: deps.newId(),
          until: decided.until,
        })
        if (!held.ok) return held
        return ok({ kind: 'held', until: decided.until })
      }
      return ok(await send(decided.targets, notification))
    },

    async releaseHeld() {
      const now = deps.now()
      const due = await deps.store.dueNotifications(now)
      if (!due.ok) return due
      let released = 0
      for (const held of due.value) {
        const settings = await deps.store.notificationSettings(held.personId)
        if (!settings.ok) return settings
        const decided = route(settings.value, held.urgency, now)
        // Quiet hours the person moved since may hold it again.
        if (decided.kind === 'hold') continue
        const { id: _id, until: _until, ...notification } = held
        await send(decided.targets, notification)
        const dropped = await deps.store.releaseNotification(held.id)
        if (!dropped.ok) return fail(dropped.failure)
        released++
      }
      return ok(released)
    },
  }
}
