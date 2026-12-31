// Coming in to Wica in a real browser (ADR 0081): the first person gives the server's code and
// arrives on the settings, a second one comes back by a passkey, a password and a link, an
// administrator lets someone in again, and an SSO sends people back. The passkeys are those of the
// browser's virtual authenticator, the emails and the SSO are on this computer.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { fakeSso, SSO_SETTINGS } from '../../../../packages/core/test/auth/fake-sso.ts'
import { hashToken } from '../../../../packages/core/src/auth/tokens.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press } from './ready.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(60_000)
const STEP_MS = 10_000
/** Where to keep a picture of each step, to look at them; none when absent. */
const pictures = process.env['WICA_PICTURES']
const PASSWORD = 'paper boats on a river'

let browser: Browser
let home = ''
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-sign-in-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, DBUS_SESSION_BUS_ADDRESS: 'disabled:' },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home) await rm(home, { recursive: true, force: true })
})

type Email = { readonly to: string; readonly text: string }

/** A Wica that signs people in, with what its server wrote and the emails it sent. */
async function start(
  options: Omit<NonNullable<Parameters<typeof startDemoWica>[2]>, 'emails'> & {
    readonly emails?: boolean
  } = {},
) {
  const lines: string[] = []
  const emails: Email[] = []
  const { emails: sends = true, ...rest } = options
  const wica = await startDemoWica('accounts', 0, {
    ...rest,
    announce: (line) => lines.push(line),
    ...(sends ? { emails: (email: Email) => emails.push(email) } : {}),
  })
  return {
    wica,
    code: () => /\S{20,}/u.exec(lines.at(-1)!.split('\n').at(-1)!)?.[0] ?? '',
    lines,
    emails,
    /** The link of the last email to `address`, once it came. */
    link: async (address: string, after = 0) => {
      for (let tries = 0; tries < 100; tries++) {
        const last = emails.slice(after).findLast(({ to }) => to === address)
        const link = last && /https?:\/\/\S+\/enter#\S+/u.exec(last.text)?.[0]
        if (link) return link
        await Bun.sleep(50)
      }
      throw new Error(`no email came to ${address}`)
    },
  }
}

/** A device: a browser of its own, with a finger that always agrees when `finger`. */
async function device({ width = 1280, finger = true, theme = 'light' as 'light' | 'dark' } = {}) {
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    colorScheme: theme,
    reducedMotion: 'reduce',
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  // The virtual finger agrees at once to what the browser offers in the field, before anyone chose.
  await context.addInitScript(() => {
    if ('PublicKeyCredential' in window)
      PublicKeyCredential.isConditionalMediationAvailable = async () => false
  })
  const page = await context.newPage()
  if (finger) await giveFinger(context, page)
  return { context, page }
}

async function giveFinger(context: BrowserContext, page: Page) {
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
}

const picture = async (page: Page, name: string) => {
  if (pictures)
    await page.screenshot({ path: join(pictures, `sign-in-${name}.png`), fullPage: true })
}

/** What is wrong with the page as it is drawn, for anyone and for a hand that slips. */
const wrongs = (page: Page) =>
  page.evaluate(() => {
    const wrong: string[] = []
    const over = document.documentElement.scrollWidth - window.innerWidth
    if (over > 0) wrong.push(`scrolls sideways by ${over}px`)
    const red = [...document.querySelectorAll<HTMLElement>('.wic-btn-primary')].filter(
      (it) => it.offsetParent !== null,
    )
    if (red.length > 1) wrong.push(`has ${red.length} red buttons`)
    for (const it of document.querySelectorAll<HTMLElement>('button, a[href], input')) {
      // A press on the words of a switch counts as one on it.
      if (it.matches('[type="checkbox"], [role="switch"]')) continue
      const { width, height } = it.getBoundingClientRect()
      if (width > 0 && (width < 44 || height < 44))
        wrong.push(`${it.innerText || it.getAttribute('aria-label')} is ${width} by ${height}`)
    }
    return [...wrong, ...globalThis.wicaRules.cut(), ...globalThis.wicaRules.reachable()]
  })

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name })
/** Waits until something other than the page itself holds the focus. */
const holdsFocus = (page: Page) =>
  page.waitForFunction(() => document.activeElement !== document.body)

/** Asks for a link from the sign-in page, and opens it. */
async function comeByLink(page: Page, at: Awaited<ReturnType<typeof start>>, address: string) {
  const before = at.emails.length
  await page.goto(`${at.wica.url}/sign-in`)
  await page.getByLabel('Your email address').fill(address)
  await press(button(page, 'Email me a link'))
  await heading(page, 'Look at your emails').waitFor()
  await page.goto(await at.link(address, before))
}

/** The first person, whose code makes them the administrator, past the offer of a passkey. */
async function firstPerson(page: Page, at: Awaited<ReturnType<typeof start>>) {
  await comeByLink(page, at, 'ada@example.org')
  await page.getByLabel('Your name').fill('Ada')
  await press(button(page, 'Create my account'))
  await page.getByLabel('Code from the server').fill(at.code())
  await press(button(page, 'Become the administrator'))
  await press(button(page, 'Not now'))
  await page.waitForURL('**/settings/wica/accounts')
}

/** Ends setup, which stands before the person's other pages. */
const endSetup = (page: Page) =>
  page.evaluate(() =>
    fetch('/api/me/setup', {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json' },
    }).then(({ status }) => status),
  )

const invite = (page: Page, email: string) =>
  page.evaluate(async (address) => {
    const sent = await fetch('/api/admin/sign-up/invitations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: address }),
    })
    return sent.status
  }, email)

test('the first person gives the code and arrives on the settings of the instance', async () => {
  const at = await start()
  const { page, context } = await device()
  try {
    await comeByLink(page, at, 'ada@example.org')
    // The programs that check emails open their links: opening one twice uses nothing up.
    await page.reload()
    await page.getByLabel('Your name').waitFor()
    await picture(page, 'link-new')
    await page.getByLabel('Your name').fill('Ada')
    await page.keyboard.press('Enter')
    await heading(page, 'Welcome, Ada').waitFor()
    await picture(page, 'code')
    // A code that is not the one is said where it is typed.
    await page.getByLabel('Code from the server').fill('not-the-code')
    await page.keyboard.press('Enter')
    await page.getByText('This is not the code').waitFor()
    await page.getByLabel('Code from the server').fill(at.code())
    await page.keyboard.press('Enter')
    await heading(page, 'Come in with one press next time').waitFor()
    await holdsFocus(page)
    await picture(page, 'offer')
    await press(button(page, 'Save a passkey'))
    await page.waitForURL('**/settings/wica/accounts')
    await page.getByLabel('Invite an email address').waitFor()
    await picture(page, 'arrived')
    // Asked once: the next page does not ask again.
    await page.goto(`${at.wica.url}/`)
    await page.waitForLoadState('networkidle')
    expect(await page.getByLabel('Code from the server').count()).toBe(0)
  } finally {
    await context.close()
    await at.wica.stop()
  }
})

test('a second person comes back by passkey in one press, by password and by link', async () => {
  let ahead = 0
  const at = await start({ now: () => new Date(Date.now() + ahead) })
  const ada = await device()
  const bob = await device()
  try {
    await firstPerson(ada.page, at)
    // Whether an address may come in is told to nobody: the page says the same.
    const { page } = bob
    await page.goto(`${at.wica.url}/sign-in`)
    await page.getByLabel('Your email address').fill('stranger@example.org')
    await press(button(page, 'Email me a link'))
    await heading(page, 'Look at your emails').waitFor()
    while (at.emails.length < 2) await Bun.sleep(50)
    expect(at.emails[1]?.text).toContain('invitation')
    expect(at.emails[1]?.text).not.toContain('/enter#')
    expect(await invite(ada.page, 'bob@example.org')).toBeLessThan(300)
    await comeByLink(page, at, 'bob@example.org')
    await page.getByLabel('Your name').fill('Bob')
    await press(button(page, 'Create my account'))
    await press(button(page, 'Save a passkey'))
    await heading(page, 'Come in with one press next time').waitFor({ state: 'detached' })

    expect(await endSetup(page)).toBe(200)
    // A password, chosen in the settings.
    await page.goto(`${at.wica.url}/settings/sign-in`)
    await press(button(page, 'Choose a password'))
    await page.getByLabel('New password').fill('too short')
    await press(button(page, 'Save the password'))
    await page.getByText('Use at least 15 characters').waitFor()
    await page.getByLabel('New password').fill(PASSWORD)
    await press(button(page, 'Save the password'))
    await page.getByText('You type it with bob@example.org').waitFor()
    await picture(page, 'ways')

    const leave = async () => {
      await page.goto(`${at.wica.url}/settings/profile`)
      await press(button(page, 'Sign out'))
      await page.waitForURL('**/sign-in*')
    }
    await leave()
    // This device is known: one press, and the button leads the page.
    await button(page, 'Use your passkey').waitFor()
    await picture(page, 'known')
    await press(button(page, 'Use your passkey'))
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'))
    await leave()
    await press(button(page, 'Use a password'))
    await page.getByLabel('Your email address').fill('bob@example.org')
    await page.getByLabel('Password', { exact: true }).fill('another password of mine')
    await press(button(page, 'Sign in'))
    await page.getByRole('alert').first().waitFor()
    await picture(page, 'password-wrong')
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await press(button(page, 'Sign in'))
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'))
    await leave()
    // An address receives one link a minute.
    ahead = 61_000
    const used = at.emails.length
    await comeByLink(page, at, 'bob@example.org')
    await heading(page, 'Welcome back, Bob').waitFor()
    await picture(page, 'link-back')
    await press(button(page, 'Come in'))
    await page.waitForURL((url) => !url.pathname.startsWith('/enter'))
    // The link served: it says so and leads on.
    await page.goto('about:blank')
    await page.goto(await at.link('bob@example.org', used))
    await heading(page, 'This link no longer works').waitFor()
    await picture(page, 'link-ended')
    await press(page.getByRole('link', { name: 'Go to sign-in' }))
  } finally {
    await ada.context.close()
    await bob.context.close()
    await at.wica.stop()
  }
})

test('a password refused after too many tries leaves the link and the passkey one press away', async () => {
  const at = await start()
  const ada = await device()
  const { page, context } = await device()
  try {
    await firstPerson(ada.page, at)
    const said: string[] = []
    for (const email of ['ada@example.org', 'nobody@example.org']) {
      for (let i = 0; i < 60; i++)
        await fetch(`${at.wica.url}/auth/wica/password/enter`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', origin: at.wica.url },
          body: JSON.stringify({ email, password: `guess ${i}` }),
        })
      await page.goto(`${at.wica.url}/sign-in`)
      await press(button(page, 'Use a password'))
      await page.getByLabel('Your email address').fill(email)
      await page.getByLabel('Password', { exact: true }).fill('my words')
      await press(button(page, 'Sign in'))
      await page.getByText('Too many wrong passwords were tried').waitFor()
      said.push((await page.locator('body').innerText()).replace(/\d+ minutes?|a minute/u, 'soon'))
      expect(await wrongs(page)).toEqual([])
      // A passkey this device does not have changes nothing of what was typed.
      await press(button(page, 'Use a passkey'))
      await page.getByText('No passkey was used').waitFor()
      expect(await page.getByLabel('Your email address').inputValue()).toBe(email)
      await press(button(page, 'Email me a link'))
      await page.getByText(`If ${email} can come in here, a link is on its way`).waitFor()
      await holdsFocus(page)
      await press(button(page, 'Change the address'))
      expect(await page.getByLabel('Your email address').inputValue()).toBe(email)
    }
    // Nothing there says which of the two has an account.
    expect(said[0]).toBe(said[1]!)
  } finally {
    await ada.context.close()
    await context.close()
    await at.wica.stop()
  }
})

test('without email, a password makes an account, and an administrator lets someone in again', async () => {
  const at = await start({ emails: false })
  const ada = await device({ finger: false })
  const bob = await device({ width: 360, finger: false })
  const create = async (page: Page, name: string) => {
    await page.goto(`${at.wica.url}/sign-in`)
    await press(button(page, 'Create an account'))
    await page.getByLabel('Your name').fill(name)
    await page.getByLabel('Your email address').fill(`${name.toLowerCase()}@example.org`)
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await press(button(page, 'Create the account'))
  }
  try {
    await create(ada.page, 'Ada')
    await ada.page.getByLabel('Code from the server').fill(at.code())
    await press(button(ada.page, 'Become the administrator'))
    await press(button(ada.page, 'Not now'))
    await ada.page.waitForURL('**/settings/wica/accounts')
    expect(await invite(ada.page, 'bob@example.org')).toBeLessThan(300)
    await create(bob.page, 'Bob')
    await press(button(bob.page, 'Not now'))
    await bob.context.clearCookies()

    await ada.page.reload()
    await ada.page.getByText('Bob', { exact: true }).first().waitFor()
    await picture(ada.page, 'accounts')
    await press(button(ada.page, 'Let them in').last())
    const dialog = ada.page.getByRole('dialog')
    await press(button(ada.page, 'Make the link'))
    await dialog.getByText('Copy this link now').waitFor()
    await picture(ada.page, 'let-in')
    const link = /https?:\/\/\S+\/enter#\S+/u.exec(await dialog.innerText())?.[0]
    expect(link).toBeDefined()
    await bob.page.goto(link!)
    await heading(bob.page, 'Welcome back, Bob').waitFor()
    await press(button(bob.page, 'Come in'))
    await bob.page.waitForURL((url) => !url.pathname.startsWith('/enter'))
  } finally {
    await ada.context.close()
    await bob.context.close()
    await at.wica.stop()
  }
})

test('the keyboard alone makes an account, gives the code and comes back', async () => {
  const at = await start({ emails: false })
  const { page, context } = await device({ finger: false })
  /** Goes to what bears `name` with Tab, as a person who sees where the focus is. */
  const tabTo = async (name: string) => {
    for (let presses = 0; presses < 12; presses++) {
      const held = await page.evaluate(() => {
        const it = document.activeElement as HTMLInputElement | null
        return it?.labels?.[0]?.innerText ?? it?.innerText ?? ''
      })
      if (held.trim().startsWith(name)) return
      await page.keyboard.press('Tab')
    }
    throw new Error(`Tab does not reach ${name}`)
  }
  try {
    await page.goto(`${at.wica.url}/sign-in`)
    await button(page, 'Create an account').waitFor()
    await tabTo('Create an account')
    await page.keyboard.press('Enter')
    for (const [label, value] of [
      ['Your name', 'Ada'],
      ['Your email address', 'ada@example.org'],
      ['Password', PASSWORD],
    ] as const) {
      await page.getByLabel(label, { exact: true }).waitFor()
      await tabTo(label)
      await page.keyboard.type(value)
    }
    await page.keyboard.press('Enter')
    await page.getByLabel('Code from the server').waitFor()
    await tabTo('Code from the server')
    await page.keyboard.type(at.code())
    await tabTo('Become the administrator')
    await page.keyboard.press('Enter')
    await button(page, 'Not now').waitFor()
    await holdsFocus(page)
    await tabTo('Not now')
    await page.keyboard.press('Enter')
    await page.getByLabel('Invite an email address').waitFor()
    await holdsFocus(page)
    await context.clearCookies()
    await page.goto(`${at.wica.url}/sign-in`)
    await button(page, 'Sign in').waitFor()
    await tabTo('Your email address')
    await page.keyboard.type('ada@example.org')
    await tabTo('Password')
    await page.keyboard.type(PASSWORD)
    await page.keyboard.press('Enter')
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'))
  } finally {
    await context.close()
    await at.wica.stop()
  }
})

test('when many ask for a link, the page says so to everyone, and the administrator learns it', async () => {
  const at = await start()
  const [ada, first] = [
    await device({ finger: false }),
    await device({ width: 360, finger: false }),
  ]
  const ask = async (page: Page, address: string) => {
    await page.goto(`${at.wica.url}/sign-in`)
    await page.getByLabel('Your email address').fill(address)
    await press(button(page, 'Email me a link'))
    await heading(page, 'Look at your emails').waitFor()
  }
  try {
    await ask(ada.page, 'ada@example.org')
    expect(await ada.page.getByText('Many people are asking').count()).toBe(0)
    await ada.page.goto(await at.link('ada@example.org'))
    await ada.page.getByLabel('Your name').fill('Ada')
    await press(button(ada.page, 'Create my account'))
    await ada.page.getByLabel('Code from the server').fill(at.code())
    await press(button(ada.page, 'Become the administrator'))
    await press(button(ada.page, 'Not now'))
    await ada.page.waitForURL('**/settings/wica/accounts')
    expect(await endSetup(ada.page)).toBe(200)
    await ada.page.getByRole('switch', { name: /^Anyone who reaches/u }).click()
    await ada.page.getByText('Anyone who finds the address').waitFor()
    await first.page.goto(`${at.wica.url}/sign-in`)
    await first.page.evaluate(async () => {
      for (let i = 0; i < 125; i++)
        await fetch('/auth/wica/link', {
          method: 'POST',
          body: JSON.stringify({ email: `someone${i}@example.org` }),
          headers: { 'content-type': 'application/json' },
        })
    })
    await ask(first.page, 'first@example.org')
    await first.page.getByText('Many people are asking').waitFor()
    await picture(first.page, 'crowded')
    expect(await wrongs(first.page)).toEqual([])
    await ada.page.goto(at.wica.url)
    await ada.page.getByText('some who are new here got no email').waitFor()
    await picture(ada.page, 'turned-away')
    await press(ada.page.getByRole('link', { name: 'See what to do' }))
    await ada.page.getByText('If you do not expect so many').waitFor()
    await picture(ada.page, 'turned-away-accounts')
    expect(await wrongs(ada.page)).toEqual([])
  } finally {
    await ada.context.close()
    await first.context.close()
    await at.wica.stop()
  }
})

test('the administrator is told that Wica tells nobody apart, and sets the proxy that does', async () => {
  const at = await start({
    emails: false,
    // Docker's gateway stands for everyone, and a proxy before it writes who each visitor is.
    visitors: async (_request, proxy) => ({
      address: proxy?.header === 'x-real-ip' ? '198.51.100.4' : null,
      through: '172.20.0.1',
    }),
  })
  const { page, context } = await device({ finger: false })
  try {
    await page.goto(`${at.wica.url}/sign-in`)
    await press(button(page, 'Create an account'))
    await page.getByLabel('Your name').fill('Ada')
    await page.getByLabel('Your email address').fill('ada@example.org')
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await press(button(page, 'Create the account'))
    await page.getByLabel('Code from the server').fill(at.code())
    await press(button(page, 'Become the administrator'))
    await press(button(page, 'Not now'))
    await page.waitForURL('**/settings/wica/accounts')
    expect(await endSetup(page)).toBe(200)
    await page.goto(`${at.wica.url}/settings/wica/sign-in`)
    await heading(page, 'Unknown visitors').waitFor()
    await page.getByText('from 172.20.0.1').waitFor()
    await picture(page, 'visitors-unknown')
    await press(button(page, 'Set the proxy'))
    await press(button(page, 'Save'))
    await page.getByText('had no address in the header x-forwarded-for').waitFor()
    await page.getByLabel('Header with the address of the visitor').fill('X-Real-IP')
    await press(button(page, 'Try it'))
    await page.getByText('With this, Wica sees you at 198.51.100.4').waitFor()
    await picture(page, 'visitors-tried')
    expect(await wrongs(page)).toEqual([])
    await press(button(page, 'Save'))
    await page.getByText('The proxy writes them in x-real-ip').waitFor()
    expect(await heading(page, 'Unknown visitors').count()).toBe(0)
    await holdsFocus(page)
    await picture(page, 'visitors-set')
    await press(button(page, 'Remove'))
    await press(page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }))
    await heading(page, 'Unknown visitors').waitFor()
  } finally {
    await context.close()
    await at.wica.stop()
  }
})

/** An SSO at an address of this computer. */
async function ssoHere() {
  const known: { sso?: Awaited<ReturnType<typeof fakeSso>> } = {}
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      try {
        return (await known.sso?.(request)) ?? new Response(null, { status: 503 })
      } catch {
        return new Response(null, { status: 503 })
      }
    },
  })
  const url = `http://127.0.0.1:${server.port}`
  const sso = await fakeSso(() => new Date(), url)
  known.sso = sso
  return { sso, url, close: () => server.stop(true) }
}

test('an SSO sends people back, and its directory is connected with a token shown once', async () => {
  const { sso, url, close } = await ssoHere()
  const at = await start({
    emails: false,
    signIn: { ...SSO_SETTINGS, way: 'sso', url },
  })
  const { page, context } = await device()
  try {
    await page.goto(`${at.wica.url}/sign-in`)
    await picture(page, 'sso')
    expect(await page.locator('input').count()).toBe(0)
    sso.does.down = true
    await press(page.getByRole('link', { name: /^Continue to/u }))
    await page.getByText('does not answer').waitFor()
    await picture(page, 'sso-down')
    sso.does.down = false
    await press(page.getByRole('link', { name: /^Continue to/u }))
    await page.getByLabel('Code from the server').fill(at.code())
    await press(button(page, 'Become the administrator'))
    await page.waitForURL('**/settings/wica/accounts')
    await page.goto(`${at.wica.url}/settings/wica/sign-in`)
    await page.getByText(url, { exact: true }).waitFor()
    await press(button(page, 'Connect the directory'))
    const dialog = page.getByRole('dialog')
    await dialog.getByText('will not show it again').waitFor()
    const token = /wica_scim_\S+|\S{40,}/u.exec(await dialog.innerText())![0]
    await press(button(page, 'I copied it'))
    await dialog.waitFor({ state: 'detached' })
    expect(await page.content()).not.toContain(token)
    await holdsFocus(page)
    await press(page.getByRole('button', { name: /^What each group gives/u }))
    for (const [label, value] of [
      ['Group of the directory', 'Bakers'],
      ['Organization', 'bakery'],
    ] as const)
      await page.getByLabel(label, { exact: true }).fill(value)
    await press(button(page, 'Add the group'))
    await page.getByText('in bakery').waitFor()
    await picture(page, 'directory')
    expect(await endSetup(page)).toBe(200)
    await page.goto(`${at.wica.url}/settings/sign-in`)
    await page.getByText('You sign in through').waitFor()
    await picture(page, 'ways-sso')
  } finally {
    await context.close()
    await at.wica.stop()
    await close()
  }
})

/** A Wica that has just moved to an SSO, with accounts made before, and the page of one of them. */
async function moved(who: 'ada' | 'cy', look: Parameters<typeof device>[0] = {}) {
  const { sso, url, close } = await ssoHere()
  const at = await start({ emails: false, signIn: { ...SSO_SETTINGS, way: 'sso', url } })
  const { people, sessions } = at.wica.auth
  const made = new Date(Date.now() - 24 * 60 * 60_000)
  await people.create({ id: 'ada', name: 'Ada', email: 'ada@example.org', at: made })
  await people.create({ id: 'cy', name: 'Cy', at: made })
  await at.wica.orgs.setInstanceAdmin('ada', true)
  await sessions.open({
    tokenHash: await hashToken('before'),
    personId: who,
    signedInAt: made,
    expiresAt: new Date(Date.now() + 24 * 60 * 60_000),
  })
  const { page, context } = await device(look)
  await context.addCookies([{ name: 'wica_session', value: 'before', url: at.wica.url }])
  await page.goto(at.wica.url)
  expect(await endSetup(page)).toBe(200)
  return {
    at: { ...at, issuer: url },
    sso,
    page,
    close: async () => {
      await context.close()
      await at.wica.stop()
      await close()
    },
  }
}

test('after a move to an SSO, every page asks to come in through it once, and stops asking', async () => {
  const { at, page, close } = await moved('ada')
  try {
    for (const path of ['/', '/settings/appearance', '/trash']) {
      await page.goto(`${at.wica.url}${path}`)
      await page.getByText('Try it first').waitFor()
    }
    await picture(page, 'moved-first')
    await page.goto(`${at.wica.url}/settings/wica/accounts`)
    await page.getByText('2 people have not signed in').waitFor()
    await page.getByText('cannot find the account of Cy').waitFor()
    await picture(page, 'moved-accounts')
    await press(page.getByRole('link', { name: 'Sign in there' }))
    await page.waitForURL(`${at.wica.url}/**`)
    await page.goto(`${at.wica.url}/settings/wica/accounts`)
    await page.getByText(/Cy has not signed in .* and has until/u).waitFor()
    expect(await page.getByRole('link', { name: 'Sign in there' }).count()).toBe(0)
  } finally {
    await close()
  }
})

test('an administrator whom the SSO refuses reads why, then gives a link that ties an account', async () => {
  const { at, sso, page, close } = await moved('ada')
  const other = await device()
  try {
    sso.does.refusesClient = true
    await press(page.getByRole('link', { name: 'Sign in there' }))
    await page.getByText('the sign-in failed').waitFor()
    await picture(page, 'sso-refused')
    await press(page.getByRole('link', { name: 'See what is wrong' }))
    await page.getByText('WICA_SSO_CLIENT_SECRET').waitFor()
    await picture(page, 'sso-trouble')
    sso.does.refusesClient = false
    await press(button(page, 'Try again'))
    await page.getByText('WICA_SSO_CLIENT_SECRET').waitFor({ state: 'detached' })
    await page.goto(`${at.wica.url}/settings/wica/accounts`)
    await press(button(page, 'Link to the SSO').last())
    const dialog = page.getByRole('dialog')
    await dialog.getByText('For Cy').waitFor()
    await press(dialog.getByRole('button', { name: 'Make the link' }))
    await dialog.getByText('will not show it again').waitFor()
    await picture(page, 'tie-made')
    const link = /https?:\/\/\S+#\S+/u.exec(await dialog.innerText())![0]
    // Cy comes in at the SSO, whose account there has no address.
    sso.people.ada = { sub: 'sub-cy', name: 'Cy' }
    const theirs = other.page
    await theirs.goto(`${at.wica.url}/sign-in`)
    await press(theirs.getByRole('link', { name: /^Continue to/u }))
    // Only invited addresses make an account here, and Cy has one.
    await theirs.getByText('your account is still there').waitFor()
    await picture(theirs, 'not-invited')
    await theirs.goto(link)
    await heading(theirs, 'Welcome back, Cy').waitFor()
    await picture(theirs, 'tie')
    await press(theirs.getByRole('button', { name: /^Continue to/u }))
    await theirs.waitForURL((to) => !/enter|sign-in/u.test(to.pathname))
    const who = await theirs.evaluate(async () => (await fetch('/auth/session')).json())
    expect(JSON.stringify(who)).toContain('cy')
    await theirs.goto(link)
    await heading(theirs, 'This link no longer works').waitFor()
  } finally {
    await other.context.close()
    await close()
  }
})

test('someone the SSO cannot find by an address is told to ask for a link', async () => {
  const { at, page, close } = await moved('cy')
  try {
    expect(await page.getByRole('link', { name: 'Sign in there' }).count()).toBe(0)
    await at.wica.auth.people.link('ada', { provider: at.issuer, subject: 'sub-ada' }, new Date())
    await page.goto(`${at.wica.url}/trash`)
    await page.getByText('Ask an administrator for a link').waitFor()
    await picture(page, 'moved-link')
  } finally {
    await close()
  }
})

test('a new password shows what else has access, and one press ends it', async () => {
  const at = await start({ emails: false })
  const { page, context } = await device({ finger: false })
  try {
    await page.goto(`${at.wica.url}/sign-in`)
    await press(button(page, 'Create an account'))
    await page.getByLabel('Your name').fill('Ada')
    await page.getByLabel('Your email address').fill('ada@example.org')
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD)
    await press(button(page, 'Create the account'))
    await page.getByLabel('Code from the server').fill(at.code())
    await press(button(page, 'Become the administrator'))
    await press(button(page, 'Not now'))
    await page.waitForURL('**/settings/wica/accounts')
    expect(await endSetup(page)).toBe(200)
    const key = await page.evaluate(async () => {
      const made = await fetch('/auth/api-keys', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Made by a thief' }),
      })
      return made.status
    })
    expect(key).toBe(201)
    await page.goto(`${at.wica.url}/settings/sign-in`)
    await press(button(page, 'Change the password'))
    await page.getByLabel('New password').fill('lanterns over the harbour')
    await press(button(page, 'Save the password'))
    const dialog = page.getByRole('dialog')
    await dialog.getByText('Made by a thief').waitFor()
    await picture(page, 'other-access')
    await press(button(page, 'Disconnect everything else'))
    await dialog.waitFor({ state: 'detached' })
    await holdsFocus(page)
    await press(button(page, 'See what has access'))
    await dialog.getByText('Nothing else has access').waitFor()
    await page.goto(`${at.wica.url}/settings/programs`)
    await page.getByText('No program is connected.').waitFor()
  } finally {
    await context.close()
    await at.wica.stop()
  }
})

for (const theme of ['light', 'dark'] as const)
  describe.each([360, 768, 1280, 1920])(`at %ipx, ${theme}`, (width) => {
    test('every page of coming in fits, with one red button and room to press', async () => {
      const [at, without] = [await start(), await start({ emails: false })]
      const { page, context } = await device({ width, theme })
      const wrong: string[] = []
      const look = async (name: string) => {
        wrong.push(...(await wrongs(page)).map((it) => `${name}: ${it}`))
        await picture(page, `${name}-${width}-${theme}`)
      }
      try {
        await page.goto(`${without.wica.url}/sign-in`)
        await page.getByLabel('Password', { exact: true }).waitFor()
        await look('password')
        await press(button(page, 'Create an account'))
        await press(button(page, 'Create the account'))
        await page.getByText('Write your email address.').waitFor()
        await look('create')
        await page.goto(`${at.wica.url}/sign-in`)
        await page.getByLabel('Your email address').waitFor()
        await look('link')
        await page.getByLabel('Your email address').fill('ada@example.org')
        await press(button(page, 'Email me a link'))
        await heading(page, 'Look at your emails').waitFor()
        await look('link-sent')
        for (let i = 0; i < 60; i++)
          await fetch(`${at.wica.url}/auth/wica/password/enter`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: at.wica.url },
            body: JSON.stringify({ email: 'cy@example.org', password: `guess ${i}` }),
          })
        await page.goto(`${at.wica.url}/sign-in`)
        await press(button(page, 'Use a password'))
        await page.getByLabel('Your email address').fill('cy@example.org')
        await page.getByLabel('Password', { exact: true }).fill('my words')
        await press(button(page, 'Sign in'))
        await page.getByText('Too many wrong passwords were tried').waitFor()
        await look('password-refused')
        await page.goto(await at.link('ada@example.org'))
        await page.getByLabel('Your name').waitFor()
        await look('welcome')
        await page.getByLabel('Your name').fill('Ada')
        await press(button(page, 'Create my account'))
        await page.getByLabel('Code from the server').waitFor()
        await press(page.getByRole('button', { name: 'Where is the code?' }))
        await look('code')
        await page.getByLabel('Code from the server').fill(at.code())
        await press(button(page, 'Become the administrator'))
        await button(page, 'Save a passkey').waitFor()
        await look('offer')
        await press(button(page, 'Save a passkey'))
        await page.getByLabel('Invite an email address').waitFor()
        await look('accounts')
        await page.goto(`${at.wica.url}/settings/wica/sign-in`)
        await page.getByText('Wica lets people in itself').waitFor()
        await press(page.getByRole('button', { name: /^Use the accounts of your company/u }))
        await look('how-people')
        expect(await endSetup(page)).toBe(200)
        await page.goto(`${at.wica.url}/settings/sign-in`)
        await press(button(page, 'Choose a password'))
        await look('ways')
        await press(button(page, 'See what has access'))
        await page.getByRole('dialog').getByText('Passkey saved on').waitFor()
        await look('other-access')
        await page.goto(`${at.wica.url}/enter#gone`)
        await heading(page, 'This link no longer works').waitFor()
        await look('ended')
        expect(wrong).toEqual([])
      } finally {
        await context.close()
        await at.wica.stop()
        await without.wica.stop()
      }
    })

    test('what a move to an SSO asks fits, on every page that says it', async () => {
      const wrong: string[] = []
      for (const who of ['ada', 'cy'] as const) {
        const { at, sso, page, close } = await moved(who, { width, theme })
        const look = async (name: string) => {
          wrong.push(...(await wrongs(page)).map((it) => `${name}: ${it}`))
          await picture(page, `moved-${name}-${width}-${theme}`)
        }
        const line = async (name: string) => {
          const words = await page.locator('.wica-reach-words').boundingBox()
          if (words === null || words.width < 220) wrong.push(`${name}: words in a thin column`)
        }
        try {
          if (who === 'ada') {
            await page.goto(at.wica.url)
            await page.getByText('Try it first').waitFor()
            await line('home')
            await look('home')
            await page.goto(`${at.wica.url}/settings/wica/accounts`)
            await page.getByText('2 people have not signed in').waitFor()
            await look('accounts')
            sso.does.refusesClient = true
            await page.goto(`${at.wica.url}/settings/wica/sign-in`)
            await page.getByText('WICA_SSO_CLIENT_SECRET').waitFor()
            await look('trouble')
            await page.goto(`${at.wica.url}/sign-in?error=ProofRefused`)
            await page.getByRole('link', { name: 'See what is wrong' }).waitFor()
            await look('refused')
          } else {
            const { people } = at.wica.auth
            await people.link('ada', { provider: at.issuer, subject: 'sub-ada' }, new Date())
            await page.goto(at.wica.url)
            await page.getByText('Ask an administrator for a link').waitFor()
            await line('ask')
            await look('ask')
            await page.goto(`${at.wica.url}/sign-in?error=NoAccountFound`)
            await heading(page, 'Are you new here?').waitFor()
            await page.getByRole('link', { name: 'Go back to Wica' }).waitFor()
            await look('new')
          }
        } finally {
          await close()
        }
      }
      expect(wrong).toEqual([])
    })
  })
