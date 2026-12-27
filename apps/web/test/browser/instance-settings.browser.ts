// The settings of this Wica in a real browser (ADR 0080): an administrator sets the email, an S3
// service, a model and the other services on the screen, each used at once and no secret shown
// again; what stopped working is said at the top; and every section is read at each width of the
// interface and used from the keyboard. The email server and the S3 service are on this computer.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, chromium, type Page } from 'playwright-core'
import { type FakeSmtp, fakeSmtp } from '../../../../packages/core/test/email/fake-smtp.ts'
import { s3Server } from '../../../../packages/core/test/files/s3-server.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press } from './ready.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(60_000)
const STEP_MS = 10_000
/** Where to keep a picture of each step, to look at them; none when absent. */
const pictures = process.env['WICA_PICTURES']
const PASSWORD = 'a-secret-email-password'

let browser: Browser
let home = ''
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-settings-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, DBUS_SESSION_BUS_ADDRESS: 'disabled:' },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home) await rm(home, { recursive: true, force: true })
})

type Look = { readonly width?: number; readonly theme?: 'light' | 'dark' }

/** The administrator's page of a demonstration Wica, past setup. */
async function open(
  options: Parameters<typeof startDemoWica>[2] = {},
  { width = 1280, theme = 'light' }: Look = {},
) {
  const wica = await startDemoWica('single-person', 0, options)
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    colorScheme: theme,
    reducedMotion: 'reduce',
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  const page = await context.newPage()
  await page.goto(wica.launch)
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
  await page.evaluate(() =>
    fetch('/api/me/setup', {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json' },
    }),
  )
  return {
    wica,
    page,
    go: async (section: string) => {
      await page.goto(`${wica.interface}/settings/wica/${section}`)
      await page.locator('.wica-wall-name').waitFor()
      await page.locator('.wic-skeleton').first().waitFor({ state: 'detached' })
    },
    close: async () => {
      await context.close()
      await wica.stop()
    },
  }
}

const picture = async (page: Page, name: string) => {
  if (pictures)
    await page.screenshot({ path: join(pictures, `instance-${name}.png`), fullPage: true })
}

const typeInto = (page: Page, label: string, value: string) => page.getByLabel(label).fill(value)

async function fillEmail(page: Page, smtp: FakeSmtp, password = PASSWORD) {
  await typeInto(page, 'Emails come from', 'Wica <wica@example.org>')
  await typeInto(page, 'Email server', smtp.host)
  await typeInto(page, 'Account on this server', 'wica')
  await typeInto(page, 'Password of this account', password)
  await page.getByText('Advanced').click()
  await page.getByRole('radio', { name: 'None' }).click()
  await typeInto(page, 'Port', String(smtp.port))
}

test('email: a wrong password is said, the right one is kept, and a trial arrives', async () => {
  const smtp = await fakeSmtp({ security: 'none', account: { user: 'wica', password: PASSWORD } })
  const { page, go, close } = await open()
  try {
    await go('email')
    await fillEmail(page, smtp, 'not-the-password')
    await press(page.getByRole('button', { name: 'Save', exact: true }))
    await page.getByText('refuses the account, the password or the key').waitFor()
    await picture(page, 'email-refused')
    // What was typed stays, so that only the password is typed again.
    expect(await page.getByLabel('Email server').inputValue()).toBe(smtp.host)
    await typeInto(page, 'Password of this account', PASSWORD)
    await press(page.getByRole('button', { name: 'Save', exact: true }))
    await page.getByText('Wica <wica@example.org>').waitFor()
    await typeInto(page, 'Send a trial email to', 'ada@example.org')
    await press(page.getByRole('button', { name: 'Send a trial' }))
    await page.getByText('Sent to ada@example.org').waitFor()
    expect(smtp.delivered.map(({ to }) => to)).toEqual(['ada@example.org'])
    await picture(page, 'email-set')

    // The server stops: the section says it at its top as it opens, with the way to fix it.
    await smtp.close()
    await go('email')
    await page.getByRole('heading', { name: 'Not working' }).waitFor()
    await picture(page, 'email-broken')
    await press(page.getByRole('button', { name: 'Change it' }))
    expect(await page.getByLabel('Password of this account').inputValue()).toBe('')
    expect(await page.content()).not.toContain(PASSWORD)
    await press(page.getByRole('button', { name: 'Cancel' }))
    await press(page.getByRole('button', { name: 'Remove', exact: true }))
    await press(page.getByRole('dialog').getByRole('button', { name: 'Stop sending' }))
    // Nothing is set any more, so the section opens its form again, empty.
    await page.getByRole('button', { name: 'Save', exact: true }).waitFor()
    expect(await page.getByLabel('Email server').inputValue()).toBe('')
  } finally {
    await close()
    await smtp.close()
  }
})

test('files: an S3 service is tried, receives every file, then keeps the new ones', async () => {
  const bucket = s3Server()
  let ahead = 0
  const { wica, page, go, close } = await open({ now: () => new Date(Date.now() + ahead) })
  try {
    const added = await page.evaluate(async () => {
      const json = { 'content-type': 'application/json' }
      const made = await fetch('/api/conversations', { method: 'POST', headers: json, body: '{}' })
      const { id } = (await made.json()) as { id: string }
      const answer = await fetch(`/api/conversations/${id}/files?name=letter.txt`, {
        method: 'POST',
        body: 'Hello',
      })
      return answer.status
    })
    expect(added).toBeLessThan(300)
    await go('files')
    await press(page.getByRole('button', { name: 'Use an S3 service' }))
    const { endpoint, bucket: name, region, accessKeyId, secretAccessKey } = bucket.settings
    await typeInto(page, 'Address of the service', endpoint)
    await typeInto(page, 'Bucket', name)
    await typeInto(page, 'Region', region)
    await typeInto(page, 'Access key ID', accessKeyId)
    await typeInto(page, 'Secret access key', 'not-the-key')
    await press(page.getByRole('button', { name: 'Copy the files there' }))
    await page
      .getByRole('alert')
      .filter({ hasText: /S3|key/u })
      .first()
      .waitFor()
    await picture(page, 'files-refused')
    await typeInto(page, 'Secret access key', secretAccessKey)
    await press(page.getByRole('button', { name: 'Copy the files there' }))
    await page.getByRole('heading', { name: 'Moving files' }).waitFor()
    await picture(page, 'files-moving')
    for (let step = 0; step < 6; step++) {
      await wica.moveFiles()
      ahead += 61_000
    }
    await page.getByText(`The bucket ${name}`, { exact: true }).waitFor()
    await page.getByRole('heading', { name: 'Moving files' }).waitFor({ state: 'detached' })
    // The letter, and the mark by which a server tells the bucket.
    expect(bucket.objects.size).toBe(2)
    expect(await page.content()).not.toContain(secretAccessKey)
    await picture(page, 'files-moved')
    // The same bucket at another address only changes address: no file moves, and none goes.
    await press(page.getByRole('button', { name: 'Change', exact: true }))
    const alias = endpoint.replace('127.0.0.1', 'localhost')
    await typeInto(page, 'Address of the service', alias)
    await typeInto(page, 'Secret access key', secretAccessKey)
    await press(page.getByRole('button', { name: 'Copy the files there' }))
    await page.getByText(`At ${alias}, region ${region}.`).waitFor()
    expect(await page.getByRole('heading', { name: 'Moving files' }).count()).toBe(0)
    expect(bucket.objects.size).toBe(2)
    await press(page.getByRole('button', { name: 'Keep them here again' }))
    await press(page.getByRole('dialog').getByRole('button', { name: 'Copy them back' }))
    // The focus goes to what the person follows next, and never to a field a key would change.
    await page.waitForFunction(() =>
      (document.activeElement as HTMLElement | null)?.innerText.startsWith('Moving files'),
    )
  } finally {
    await close()
    await bucket.close()
  }
})

test('a form that opens leaves the focus to a field the person is already in', async () => {
  const { page, go, close } = await open()
  try {
    await go('files')
    const button = page.getByRole('button', { name: 'Use an S3 service' })
    const held = await button.evaluate(async (it: HTMLElement) => {
      it.click()
      // The form is there before the next frame, when it takes the focus.
      await Promise.resolve()
      const region = [...document.querySelectorAll('input')].find((input) =>
        input.labels?.[0]?.textContent?.startsWith('Region'),
      )
      region?.focus()
      const before = document.activeElement === region
      for (let i = 0; i < 3; i++) await new Promise((next) => requestAnimationFrame(next))
      return { before, after: document.activeElement === region }
    })
    expect(held).toEqual({ before: true, after: true })
  } finally {
    await close()
  }
})

test('files: a service that stopped for good is left, and its files are found when it is back', async () => {
  const bucket = s3Server()
  let ahead = 0
  const { wica, page, go, close } = await open({ now: () => new Date(Date.now() + ahead) })
  const settle = async () => {
    for (let step = 0; step < 6; step++) {
      await wica.moveFiles()
      ahead += 61_000
    }
  }
  const setBucket = async () => {
    await press(page.getByRole('button', { name: 'Use an S3 service' }))
    const { endpoint, bucket: name, region, accessKeyId, secretAccessKey } = bucket.settings
    await typeInto(page, 'Address of the service', endpoint)
    await typeInto(page, 'Bucket', name)
    await typeInto(page, 'Region', region)
    await typeInto(page, 'Access key ID', accessKeyId)
    await typeInto(page, 'Secret access key', secretAccessKey)
    await press(page.getByRole('button', { name: 'Copy the files there' }))
    await page.getByRole('heading', { name: 'Moving files' }).waitFor()
    await settle()
    await page.getByText(`The bucket ${name}`, { exact: true }).waitFor()
  }
  try {
    const file = await page.evaluate(async () => {
      const json = { 'content-type': 'application/json' }
      const made = await fetch('/api/conversations', { method: 'POST', headers: json, body: '{}' })
      const { id } = (await made.json()) as { id: string }
      const answer = await fetch(`/api/conversations/${id}/files?name=letter.txt`, {
        method: 'POST',
        body: 'Hello',
      })
      return ((await answer.json()) as { id: string }).id
    })
    const read = () =>
      page.evaluate(async (id) => {
        const answer = await fetch(`/api/files/${id}`)
        return answer.ok ? await answer.text() : answer.status
      }, file)
    await go('files')
    await setBucket()
    bucket.stop(true)
    await go('files')
    await page.getByRole('heading', { name: 'Not working' }).waitFor()
    await press(page.getByRole('button', { name: 'Leave it for good' }))
    await press(page.getByRole('dialog').getByRole('button', { name: 'Lose 1 file' }))
    await page.getByText('1 file was lost with the bucket').waitFor()
    await page.getByRole('heading', { name: 'Not working' }).waitFor({ state: 'detached' })
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
    expect(await read()).toBe(404)
    await picture(page, 'files-left-for-real')

    bucket.stop(false)
    await setBucket()
    await page.getByText('1 file was lost').waitFor({ state: 'detached' })
    expect(await read()).toBe('Hello')
  } finally {
    await close()
    await bucket.close()
  }
})

test('a registered service shows among the Connectors at once, from the keyboard alone', async () => {
  const { page, go, close } = await open()
  try {
    await go('connectors')
    await page.getByRole('button', { name: 'Set up Google' }).focus()
    await page.keyboard.press('Enter')
    const window = page.getByRole('dialog')
    await window.waitFor()
    await picture(page, 'client-window')
    await window.getByLabel('Client ID').focus()
    await page.keyboard.type('pretend-id')
    await page.keyboard.press('Tab')
    await page.keyboard.type('pretend-client-secret')
    await window.getByRole('button', { name: 'Save' }).focus()
    await page.keyboard.press('Enter')
    await window.waitFor({ state: 'detached' })
    await page.getByRole('button', { name: 'Remove Google' }).waitFor()
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
    expect(await page.content()).not.toContain('pretend-client-secret')
    await page.goto(new URL('/settings/connectors', page.url()).href)
    await page.locator('.wica-service').filter({ hasText: 'Google Workspace' }).waitFor()
  } finally {
    await close()
  }
})

const HERE = { kind: 'here' }
const BUCKET = {
  kind: 's3',
  endpoint: 'https://s3.example.org',
  bucket: 'wica-files',
  region: 'eu-west-3',
  accessKeyId: 'voisins',
  key: true,
}
const NEXT = { place: BUCKET, copied: 38, total: 40 }
const LEAVING = { place: HERE, alone: 0, arriving: 0 }
/** What a change of place may show, with the sentence that says it and the button that answers. */
const WAITS = [
  {
    name: 'missing',
    files: { next: NEXT, missing: 2 },
    says: '2 files cannot be found',
    button: 'Go on without them',
    asks: 'without 2 files',
    sends: { method: 'PUT', path: 'files/without', body: { missing: 2 } },
  },
  {
    name: 'alone',
    files: { use: BUCKET, leaving: { ...LEAVING, alone: 1 }, missing: 1 },
    says: '1 file still to find',
    button: 'Forget that place',
    asks: '1 file that only it holds will be lost',
    sends: { method: 'DELETE', path: 'files/left', body: { alone: 1 } },
  },
  {
    name: 'arriving',
    files: { use: BUCKET, leaving: { ...LEAVING, arriving: 1 } },
    says: '1 file began to arrive in the former one',
    button: 'Forget that place',
    asks: '1 file still on the way there will have to be added again',
    sends: { method: 'DELETE', path: 'files/left', body: { alone: 0 } },
  },
  {
    name: 'given-up',
    files: { gaveUp: 'This Wica runs on several servers. The files stayed where they were.' },
    says: 'The files stayed where they were',
  },
  {
    name: 'unread-key',
    files: { use: { ...BUCKET, key: false }, next: { ...NEXT, place: HERE } },
    check: 'Wica can no longer read the saved secret access key.',
    says: 'can no longer read the saved secret access key',
    button: 'Change it',
  },
  {
    name: 'gone',
    files: { use: BUCKET, only: 12 },
    check: 'The bucket wica-files cannot be found. Check its address.',
    says: 'If the service may only be down, wait',
    button: 'Leave it for good',
    asks: '12 files are only there',
    sends: { method: 'PUT', path: 'files/given-up', body: { lost: 12 } },
  },
  {
    name: 'gone-while-moving',
    files: { use: BUCKET, only: 2, next: { ...NEXT, place: HERE } },
    check: 'The bucket wica-files cannot be found. Check its address.',
    says: 'If the service may only be down, wait',
    button: 'Leave it for good',
    asks: '2 files are only there',
    sends: { method: 'PUT', path: 'files/given-up', body: { lost: 2 } },
  },
  {
    name: 'left',
    files: { left: [{ place: { ...BUCKET, key: false }, files: 12 }] },
    says: '12 files were lost with the bucket wica-files',
  },
  {
    name: 'apart',
    files: {},
    check:
      'The server wica-2 does not see the files, which are kept in a folder. Give it the folder that holds them, at the same path as on the other servers, then start it again. Or use an S3 service, which every server reaches.',
    server: 'wica-2',
    says: 'No file is lost, but whoever reaches Wica through this server',
  },
] as const

test.each(WAITS)(
  'files: what keeps a change from ending is said, with a way out ($name)',
  async (it) => {
    const { page, go, close } = await open()
    try {
      const sent: unknown[] = []
      await page.route('**/api/admin/instance/settings/**', async (route) => {
        const request = route.request()
        const path = new URL(request.url()).pathname.split('/settings/')[1]
        if (path === 'check/files')
          return route.fulfill({
            json: {
              problem: 'check' in it ? it.check : null,
              server: 'server' in it ? it.server : null,
            },
          })
        sent.push({ method: request.method(), path, body: request.postDataJSON() })
        return route.fulfill({ status: 409, json: { error: 'Changed', reason: 'It changed.' } })
      })
      await page.route('**/api/admin/instance/settings', async (route) => {
        const answer = await route.fetch()
        const settings = (await answer.json()) as { files: object }
        return route.fulfill({ json: { ...settings, files: { ...settings.files, ...it.files } } })
      })
      const wrong: string[] = []
      for (const theme of ['light', 'dark'] as const)
        for (const width of [360, 768, 1280, 1920]) {
          await page.emulateMedia({ colorScheme: theme })
          await page.setViewportSize({ width, height: 900 })
          await go('files')
          await page.getByText(it.says).first().waitFor()
          const read = await page.evaluate(() => ({
            sideways: document.documentElement.scrollWidth - window.innerWidth,
            cut: globalThis.wicaRules.cut(),
            reachable: globalThis.wicaRules.reachable(),
          }))
          if (read.sideways > 0) wrong.push(`scrolls sideways by ${read.sideways}px at ${width}`)
          wrong.push(...read.cut, ...read.reachable)
          await picture(page, `files-${it.name}-${width}-${theme}`)
        }
      expect(wrong).toEqual([])
      if (!('button' in it)) return
      await page.getByRole('button', { name: it.button }).focus()
      await page.keyboard.press('Enter')
      if (!('sends' in it)) {
        await page.getByText('Give it again.').waitFor()
        await picture(page, `files-${it.name}-form`)
        return
      }
      const asked = page.getByRole('dialog')
      await asked.getByText(it.asks).waitFor()
      await picture(page, `files-${it.name}-asked`)
      await press(asked.locator('.wica-btn-danger'))
      // What the server answers is said in the window, in its own words.
      await asked.getByText('It changed.').waitFor()
      expect(sent).toEqual([it.sends])
    } finally {
      await close()
    }
  },
)

const SECTIONS = ['models', 'connectors', 'usage-limits', 'email', 'search', 'files'] as const

for (const theme of ['light', 'dark'] as const)
  describe.each([360, 768, 1280, 1920])(`at %ipx, ${theme}`, (width) => {
    test('every section fits, and everything in it can be pressed', async () => {
      const { page, go, close } = await open({}, { width, theme })
      const wrong: string[] = []
      try {
        for (const section of SECTIONS) {
          await go(section)
          // What a button or a fold holds is read as well.
          for (const label of ['Set its address', 'Use an S3 service']) {
            const button = page.getByRole('button', { name: label })
            if ((await button.count()) > 0) await press(button)
          }
          const folded = page.locator('.wica-fold[aria-expanded="false"]')
          while ((await folded.count()) > 0) await folded.first().click()
          const read = await page.evaluate(() => ({
            sideways: document.documentElement.scrollWidth - window.innerWidth,
            cut: globalThis.wicaRules.cut(),
            reachable: globalThis.wicaRules.reachable(),
          }))
          if (read.sideways > 0) wrong.push(`${section} scrolls sideways by ${read.sideways}px`)
          wrong.push(...read.cut, ...read.reachable)
          const red = await page.locator('.wic-btn-primary:visible').count()
          if (red > 1) wrong.push(`${section} has ${red} red buttons`)
          if (pictures) {
            await page.setViewportSize({ width, height: 2800 })
            await picture(page, `${section}-${width}-${theme}`)
            await page.setViewportSize({ width, height: width < 768 ? 740 : 900 })
          }
        }
        expect(wrong).toEqual([])
      } finally {
        await close()
      }
    })
  })

test('a Wica of one person offers what makes sense for them, and refuses the rest', async () => {
  const { page, go, close } = await open({ alone: true })
  try {
    await go('models')
    const column = page.locator('a[href^="/settings/wica/"]')
    expect(await column.allTextContents()).toEqual([
      'Subscriptions',
      'Registered services',
      'Email',
      'Search by meaning',
      'Limits',
    ])
    await picture(page, 'alone-models')
    for (const section of ['connectors', 'usage-limits']) {
      await go(section)
      await picture(page, `alone-${section}`)
    }
  } finally {
    await close()
  }
})
