// The notifications of Wica in a real browser (ADR 0077): the person turns them on with one press,
// a message encrypted by Wica reaches the browser's service worker, what it shows gathers by
// Wicamarade, a press opens the room in the tab that is open, and what was seen on another device
// leaves this one.
//
// The push service of the browser's maker is the one part played here, since it is outside this
// computer: the page is given a subscription to a server of this file, which reads each message
// with the browser's keys and hands it to the service worker through the browser's own debugging
// protocol. What stays unchecked: a subscription the browser itself makes, and the press on the
// notification of the system, which this file sends to the worker as the browser would.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { decrypted, subscription } from '../../../../packages/core/test/agents/keys.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press } from './ready.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(90_000)

let browser: Browser
let home = ''
/** Where the pictures of the pages go, for whoever wants to look at them. */
const shots = process.env.WICA_SHOTS

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-notifications-browser-'))
  if (shots) await mkdir(shots, { recursive: true })
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: home,
      XDG_CACHE_HOME: home,
      // Chrome shows notifications through the session bus: without one, none reaches the desktop
      // of whoever runs this, and the browser still keeps them.
      DBUS_SESSION_BUS_ADDRESS: 'disabled:',
    },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

/** In place of the push service: keeps what each browser is sent, as the browser reads it. */
async function pushService() {
  const keys = await subscription()
  const messages: string[] = []
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      messages.push(await decrypted(new Uint8Array(await request.arrayBuffer()), keys))
      return new Response(null, { status: 201 })
    },
  })
  return {
    endpoint: `http://127.0.0.1:${server.port}/device`,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
    messages,
    stop: () => server.stop(true),
  }
}

/** A network that reaches this computer alone. */
const hereOnly = (async (input: string, init?: RequestInit) =>
  new URL(input).hostname === '127.0.0.1'
    ? fetch(input, init)
    : new Response(null, { status: 503 })) as unknown as typeof fetch

/** Gives the page a subscription to the stand-in, and counts what it asks of the browser. */
function installPush(given: { endpoint: string; keys: { p256dh: string; auth: string } }) {
  const at = window as unknown as { asked: number; away: boolean }
  at.asked = 0
  at.away = false
  const ask = Notification.requestPermission.bind(Notification)
  Notification.requestPermission = () => {
    at.asked++
    return ask()
  }
  Object.defineProperty(document, 'hidden', { get: () => at.away })
  const KEPT = 'test:subscribed'
  const made = (key: string) => ({
    endpoint: given.endpoint,
    options: { applicationServerKey: Uint8Array.from(atob(key), (c) => c.charCodeAt(0)).buffer },
    toJSON: () => given,
    unsubscribe: async () => {
      localStorage.removeItem(KEPT)
      return true
    },
  })
  Object.assign(PushManager.prototype, {
    subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
      const key = btoa(String.fromCharCode(...applicationServerKey))
      localStorage.setItem(KEPT, key)
      return made(key)
    },
    getSubscription: async () => {
      const key = localStorage.getItem(KEPT)
      return key === null ? null : made(key)
    },
  })
}

type Shown = { readonly title: string; readonly body: string; readonly tag: string }

async function withWica(
  width: number,
  body: (it: {
    readonly page: Page
    readonly context: BrowserContext
    readonly url: string
    /** Hands the browser what the push service was sent since, once `count` messages came. */
    readonly deliver: (count: number) => Promise<string>
    readonly shown: () => Promise<readonly Shown[]>
    /** Presses the notification of `tag`, as the browser tells the worker of it. */
    readonly pressOn: (tag: string) => Promise<void>
    readonly api: (path: string, body: object) => Promise<Record<string, string>>
  }) => Promise<void>,
) {
  const push = await pushService()
  const wica = await startDemoWica('single-person', 0, { delayMs: 1, push: hereOnly })
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  try {
    context.setDefaultTimeout(15_000)
    await context.grantPermissions(['notifications'], { origin: wica.url })
    await context.addInitScript(installPush, { endpoint: push.endpoint, keys: push.keys })
    await context.addInitScript(installRules)
    await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
    const page = await context.newPage()
    await page.goto(wica.launch)
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
    // With a Wicamarade already, Wica opens on its pages rather than on setup.
    await page.evaluate(() =>
      fetch('/api/agents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'First' }),
      }),
    )
    const cdp = await context.newCDPSession(page)
    let registrationId = ''
    cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
      registrationId = registrations.find((it) => !it.isDeleted)?.registrationId ?? registrationId
    })
    await cdp.send('ServiceWorker.enable')
    const worker = async () =>
      context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
    let delivered = 0
    await body({
      page,
      context,
      url: wica.url,
      async deliver(count) {
        const end = Date.now() + 20_000
        while (push.messages.length < delivered + count) {
          if (Date.now() > end)
            throw new Error(`${push.messages.length - delivered} of ${count} messages came`)
          await Bun.sleep(50)
        }
        const news = push.messages.slice(delivered)
        delivered = push.messages.length
        for (const data of news) {
          await cdp.send('ServiceWorker.deliverPushMessage', {
            origin: wica.url,
            registrationId,
            data,
          })
        }
        // The browser says when it handed the messages over, not when the worker is done with them.
        await Bun.sleep(1000)
        return news.join('\n')
      },
      shown: async () =>
        (await worker()).evaluate(async () => {
          const { registration } = globalThis as unknown as {
            registration: ServiceWorkerRegistration
          }
          const all = await registration.getNotifications()
          return all.map(({ title, body: text, tag }) => ({ title, body: text, tag }))
        }),
      pressOn: async (tag) =>
        (await worker()).evaluate(async (pressed) => {
          const scope = globalThis as unknown as {
            registration: ServiceWorkerRegistration
            NotificationEvent: new (kind: string, init: object) => Event
          }
          const [notification] = await scope.registration.getNotifications({ tag: pressed })
          dispatchEvent(new scope.NotificationEvent('notificationclick', { notification }))
        }, tag),
      api: (path, sent) =>
        page.evaluate(
          async ([to, what]) => {
            const answer = await fetch(`/api/${to}`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: what as string,
            })
            const text = await answer.text()
            if (!answer.ok) throw new Error(text)
            return text === '' ? {} : (JSON.parse(text) as Record<string, string>)
          },
          [path, JSON.stringify(sent)],
        ),
    })
  } finally {
    await context.close()
    await wica.stop()
    await push.stop()
  }
}

const away = (page: Page, gone: boolean) =>
  page.evaluate((it) => Object.assign(window, { away: it }), gone)
const measured = (page: Page) =>
  page.evaluate(() => [
    ...globalThis.wicMeasures.sideways(),
    ...globalThis.wicMeasures.targets(),
    ...globalThis.wicMeasures.contrast(),
  ])
const until = async <A>(read: () => Promise<A>, good: (value: A) => boolean): Promise<A> => {
  const end = Date.now() + 15_000
  for (;;) {
    const value = await read()
    if (good(value)) return value
    if (Date.now() > end) throw new Error(`it stayed ${JSON.stringify(value)}`)
    await Bun.sleep(100)
  }
}
/** Waits until the browser shows exactly the notifications of `titles`. */
const titled = (shown: () => Promise<readonly Shown[]>, titles: readonly string[]) =>
  until(
    async () => (await shown()).map(({ title }) => title).toSorted(),
    (all) => JSON.stringify(all) === JSON.stringify(titles),
  )

/** Everything the storages of the page hold, and what its notifications say, as one text. */
async function everythingKept(): Promise<string> {
  const all: string[] = []
  for (const storage of [localStorage, sessionStorage])
    for (const [key, value] of Object.entries(storage)) all.push(`${key}=${value}`)
  for (const { name, version } of await indexedDB.databases()) {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name!, version)
      request.addEventListener('success', () => resolve(request.result))
      request.addEventListener('error', () => reject(request.error))
    })
    for (const store of db.objectStoreNames) {
      const read = <A>(ask: (from: IDBObjectStore) => IDBRequest<A>) =>
        new Promise<A>((resolve, reject) => {
          const request = ask(db.transaction(store).objectStore(store))
          request.addEventListener('success', () => resolve(request.result))
          request.addEventListener('error', () => reject(request.error))
        })
      const keys = await read((from) => from.getAllKeys())
      const values = await read((from) => from.getAll())
      keys.forEach((key, i) => all.push(`${JSON.stringify(key)}=${JSON.stringify(values[i])}`))
    }
    db.close()
  }
  // The files of the interface stay on the device, which are the same for everyone (ADR 0105).
  for (const name of await caches.keys()) {
    const kept = await (await caches.open(name)).keys()
    if (!name.startsWith('wica-interface:') || kept.some(({ url }) => url.includes('/api/')))
      all.push(`cache ${name}`)
  }
  for (const registration of await navigator.serviceWorker.getRegistrations())
    for (const { title } of await registration.getNotifications()) all.push(`shown ${title}`)
  return all.join('\n')
}

/** Whether this browser would receive a notification. */
const subscribed = (page: Page) =>
  page.evaluate(async () => {
    const all = await navigator.serviceWorker.getRegistrations()
    const each = await Promise.all(all.map((one) => one.pushManager.getSubscription()))
    return each.some((one) => one !== null)
  })

describe('notifications', () => {
  for (const width of [360, 1440] as const)
    test(`are turned on with a press, gather, open the room and leave once seen, at ${width} pixels`, async () =>
      withWica(width, async ({ page, context, url, deliver, shown, pressOn, api }) => {
        const shoot = (name: string) =>
          shots ? page.screenshot({ path: join(shots, `${name}-${width}.png`) }) : undefined
        await page.goto(`${url}/settings/notifications`)
        const start = page.getByRole('button', { name: 'Notify me here' })
        await start.waitFor()
        // Arriving asks the browser nothing and gives it nothing to receive. The worker is there for
        // the interface without a network (ADR 0105).
        expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(0)
        expect(await subscribed(page)).toBe(false)
        expect(await measured(page)).toEqual([])
        await shoot('off')
        await press(start)
        const device = page.getByRole('switch', { name: /Chrome on|Edge on|browser/u })
        await device.waitFor()
        expect(await start.count()).toBe(0)
        expect(await measured(page)).toEqual([])
        await shoot('on')

        await away(page, true)
        const make = async (name: string) => (await api('agents', { name })).id!
        const [garden, taxes] = [await make('Garden'), await make('Taxes')]
        const hook = await api(`agents/${garden}/webhook`, {})
        for (const [n, words] of ['the frost', 'the gas'].entries()) {
          await fetch(new URL(hook.url!, url), {
            method: 'POST',
            headers: { 'content-type': 'text/plain', 'idempotency-key': `k${n}` },
            body: words,
          })
        }
        // Both at once, as a phone that comes back online receives them.
        await deliver(2)
        await api(`conversations/${taxes}/messages`, { parts: [{ type: 'text', text: 'ask me' }] })
        const asked = await deliver(1)
        // The person's screen shows who needs them, never what was said.
        expect(asked).toContain('Taxes asks you something')
        expect(asked).not.toContain('ask me')
        await titled(shown, ['Garden has 2 things for you', 'Taxes asks you something'])

        // A press opens the room at the question, in the tab that is open.
        await pressOn(taxes)
        await page.waitForURL((at) => at.pathname.endsWith(taxes))
        await away(page, false)
        expect(context.pages()).toHaveLength(1)
        expect(new URL(page.url()).search).toBe('')
        const question = page
          .locator('[data-entry]')
          .filter({ has: page.getByRole('button') })
          .last()
        await question.waitFor()
        await titled(shown, ['Garden has 2 things for you'])
        await shoot('room')

        // Another device of the account sees what the garden said.
        await away(page, true)
        await api('seen', { marks: [{ journal: garden, upTo: 99, alone: [] }] })
        await titled(shown, [])
      }))

  test('show nothing while the person is in front of Wica, and leave through a message alone', async () =>
    withWica(1440, async ({ page, url, deliver, shown, api }) => {
      await page.goto(`${url}/settings/notifications`)
      await press(page.getByRole('button', { name: 'Notify me here' }))
      await page.getByRole('switch', { name: /Chrome on|Edge on|browser/u }).waitFor()
      const ask = async (name: string) => {
        const { id } = await api('agents', { name })
        await api(`conversations/${id}/messages`, { parts: [{ type: 'text', text: 'ask me' }] })
        return id!
      }
      await page.mouse.move(200, 200)
      await ask('Near')
      await deliver(1)
      expect(await shown()).toEqual([])

      await away(page, true)
      const far = await ask('Far')
      await deliver(1)
      await titled(shown, ['Far asks you something'])
      // No page of Wica is open here any more: only the message of the push service tells it.
      await page.evaluate(
        (journal) =>
          fetch('/api/seen', {
            method: 'POST',
            keepalive: true,
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ marks: [{ journal, upTo: 99, alone: [] }] }),
          }),
        far,
      )
      await page.goto('about:blank')
      expect(await deliver(1)).not.toContain('notification')
      await titled(shown, [])
    }))

  test('are tried with one press, and turned off with one, then removed', async () =>
    withWica(360, async ({ page, url, deliver, shown }) => {
      await page.goto(`${url}/settings/notifications`)
      await press(page.getByRole('button', { name: 'Notify me here' }))
      const device = page.getByRole('switch', { name: /Chrome on|Edge on|browser/u })
      await device.waitFor()
      await press(page.getByRole('button', { name: 'Send me a test' }))
      await page.getByText('Sent to:').waitFor()
      await deliver(1)
      // A test shows even in front of the person, who asked for it.
      await titled(shown, ['Notifications work here'])
      // It stays once Wica has cleared what the person saw, two seconds after the page opened.
      await Bun.sleep(2500)
      await titled(shown, ['Notifications work here'])
      if (shots) await page.screenshot({ path: join(shots, 'tried-360.png') })
      await press(device)
      const remove = page.getByRole('button', { name: /^Remove/u })
      await remove.waitFor()
      expect(await page.getByRole('button', { name: 'Send me a test' }).count()).toBe(0)
      expect(await measured(page)).toEqual([])
      if (shots) await page.screenshot({ path: join(shots, 'turned-off-360.png') })
      await press(remove)
      await page.getByRole('button', { name: 'Notify me here' }).waitFor()
    }))

  test('leave nothing of the person in the browser once the account is deleted', async () =>
    withWica(1440, async ({ page, context, url, deliver, shown, api }) => {
      await page.goto(`${url}/settings/notifications`)
      await press(page.getByRole('button', { name: 'Notify me here' }))
      await page.getByRole('switch', { name: /Chrome on|Edge on|browser/u }).waitFor()
      const { id } = await api('agents', { name: 'Zinnia' })

      // Another tab of the same browser, with a message begun.
      const other = await context.newPage()
      await other.goto(`${url}/agent/${id}`)
      const field = other.getByRole('textbox').last()
      await field.fill('my zinnia draft')

      await page.bringToFront()
      await away(page, true)
      await away(other, true)
      await api(`conversations/${id}/messages`, { parts: [{ type: 'text', text: 'ask me' }] })
      await deliver(1)
      await titled(shown, ['Zinnia asks you something'])
      await away(page, false)
      const kept = () => page.evaluate(everythingKept)
      const full = await until(kept, (all) => all.includes('my zinnia draft'))
      expect(full).toContain('ask me')

      await page.goto(`${url}/settings/data`)
      await press(page.getByRole('button', { name: 'Delete my account' }))
      const dialog = page.getByRole('dialog')
      await press(dialog.getByRole('button', { name: 'Delete my account' }))
      await page.waitForURL((at) => at.pathname.endsWith('/sign-in'))
      // What a tab still open would write again has the time to be.
      await page.waitForTimeout(2000)
      const left = await kept()
      expect(left).toBe('')
      expect(await context.cookies()).toEqual([])
      expect(await subscribed(page)).toBe(false)
      // The other tab shows nothing of the account either.
      await other.waitForURL((at) => at.pathname.endsWith('/sign-in'))
    }))

  test('say what to do where the browser blocks them', async () =>
    withWica(360, async ({ page, context, url }) => {
      await context.addInitScript(() =>
        Object.defineProperty(Notification, 'permission', { get: () => 'denied' }),
      )
      await page.goto(`${url}/settings/notifications`)
      await page.getByText('This browser blocks the notifications of Wica.').waitFor()
      expect(await page.getByRole('button', { name: 'Notify me here' }).count()).toBe(0)
      expect(await measured(page)).toEqual([])
      if (shots) await page.screenshot({ path: join(shots, 'refused-360.png') })
    }))
})
