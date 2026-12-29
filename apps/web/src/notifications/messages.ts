// What a page and the service worker of the notifications say to each other.

import type { Gathered } from '@workers-intelligence-commons/wica-client/notifications'

export type ToPage =
  /** Whether the person is in front of this page; answered with a boolean. */
  | { readonly wica: 'here' }
  /** Opens what the notification is about; answered with `true`. */
  | { readonly wica: 'open'; readonly path: string }
export type ToWorker = {
  readonly wica: 'waiting'
  readonly waiting: readonly string[]
  readonly of: readonly string[]
}

/** What the notification `it` holds, when Wica's worker showed it. */
export const heldBy = ({ data }: { readonly data: unknown }): Gathered | undefined =>
  (data as { gathered?: Gathered } | null)?.gathered
