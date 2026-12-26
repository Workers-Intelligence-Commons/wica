// Carries notifications to the person, through the channels the composition root chose, as the
// person's settings route them (ADR 0077). Each one waits a moment before it goes, so that what the
// person sees or answers meanwhile, on any device, notifies nothing. Once sent, Wica keeps it for as
// long as it waits for them, to take it back from the devices that allow it.

import { fail, ok, type Result } from '../result.ts'
import type { Notice } from './notices.ts'
import type {
  AgentStore,
  ChannelFailure,
  ChannelTarget,
  NamedNotification,
  Notification,
  NotificationChannel,
  PushTarget,
  StorageUnavailable,
  TestedTarget,
} from './port.ts'
import { usable } from './port.ts'
import { route } from './routing.ts'

/** How long a notification waits for the person to see what it is about where they are. */
export const GRACE_MS = 5000
/** How long Wica keeps a notification it sent, which a device may still show. */
const KEPT_MS = 7 * 24 * 60 * 60_000
/**
 * How many times a day Wica takes notifications back from one device. A browser counts the
 * messages that show nothing: past its own limit it shows a notification of its own in their
 * place, or ends the subscription.
 */
const TAKEN_BACK_A_DAY = 4
const DAY_MS = 24 * 60 * 60_000

/** What becomes of a notification: it goes to `places` in a moment, or waits for quiet hours to end. */
export type Delivery =
  | { readonly kind: 'sent'; readonly places: number }
  | { readonly kind: 'held'; readonly until: Date }

/** Runs `work` once `ms` passed, and keeps the platform awake until then. */
export type Later = (ms: number, work: () => Promise<unknown>) => void

export type Notifier = {
  notify(notice: Notice): Promise<Result<Delivery, StorageUnavailable>>
  /** Sends what is due, unless the person saw it meanwhile, and answers how many went. */
  sendDue(): Promise<Result<number, StorageUnavailable>>
  /** When the next one goes; `null` when none waits. */
  nextAt(): Promise<Result<Date | null, StorageUnavailable>>
  /** The identifiers of those sent to the person that still wait for them. */
  waiting(personId: string): Promise<Result<readonly string[], StorageUnavailable>>
  /** Has what the person saw or answered leave their devices, in a moment. */
  settle(personId: string): void
  /** Sends the person a notification everywhere they receive them, whatever the hour. */
  test(personId: string): Promise<Result<readonly TestedTarget[], StorageUnavailable>>
}

/** An identifier short enough to send a hundred of them, the same for the same key. */
async function idOf(personId: string, key: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${personId}\n${key}`)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash.slice(0, 10), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function createNotifier(deps: {
  readonly store: AgentStore
  readonly channels: readonly NotificationChannel[]
  /** Whether a notification still waits for the person. */
  readonly waits: (notification: Notification) => Promise<boolean>
  readonly now: () => Date
  readonly newId: () => string
  readonly later: Later
  /** Called once a notification waits, for a platform that sets an alarm for its moment. */
  readonly scheduled?: () => void
  readonly graceMs?: number
}): Notifier {
  const { store, now } = deps
  const graceMs = deps.graceMs ?? GRACE_MS
  /** The people whose devices are about to be settled. */
  const settling = new Set<string>()
  const channelOf = <T extends ChannelTarget>(target: T) =>
    deps.channels.find((c) => c.channel === target.channel) as NotificationChannel<T> | undefined

  /**
   * Each message names what still waits, and a device drops the rest: one that left with less must
   * not arrive after one that knew more, so they leave one after the other.
   */
  let last: Promise<unknown> = Promise.resolve()
  function inTurn<A>(work: () => Promise<A>): Promise<A> {
    const turn = last.then(work, work)
    last = turn
    return turn
  }

  /** Changes one browser of the person, or removes it with `null`; one gone meanwhile stays gone. */
  async function changeDevice(
    personId: string,
    endpoint: string,
    change: ((target: PushTarget) => PushTarget) | null,
  ) {
    const settings = await store.notificationSettings(personId)
    if (!settings.ok) return
    const targets = settings.value.targets.flatMap((target) =>
      target.channel !== 'web-push' || target.endpoint !== endpoint
        ? [target]
        : change === null
          ? []
          : [change(target)],
    )
    await store.setNotificationSettings(personId, { ...settings.value, targets })
  }

  /** A browser whose subscription ended receives nothing any more: it leaves the list. */
  async function settled<A>(
    personId: string,
    target: ChannelTarget,
    result: Result<A, ChannelFailure>,
  ): Promise<A | null> {
    if (result.ok) return result.value
    if (result.failure._tag === 'TargetGone' && target.channel === 'web-push')
      await changeDevice(personId, target.endpoint, null)
    return null
  }

  async function send(
    targets: readonly ChannelTarget[],
    notification: NamedNotification,
    waiting: readonly string[],
  ): Promise<readonly TestedTarget[]> {
    const tested: TestedTarget[] = []
    for (const target of targets) {
      // An address not yet proved to be the person's receives nothing but its confirmation.
      if (!usable(target)) continue
      const result = await channelOf(target)?.send(target, notification, waiting)
      const taken = result?.ok === true
      if (result !== undefined) await settled(notification.personId, target, result)
      tested.push({ target, taken })
    }
    return tested
  }

  /** Those sent to the person, those that wait for them apart from those that do not. */
  async function sentTo(personId: string) {
    const sent = await store.sentNotifications(personId)
    if (!sent.ok) return sent
    const old = now().getTime() - KEPT_MS
    const waiting: string[] = []
    const over: string[] = []
    for (const kept of sent.value) {
      const waits = (kept.sentAt?.getTime() ?? 0) > old && (await deps.waits(kept))
      ;(waits ? waiting : over).push(kept.id)
    }
    return ok({ waiting, over })
  }

  /** Takes back what the person saw or answered from every device that allows it. */
  async function takeBack(personId: string) {
    settling.delete(personId)
    const sent = await sentTo(personId)
    if (!sent.ok || sent.value.over.length === 0) return
    let released = 0
    for (const id of sent.value.over) {
      const gone = await store.releaseNotification(id)
      if (gone.ok && gone.value) released++
    }
    // Another process does it.
    if (released === 0) return
    const settings = await store.notificationSettings(personId)
    if (!settings.ok) return
    const at = now()
    for (const target of settings.value.targets) {
      if (target.channel !== 'web-push' || !usable(target)) continue
      const before = target.takenBack
      const today = before !== undefined && at.getTime() - Date.parse(before.since) < DAY_MS
      const times = today ? before.times : 0
      if (times >= TAKEN_BACK_A_DAY) continue
      const result = await channelOf(target)?.takeBack?.(target, sent.value.waiting)
      if (result === undefined || !(await settled(personId, target, result))) continue
      const takenBack = { since: today ? before.since : at.toISOString(), times: times + 1 }
      await changeDevice(personId, target.endpoint, (it) => ({ ...it, takenBack }))
    }
  }

  async function sendAll(): ReturnType<Notifier['sendDue']> {
    const at = now()
    const due = await store.dueNotifications(at)
    if (!due.ok) return due
    let went = 0
    for (const { until: _until, sentAt: _sentAt, ...notification } of due.value) {
      const { id, personId } = notification
      if (!(await deps.waits(notification))) {
        const dropped = await store.releaseNotification(id)
        if (!dropped.ok) return fail(dropped.failure)
        continue
      }
      const settings = await store.notificationSettings(personId)
      if (!settings.ok) return settings
      const decided = route(settings.value, notification.urgency, at)
      // Quiet hours that began meanwhile, or that the person moved, hold it.
      if (decided.kind === 'hold') {
        const moved = await store.postponeNotification(id, decided.until)
        if (!moved.ok) return moved
        continue
      }
      const taken = await store.takeNotification(id, at)
      if (!taken.ok) return taken
      if (!taken.value) continue
      const sent = await sentTo(personId)
      await send(decided.targets, notification, sent.ok ? sent.value.waiting : [id])
      went++
    }
    return ok(went)
  }
  const sendDue: Notifier['sendDue'] = () => inTurn(sendAll)

  return {
    async notify({ key, ...notification }) {
      const settings = await store.notificationSettings(notification.personId)
      if (!settings.ok) return settings
      const at = now()
      const decided = route(settings.value, notification.urgency, at)
      const places = decided.kind === 'send' ? decided.targets.filter(usable).length : 0
      if (decided.kind === 'send' && places === 0) return ok({ kind: 'sent', places })
      const until = decided.kind === 'hold' ? decided.until : new Date(at.getTime() + graceMs)
      const id = await idOf(notification.personId, key)
      const held = await store.holdNotification({ ...notification, id, until, sentAt: null })
      if (!held.ok) return held
      deps.scheduled?.()
      // The end of quiet hours is further than a process can be counted on: the next tick sends then.
      if (decided.kind === 'send') deps.later(graceMs, sendDue)
      return ok(decided.kind === 'hold' ? { kind: 'held', until } : { kind: 'sent', places })
    },
    sendDue,
    nextAt: () => store.nextNotificationAt(),
    async waiting(personId) {
      const sent = await sentTo(personId)
      return sent.ok ? ok(sent.value.waiting) : sent
    },
    settle(personId) {
      if (settling.has(personId)) return
      settling.add(personId)
      deps.later(0, async () => {
        const sent = await store.sentNotifications(personId)
        // Several stories read one after the other leave the devices together.
        if (sent.ok && sent.value.length > 0)
          deps.later(graceMs, () => inTurn(() => takeBack(personId)))
        else settling.delete(personId)
      })
    },
    test: (personId) =>
      inTurn(async () => {
        const settings = await store.notificationSettings(personId)
        if (!settings.ok) return settings
        const sent = await sentTo(personId)
        return ok(
          await send(
            settings.value.targets,
            {
              id: deps.newId(),
              personId,
              agentId: '',
              title: 'Notifications work here',
              text: 'You asked Wica for this test.',
              urgency: 'high',
              about: { kind: 'test' },
              who: { id: 'wica', name: 'Wica' },
              path: '/settings/notifications',
            },
            sent.ok ? sent.value.waiting : [],
          ),
        )
      }),
  }
}
