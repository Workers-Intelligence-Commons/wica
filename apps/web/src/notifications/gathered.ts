// What the browser shows of the notifications Wica sends (ADR 0077): one for each Wicamarade, which
// gathers everything it has for the person, and nothing of what they saw or answered since. Pure,
// shared by the service worker and the page.

/** One thing a Wicamarade has for the person, as Wica's server words it. */
export type Sent = {
  readonly id: string
  readonly from: { readonly id: string; readonly name: string }
  readonly kind: 'news' | 'stopped' | 'question' | 'permission' | 'check' | 'held' | 'test'
  readonly title: string
  readonly text: string
  /** Where it is read, without the interface's base path. */
  readonly path: string
}

/** A message of Wica's server: something new, or only what still waits. */
export type Message = {
  readonly notification?: Sent
  /** The identifiers of everything that still waits for the person. */
  readonly waiting: readonly string[]
  /** The only ones `waiting` speaks of, when it was asked for before the others came. */
  readonly of?: readonly string[]
}

/** What one Wicamarade's notification holds, the oldest first. */
export type Gathered = { readonly from: string; readonly items: readonly Sent[] }

export type Change =
  | { readonly show: Gathered; readonly loud: boolean }
  /** Nothing of this Wicamarade waits any more. */
  | { readonly close: string }

/** What changes on the screen, which shows `showing`, once `message` came. */
export function changesFor(showing: readonly Gathered[], message: Message): readonly Change[] {
  const waiting = new Set(message.waiting)
  const waits = (id: string) => waiting.has(id) || message.of?.includes(id) === false
  const { notification } = message
  const changes: Change[] = []
  const came = notification?.from.id
  for (const { from, items } of showing) {
    if (from === came) continue
    const left = items.filter(({ id }) => waits(id))
    if (left.length === 0) changes.push({ close: from })
    else if (left.length < items.length) changes.push({ show: { from, items: left }, loud: false })
  }
  if (notification !== undefined) {
    const before = showing.find(({ from }) => from === came)?.items ?? []
    const items = [...before.filter(({ id }) => waits(id) && id !== notification.id), notification]
    changes.push({ show: { from: notification.from.id, items }, loud: true })
  }
  return changes
}

/** The words of a Wicamarade's notification: those of the one thing it has, or how many there are. */
export function wordsOf({ items }: Gathered): { readonly title: string; readonly body: string } {
  const last = items.at(-1)!
  return items.length === 1
    ? { title: last.title, body: last.text }
    : {
        title: `${last.from.name} has ${items.length} things for you`,
        body: 'Press to open the newest.',
      }
}

/** What a page and the service worker say to each other. */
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
