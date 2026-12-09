// Which channels a notification takes, and whether it waits for the end of quiet hours. Pure.

import type { ChannelTarget, NotificationSettings, QuietHours, Urgency } from './port.ts'

const RANK: Record<Urgency, number> = { low: 0, normal: 1, high: 2 }

export const atLeast = (urgency: Urgency, minimum: Urgency): boolean =>
  RANK[urgency] >= RANK[minimum]

/** Minutes after midnight at `now` in `timeZone`. */
function localMinutes(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const value = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return value('hour') * 60 + value('minute')
}

/** When the quiet hours that hold `now` end, or `null` outside them. */
export function quietUntil(quiet: QuietHours, now: Date): Date | null {
  if (quiet.from === quiet.to) return null
  const minutes = localMinutes(now, quiet.timeZone)
  const inside =
    quiet.from < quiet.to
      ? minutes >= quiet.from && minutes < quiet.to
      : minutes >= quiet.from || minutes < quiet.to
  if (!inside) return null
  const left = (quiet.to - minutes + 1440) % 1440
  const start = Math.floor(now.getTime() / 60_000) * 60_000
  return new Date(start + left * 60_000)
}

export type Route =
  | { readonly kind: 'send'; readonly targets: readonly ChannelTarget[] }
  | { readonly kind: 'hold'; readonly until: Date }

/**
 * Where a notification of `urgency` goes at `now`: to every target whose minimum it reaches, or,
 * in quiet hours that it does not pass, held until they end.
 */
export function route(settings: NotificationSettings, urgency: Urgency, now: Date): Route {
  const quiet = settings.quietHours
  if (quiet !== null && (quiet.passes === 'nothing' || !atLeast(urgency, quiet.passes))) {
    const until = quietUntil(quiet, now)
    if (until !== null) return { kind: 'hold', until }
  }
  return { kind: 'send', targets: settings.targets.filter((t) => atLeast(urgency, t.minimum)) }
}
