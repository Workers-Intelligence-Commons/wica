// The channels that carry notifications to people, the same on every platform.

import { platformFetch } from './fetch.ts'
import { emailChannel } from '../agents/adapters/email/channel.ts'
import { ntfyChannel } from '../agents/adapters/ntfy/channel.ts'
import { webPushChannel } from '../agents/adapters/web-push/channel.ts'
import { webPushKeys } from '../agents/adapters/web-push/keys.ts'
import type { NotificationChannel } from '../agents/port.ts'
import type { EmailSender } from '../email/port.ts'
import type { Secrets } from '../secrets/port.ts'

export { emailChannel } from '../agents/adapters/email/channel.ts'

/** Whom the push services may contact about a Wica that has no public address of its own. */
const PROJECT = 'https://wica.app'

/**
 * The channels of a Wica: ntfy, which needs nothing of it, email once it has a sender (ADR 0021),
 * and its people's browsers once it keeps secrets, with a key it makes by itself (ADR 0077). ntfy
 * and the browsers' push services are at addresses people give, so they are reached through
 * `outward`, which a platform on a private network limits to public addresses.
 */
export function notificationChannels(options: {
  readonly now: () => Date
  readonly email?: EmailSender | null
  readonly secrets?: Secrets | null
  /** Wica's public address, when it has one. */
  readonly address?: string | undefined
  readonly outward?: typeof fetch
}): NotificationChannel[] {
  const { now, email, secrets, address, outward = platformFetch } = options
  return [
    ntfyChannel({ fetch: outward }),
    ...(email ? [emailChannel({ sender: email })] : []),
    ...(secrets
      ? [
          webPushChannel({
            keys: webPushKeys(secrets),
            subject: address?.startsWith('https://') ? address : PROJECT,
            now,
            fetch: outward,
          }),
        ]
      : []),
  ]
}
