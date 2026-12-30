// The notifications of this device: a browser (ADR 0077), or a computer whose application shows this
// page (ADR 0094). Whether it can show them, and turning them on, which asks a browser's permission
// and so only ever follows a press of the person.

import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import { heldBy, type ToWorker } from './messages.ts'
import { say } from '../language/i18n.ts'
import { application, computerHere } from '../application.ts'
import { basePath } from '../navigation.ts'

/** What this browser lets Wica do. */
export type Ability =
  /** The page is not served over HTTPS, without which no browser shows notifications. */
  | 'insecure'
  /** Safari on an iPhone or an iPad gives them to a page of the Home Screen alone. */
  | 'apple-phone'
  | 'unsupported'
  /** The person, or whoever manages the browser, refused them. */
  | 'refused'
  /** The application is not connected to this Wica as one of the person's computers. */
  | 'unconnected'
  | 'possible'

/** What this device lets Wica do, in the application as in a browser. */
export const abilityHere = async (): Promise<Ability> =>
  application() === null ? ability() : (await computerHere()) === null ? 'unconnected' : 'possible'

export function ability(): Ability {
  if (typeof window === 'undefined') return 'unsupported'
  if (!window.isSecureContext) return 'insecure'
  const able = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (!able)
    // An iPad says it is a Mac, and is the one Mac with a screen to touch.
    return /iPhone|iPad|iPod/u.test(navigator.userAgent) ||
      (/Macintosh/u.test(navigator.userAgent) && navigator.maxTouchPoints > 1)
      ? 'apple-phone'
      : 'unsupported'
  return Notification.permission === 'denied' ? 'refused' : 'possible'
}

/** The browsers by their name, each with its sign, the first that matches being the one. */
const BROWSERS: Readonly<Record<string, RegExp>> = {
  Edge: /Edg/u,
  Opera: /OPR\//u,
  'Samsung Internet': /SamsungBrowser/u,
  Firefox: /Firefox|FxiOS/u,
  Chrome: /Chrome|CriOS/u,
  Safari: /Safari/u,
}
const SYSTEMS: Readonly<Record<string, RegExp>> = {
  iPhone: /iPhone/u,
  iPad: /iPad/u,
  Android: /Android/u,
  Windows: /Windows/u,
  Mac: /Macintosh/u,
  ChromeOS: /CrOS/u,
  Linux: /Linux/u,
}
const signed = (names: Readonly<Record<string, RegExp>>, agent: string) =>
  Object.entries(names).find(([, sign]) => sign.test(agent))?.[0]

/** What the person recognizes a browser by, from what it says of itself. */
export function browserName(agent: string): string {
  const browser = signed(BROWSERS, agent) ?? say('notifications:aBrowser')
  const system = signed(SYSTEMS, agent)
  return system === undefined ? browser : say('notifications:browserOn', { browser, system })
}

/** What this browser keeps: whose notifications it receives, and at which address. */
type Kept = { readonly person: string; readonly endpoint: string }
const KEPT = 'wica:notifications'
function kept(): Kept | null {
  try {
    const found = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Kept | null
    return typeof found?.endpoint === 'string' && typeof found.person === 'string' ? found : null
  } catch {
    return null
  }
}
const keep = (it: Kept) => {
  try {
    localStorage.setItem(KEPT, JSON.stringify(it))
  } catch {
    // Without a storage the notifications come all the same; only their address is not followed.
  }
}
const forget = () => {
  try {
    localStorage.removeItem(KEPT)
  } catch {
    // Nothing was kept.
  }
}

const registrationHere = async () =>
  ability() === 'insecure' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)
    ? undefined
    : navigator.serviceWorker.getRegistration(`${basePath()}/`)

const subscriptionHere = async () =>
  (await (await registrationHere())?.pushManager?.getSubscription()) ?? null

/** What names this device among those that receive notifications; `null` when it is none. */
export const endpointHere = async (): Promise<string | null> =>
  application() !== null
    ? computerHere()
    : ((await subscriptionHere().catch(() => null))?.endpoint ?? null)

const register = () =>
  navigator.serviceWorker.register(`${basePath()}/notifications.js`, {
    scope: `${basePath()}/`,
    updateViaCache: 'none',
  })

/**
 * Starts the service worker, which also keeps the interface for a page opened without a network
 * (ADR 0105); `null` where none can run, and in the application, which stays open by itself.
 */
export const startWorker = (): Promise<ServiceWorkerRegistration> | null =>
  application() !== null || !window.isSecureContext || !('serviceWorker' in navigator)
    ? null
    : register()

/** The service worker once it runs, which a subscription needs. */
async function working(): Promise<ServiceWorkerRegistration> {
  const registration = await register()
  const coming = registration.installing ?? registration.waiting
  if (registration.active === null && coming !== null)
    await new Promise<void>((resolve, reject) => {
      coming.addEventListener('statechange', () => {
        if (coming.state === 'activated') resolve()
        if (coming.state === 'redundant') reject(new Error('the worker did not start'))
      })
    })
  return registration
}

const bytes = (key: string) =>
  Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
const sameKey = (subscription: PushSubscription, key: string) => {
  const own = subscription.options.applicationServerKey
  const asked = bytes(key)
  return (
    own === null ||
    (own.byteLength === asked.length && new Uint8Array(own).every((b, i) => b === asked[i]))
  )
}

/** Subscribes this browser and tells Wica its address, in place of the one it had. */
async function subscribe(client: WicaClient, person: string): Promise<TurnedOn> {
  const key = await client.notificationKey()
  if (!key.ok) return { state: 'failed', failure: key.failure }
  let subscription: PushSubscription
  try {
    const registration = await working()
    const before = await registration.pushManager.getSubscription()
    // A browser holds one key at a time.
    if (before !== null && !sameKey(before, key.value.key)) await before.unsubscribe()
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytes(key.value.key),
    })
  } catch {
    return { state: 'unreached' }
  }
  const { p256dh, auth } = subscription.toJSON().keys ?? {}
  if (p256dh === undefined || auth === undefined) return { state: 'unreached' }
  const { endpoint } = subscription
  const had = kept()
  const added = await client.addNotificationDevice({
    endpoint,
    keys: { p256dh, auth },
    name: browserName(navigator.userAgent),
    ...(had?.person === person && had.endpoint !== endpoint ? { replaces: had.endpoint } : {}),
  })
  if (!added.ok) return { state: 'failed', failure: added.failure }
  keep({ person, endpoint })
  return { state: 'on' }
}

type Failed = Extract<Awaited<ReturnType<WicaClient['notificationKey']>>, { ok: false }>['failure']
export type TurnedOn =
  | { readonly state: 'on' }
  /** The person closed the browser's question without an answer: they may be asked again. */
  | { readonly state: 'unanswered' }
  | { readonly state: 'refused' }
  /** The browser could not reach the service its maker sends notifications through. */
  | { readonly state: 'unreached' }
  | { readonly state: 'failed'; readonly failure: Failed }

/** Has the application show the notifications on this computer. */
async function addComputer(client: WicaClient, person: string): Promise<TurnedOn> {
  const computer = await computerHere()
  if (computer === null) return { state: 'unreached' }
  const added = await client.addNotificationDevice({
    computer,
    name: say('notifications:wicaOn', {
      system: signed(SYSTEMS, navigator.userAgent) ?? browserName(navigator.userAgent),
    }),
  })
  if (!added.ok) return { state: 'failed', failure: added.failure }
  keep({ person, endpoint: computer })
  return { state: 'on' }
}

/** Turns notifications on here. Call it from the press itself, which the browser asks for. */
export async function turnOn(client: WicaClient, person: string): Promise<TurnedOn> {
  if (application() !== null) return addComputer(client, person)
  const permission = await Notification.requestPermission()
  if (permission === 'denied') return { state: 'refused' }
  if (permission !== 'granted') return { state: 'unanswered' }
  return subscribe(client, person)
}

/** Ends the notifications of this browser, such as when its person signs out. */
export async function endHere(client: WicaClient | null) {
  const endpoint = kept()?.endpoint ?? (await endpointHere())
  forget()
  if (endpoint !== null && client !== null)
    await client.removeNotificationDevice(endpoint).catch(() => undefined)
  await (await subscriptionHere().catch(() => null))?.unsubscribe().catch(() => undefined)
  await closeShown(await registrationHere().catch(() => undefined))
}

async function closeShown(registration: ServiceWorkerRegistration | undefined) {
  const shown = (await registration?.getNotifications().catch(() => [])) ?? []
  for (const notification of shown) notification.close()
}

/**
 * Closes what a last message had the service worker show as the person leaves. The worker stays,
 * since it opens the sign-in page without a network (ADR 0105) and holds nothing of the person; it
 * goes only when it could still receive their notifications.
 */
export async function quietWorker() {
  const registration = await registrationHere()
  await closeShown(registration)
  if ((await registration?.pushManager?.getSubscription()) != null) await registration?.unregister()
}

/**
 * Puts this browser and Wica in agreement as the page opens: the notifications of another account
 * end here, those the person removed or no longer allows end, and an address the browser or Wica's
 * key changed is told to Wica. It asks the person nothing.
 */
export async function agree(client: WicaClient, person: string) {
  const had = kept()
  // The application tells its person from the start, as a program that stays on does; once they
  // removed this computer, only they add it again.
  if (application() !== null) {
    const computer = await computerHere()
    if (computer !== null && (had?.person !== person || had.endpoint !== computer))
      await addComputer(client, person)
    return
  }
  const subscription = await subscriptionHere().catch(() => null)
  if (had === null && subscription === null) return
  if (had?.person !== person) return endHere(null)
  if (Notification.permission !== 'granted') return endHere(client)
  const settings = await client.notificationSettings()
  if (!settings.ok) return
  const known = settings.value.targets.some(
    (it) => it.channel === 'web-push' && it.endpoint === had.endpoint,
  )
  if (!known) return endHere(null)
  const key = await client.notificationKey()
  if (!key.ok) return
  if (subscription?.endpoint !== had.endpoint || !sameKey(subscription, key.value.key))
    await subscribe(client, person)
}

/** Has what the person saw or answered leave this browser's notifications. */
export async function clearSeen(client: WicaClient) {
  const registration = await registrationHere()
  const shown = (await registration?.getNotifications()) ?? []
  if (!registration?.active || shown.length === 0) return
  // A test waits for nothing, so only the person closes it.
  const of = shown.flatMap(
    (it) => heldBy(it)?.items.flatMap(({ id, kind }) => (kind === 'test' ? [] : [id])) ?? [],
  )
  if (of.length === 0) return
  const answered = await client.waitingNotifications()
  if (answered.ok)
    registration.active.postMessage(
      { wica: 'waiting', waiting: answered.value.waiting, of } satisfies ToWorker,
      { transfer: [] },
    )
}
