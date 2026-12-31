// The service worker of Wica, built apart from the page (scripts/worker.ts). It shows the
// notifications (ADR 0077), and keeps the interface itself for a page opened without a network (ADR
// 0105), which `offline.ts` does.

import {
  type Change,
  changesFor,
  type Message,
  wordsOf,
} from '@workers-intelligence-commons/wica-client/notifications'
import { heldBy, type ToPage, type ToWorker } from './messages.ts'
import { answerTo, keepInterface, leaveEarlier } from './offline.ts'

// The page's own types hold no service worker, so what this file uses of one is named here.
type Waits = { waitUntil(work: Promise<unknown>): void }
type Client = {
  readonly url: string
  readonly visibilityState: DocumentVisibilityState
  readonly focused: boolean
  focus(): Promise<unknown>
  postMessage(message: ToPage, transfer: readonly Transferable[]): void
}
type Worker = {
  readonly registration: ServiceWorkerRegistration
  readonly clients: {
    matchAll(options: { type: 'window'; includeUncontrolled: true }): Promise<readonly Client[]>
    openWindow(url: string): Promise<unknown>
  }
  skipWaiting(): Promise<void>
  addEventListener(kind: 'install' | 'activate', listener: (event: Waits) => void): void
  addEventListener(
    kind: 'fetch',
    listener: (
      event: Waits & {
        readonly request: Request
        respondWith(answer: Promise<Response>): void
      },
    ) => void,
  ): void
  addEventListener(
    kind: 'push',
    listener: (event: Waits & { readonly data: { json(): unknown } | null }) => void,
  ): void
  addEventListener(
    kind: 'notificationclick',
    listener: (event: Waits & { readonly notification: Notification }) => void,
  ): void
  addEventListener(
    kind: 'message',
    listener: (event: Waits & { readonly data: ToWorker | null }) => void,
  ): void
}
const worker = globalThis as unknown as Worker
const { registration, clients } = worker

/** How long a page has to answer: one the browser put to sleep never does. */
const ANSWER_MS = 700

/** The address of `path`, under the path this Wica's interface is served at. */
const addressOf = (path: string) => `${registration.scope.replace(/\/$/u, '')}${path}`

/** The open pages of this Wica, the one in front first. */
async function pages(): Promise<readonly Client[]> {
  const root = addressOf('')
  const all = await clients.matchAll({ type: 'window', includeUncontrolled: true })
  const rank = (page: Client) => (page.focused ? 0 : page.visibilityState === 'visible' ? 1 : 2)
  return all
    .filter(
      ({ url }) => url === root || (/^[/?#]/u.test(url.slice(root.length)) && url.startsWith(root)),
    )
    .toSorted((a, b) => rank(a) - rank(b))
}

/** Asks a page, and answers `false` when it does not answer in time. */
const ask = (page: Client, message: ToPage): Promise<boolean> =>
  new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.addEventListener('message', ({ data }) => resolve(data === true))
    port1.start()
    setTimeout(() => resolve(false), ANSWER_MS)
    page.postMessage(message, [port2])
  })

/** Whether the person is in front of a page of Wica, which shows them what waits by itself. */
async function inFront(): Promise<boolean> {
  const visible = (await pages()).filter(({ visibilityState }) => visibilityState === 'visible')
  return (await Promise.all(visible.map((page) => ask(page, { wica: 'here' })))).includes(true)
}

/** Safari ends the subscription of a page whose message shows nothing, whoever is in front. */
async function mustShow(): Promise<boolean> {
  const subscription = await registration.pushManager.getSubscription()
  return subscription !== null && new URL(subscription.endpoint).hostname.endsWith('.apple.com')
}

async function apply(changes: readonly Change[], shown: readonly Notification[]) {
  for (const change of changes) {
    if ('close' in change) {
      for (const it of shown) if (it.tag === change.close) it.close()
      continue
    }
    const { show, loud } = change
    const { title, body } = wordsOf(show)
    const options: NotificationOptions & { readonly renotify?: boolean } = {
      body,
      tag: show.from,
      renotify: loud,
      silent: !loud,
      icon: addressOf('/apple-touch-icon.png'),
      data: { gathered: show },
    }
    await registration.showNotification(title, options)
  }
}

async function came(message: Message) {
  const shown = await registration.getNotifications()
  const showing = shown.flatMap((it) => heldBy(it) ?? [])
  const { notification } = message
  const quiet =
    notification !== undefined &&
    notification.kind !== 'test' &&
    !(await mustShow()) &&
    (await inFront())
  await apply(changesFor(showing, quiet ? { waiting: message.waiting } : message), shown)
}

/** The messages are handled one after the other, since each one reads what the last one showed. */
let last: Promise<void> = Promise.resolve()
const inTurn = (message: Message) =>
  (last = last.then(
    () => came(message),
    () => came(message),
  ))

async function opened(path: string) {
  for (const page of await pages())
    // Asked before it is brought to the front, because the browser lets one press do that once.
    if (await ask(page, { wica: 'open', path })) return page.focus()
  return clients.openWindow(addressOf(path))
}

// The notifications work even where the interface could not be kept, which is tried again later.
worker.addEventListener('install', (event) => {
  event.waitUntil(
    keepInterface(registration.scope)
      .catch(() => undefined)
      .then(() => worker.skipWaiting()),
  )
})
worker.addEventListener('activate', (event) => {
  event.waitUntil(leaveEarlier(registration.scope).catch(() => undefined))
})
worker.addEventListener('fetch', (event) => {
  const answer = answerTo(event.request, registration.scope, (work) => event.waitUntil(work))
  if (answer !== null) event.respondWith(answer)
})
worker.addEventListener('push', (event) => {
  const message = event.data?.json() as Message | undefined
  if (message !== undefined) event.waitUntil(inTurn(message))
})
worker.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const newest = heldBy(event.notification)?.items.at(-1)
  event.waitUntil(opened(newest?.path ?? '/'))
})
worker.addEventListener('message', (event) => {
  if (event.data?.wica !== 'waiting') return
  const { waiting, of } = event.data
  event.waitUntil(inTurn({ waiting, of }))
})
