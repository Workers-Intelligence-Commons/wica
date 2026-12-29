// What is spent and the banks in a real browser (ADR 0088, 0089), each person in a window of their own,
// through the screens alone: the page of spending and its keys; a bank made, shared by name and by a
// link; a stranger who opens the link, makes a Wicamarade by talking and works with it; the bank that
// runs out, refilled in one press; the bank closed during a reply; a Wicamarade shared with a bank
// that pays. The providers are invented; nothing leaves the computer.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import type { Someone } from '../e2e/several.ts'
import { startSpending, wasSpent } from '../e2e/spending-scene.ts'
import { findChromium } from './check.ts'
import { press, ready } from './ready.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(180_000)
const STEP_MS = 30_000

let wica: Awaited<ReturnType<typeof startSpending>>
let browser: Browser
let home = ''
const contexts: BrowserContext[] = []

beforeAll(async () => {
  wica = await startSpending({ delayMs: 4 })
  home = await mkdtemp(join(tmpdir(), 'wica-spending-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
  await wica.key('ada', 'openai')
  await wica.befriend('sam', 'ada')
  await wica.befriend('mina', 'ada')
})

afterAll(async () => {
  for (const context of contexts) await context.close()
  await browser?.close()
  await wica?.stop()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

/** A window of its own, where nobody is signed in. */
async function anyone(width = 1280): Promise<Page> {
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  contexts.push(context)
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
  return context.newPage()
}

async function as(who: Someone, path = '/', width?: number): Promise<Page> {
  const page = await anyone(width)
  const [pair = ''] = (await wica.session(wica.people[who].id)).split(';')
  const at = pair.indexOf('=')
  await page
    .context()
    .addCookies([{ name: pair.slice(0, at), value: pair.slice(at + 1), url: wica.url }])
  await page.goto(`${wica.url}${path}`)
  return page
}

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const field = (page: Page, name: string | RegExp) => page.getByRole('textbox', { name })
const say = async (page: Page, text: string) => {
  await field(page, 'Message').fill(text)
  await page.keyboard.press('Enter')
}
/** Why the work stopped once what is left pays for no useful reply. */
const SPENT = /The bank that pays for this (?:is empty|has too little left to go on)\./u
const message = (page: Page, text: string | RegExp) =>
  page.locator('.wic-message', { hasText: text }).last()

/** What the rules of the interface find wrong on the page. */
async function problems(page: Page) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (one) => one.playState !== 'running' || one.effect?.getTiming().iterations === Infinity,
      ),
  )
  return page.evaluate(() => [
    ...globalThis.wicMeasures.sideways(),
    ...globalThis.wicMeasures.targets(),
    ...globalThis.wicMeasures.contrast(),
    ...globalThis.wicaRules.cut(),
  ])
}

/** Makes a bank through the screens, and leaves its page open. */
async function makesBank(page: Page, name: string, amount: string, each?: string): Promise<string> {
  await page.goto(`${wica.url}/spending`)
  await press(button(page, 'Make a bank'))
  const made = page.getByRole('dialog', { name: 'Make a bank' })
  await made.getByRole('textbox', { name: 'Its name' }).fill(name)
  await made.getByRole('textbox', { name: /How much may be spent/u }).fill(amount)
  if (each !== undefined)
    await made.getByRole('textbox', { name: /The most for each person/u }).fill(each)
  await press(made.getByRole('button', { name: 'Make the bank' }))
  await page.waitForURL(/bank=/u)
  await page.getByRole('heading', { level: 1, name }).waitFor()
  return new URL(page.url()).searchParams.get('bank')!
}

test('both meters open the page, which says what each key spent and reads by keyboard', async () => {
  const nour = wica.people.nour.id
  await wica.key('nour', 'openai')
  await wasSpent(wica.spending, {
    payer: { kind: 'person', personId: nour },
    provider: 'openai',
    model: 'openai/gpt-6.1-terra',
    calls: 4,
    each: 0.05,
    by: nour,
    from: 60,
  })
  await wasSpent(wica.spending, {
    payer: { kind: 'person', personId: nour },
    provider: 'mistral',
    model: 'mistral/invented',
    kind: 'unknown',
    calls: 3,
    by: nour,
    from: 0,
  })
  const page = await as('nour')
  await press(page.getByRole('link', { name: /See what was spent/u }).first())
  await page.getByRole('heading', { level: 1, name: 'Spending' }).waitFor()
  await page.goto(wica.url)
  await press(page.locator('.wica-cost-hall'))
  await page.getByRole('heading', { level: 1, name: 'Spending' }).waitFor()
  await page.getByText('Price unknown').first().waitFor()
  expect(await problems(page)).toEqual([])

  const chart = page.getByRole('slider', { name: /by day/u })
  await press(page.getByRole('radio', { name: '30 days' }))
  await page.waitForFunction(
    () => document.querySelector('[role=slider]')?.getAttribute('aria-valuemax') === '30',
  )
  await chart.focus()
  await page.keyboard.press('Home')
  const first = await chart.getAttribute('aria-valuetext')
  await page.keyboard.press('ArrowRight')
  expect(await chart.getAttribute('aria-valuetext')).not.toBe(first)

  // The card of a key keeps its days alone, and the page says so.
  await press(button(page, /^OpenAI/u))
  await page.getByText('Only OpenAI').waitFor()
  await page.getByText('gpt-6.1-terra').waitFor()
  await press(button(page, 'Show every key'))
  await page.getByText('Only OpenAI').waitFor({ state: 'detached' })
})

test('a bank shared by name pays, runs out, and one press has the work go on', async () => {
  const ada = await as('ada')
  const id = await makesBank(ada, 'Vacances', '0.05')
  expect(await problems(ada)).toEqual([])
  await press(button(ada, 'Share this bank'))
  const share = ada.getByRole('dialog', { name: 'Share Vacances' })
  await press(share.getByRole('button', { name: /Sam Rivière/u }))
  await share.getByText(/They never see the key/u).waitFor()
  expect(await problems(ada)).toEqual([])
  await press(share.getByRole('button', { name: 'Share', exact: true }))
  await ada.getByText('Sam can spend from Vacances.').waitFor()

  const trips = await wica.agent('sam', 'Trajets')
  const sam = await as('sam', '/settings/wicamarades')
  await press(sam.getByRole('radio', { name: 'Vacances, of @ada' }))
  await sam.getByText(/left for you there/u).waitFor()
  await sam.goto(`${wica.url}/a/${trips}`)
  for (let turn = 1; ; turn++) {
    // oxlint-disable-next-line no-await-in-loop -- One reply after the other, until nothing is left.
    await say(sam, `Bonjour ${turn}`)
    // oxlint-disable-next-line no-await-in-loop -- As above.
    await sam.waitForFunction(
      (replies) =>
        document.body.innerText.includes('The bank that pays for this ') ||
        document.querySelectorAll('.wica-main [data-copy], .wica-main .wic-message').length >=
          replies,
      turn * 2,
    )
    // oxlint-disable-next-line no-await-in-loop -- As above.
    if (await sam.getByText(SPENT).isVisible()) break
    if (turn > 20) throw new Error('the bank never ran out')
  }
  await sam.getByText(/@ada was asked for more, and this goes on by itself/u).waitFor()
  // Resuming adds no credit, so it does not lead; what else could pay does.
  const leads = () => sam.locator('.wica-result .wic-btn-primary:visible').allInnerTexts()
  expect(await leads()).toEqual(['Choose what pays'])
  expect(await problems(sam)).toEqual([])

  // It waits on Ada's Home, as a story, and one press adds the credit.
  await ada.goto(wica.url)
  await press(button(ada, /^Open/u))
  await ada.getByText('The bank Vacances is empty.').waitFor()
  await press(button(ada, 'Add $0.05'))
  await sam.getByText(SPENT).waitFor({ state: 'detached' })
  await message(sam, 'J’ai bien lu ton message').waitFor()

  // She reads who spent, and nothing of what was said.
  await ada.goto(`${wica.url}/spending`)
  await press(ada.getByRole('link', { name: /Vacances/u }))
  await ada.getByRole('heading', { name: 'Who spent what' }).waitFor()
  await ada.locator('.wica-member', { hasText: 'Sam Rivière' }).last().waitFor()
  expect(await ada.locator('body').innerText()).not.toContain('Trajets')

  // Once she removed the bank, one press leads Sam to what else pays, and one more has the work go on.
  await wica.key('sam', 'openai')
  await wica.people.ada.call('DELETE', `/api/banks/${id}`)
  await say(sam, 'Encore là ?')
  await sam.getByText('The bank that paid for this is closed.').waitFor()
  expect(await leads()).toEqual(['Choose what pays'])
  await press(button(sam, 'Choose what pays'))
  const choice = sam.getByRole('dialog', { name: 'What pays for Trajets' })
  await press(choice.getByRole('radio', { name: 'My own key' }))
  await choice.getByText('Your own access to models pays for Trajets.').waitFor()
  expect(await problems(sam)).toEqual([])
  await press(choice.getByRole('button', { name: 'Resume' }))
  await sam.getByText('The bank that paid for this is closed.').waitFor({ state: 'detached' })
})

test('a stranger opens the link of a bank, makes a Wicamarade by talking, and it stops when the link closes', async () => {
  const ada = await as('ada')
  const id = await makesBank(ada, 'Essais', '5')
  await press(button(ada, 'Share this bank'))
  const share = ada.getByRole('dialog', { name: 'Share Essais' })
  await press(share.getByRole('radio', { name: 'A link' }))
  // A link travels, so a limit for each person is there before anyone comes.
  expect(await share.getByRole('textbox', { name: /The most for each person/u }).inputValue()).toBe(
    '1',
  )
  await press(share.getByRole('button', { name: 'Make the link' }))
  const address = await share.locator('.wica-address').innerText()
  expect(await problems(ada)).toEqual([])

  for (const width of [1280, 360]) {
    // oxlint-disable-next-line no-await-in-loop -- One stranger after the other.
    const guest = await anyone(width)
    /* oxlint-disable no-await-in-loop -- As above. */
    await guest.goto(address)
    await guest.getByText('@ada pays for you: $1.00 left.').waitFor()
    expect(await problems(guest)).toEqual([])
    // The meter says what is left for them, never a full bar beside $0.00.
    await guest.locator('.wica-cost-rail', { hasText: '$1.00 left' }).waitFor()
    // Signing in says what stays behind, and offers the account that keeps it first.
    await press(button(guest, 'I have an account'))
    await guest.getByText(/The Wicamarades you made here do not/u).waitFor()
    expect(await guest.locator('.wic-btn-primary:visible').allInnerTexts()).toEqual([
      'Create an account',
    ])
    expect(await problems(guest)).toEqual([])
    await press(button(guest, 'Back to the conversation'))
    await press(button(guest, /New Wicamarade/u).first())
    await say(guest, 'Je voudrais de l’aide pour mes papiers.')
    await press(button(guest, 'Un peu tout'))
    await press(button(guest, 'Yes, make it'))
    await guest.getByRole('heading', { level: 1, name: 'Paperasse' }).waitFor()
    await say(guest, 'Merci !')
    await message(guest, 'J’ai bien lu ton message').waitFor()
    expect(await problems(guest)).toEqual([])
    if (width === 360) {
      // The owner closes the link while a long reply is written.
      await say(guest, 'Raconte une histoire très longue')
      await message(guest, 'Voici la phrase 1 ').waitFor()
      await ada.goto(`${wica.url}/spending?bank=${id}`)
      await press(button(ada, 'Close the link'))
      await guest.getByText('What paid for this was taken away while it was written.').waitFor()
      const asked = wica.asked()
      expect(await guest.locator('body').innerText()).not.toContain('Voici la phrase 60')
      // What they made is still theirs to read, and nothing answers there.
      await guest.reload()
      await guest.getByText(/Nobody pays for your Wicamarades any more/u).waitFor()
      await message(guest, 'J’ai bien lu ton message').waitFor()
      expect(wica.asked()).toBe(asked)
      expect(await problems(guest)).toEqual([])
    }
    /* oxlint-enable no-await-in-loop */
  }
})

test('a Wicamarade is shared with a bank that pays for what the other asks', async () => {
  const bank = await wica.bank('ada', 'Invités', 2)
  const garden = await wica.agent('ada', 'Jardin')
  const ada = await as('ada', `/a/${garden}`)
  await ready(ada)
  await press(button(ada, 'Share'))
  const share = ada.getByRole('dialog', { name: 'Share Jardin' })
  await press(share.getByRole('button', { name: /Mina Haddad/u }))
  await press(share.getByRole('radio', { name: 'Invités' }))
  await share.getByText('$2.00 left in it').waitFor()
  expect(await problems(ada)).toEqual([])
  await press(share.getByRole('button', { name: /^Share with/u }))
  await ada.getByText('Mina is now in Jardin.').waitFor()

  const mina = await as('mina', `/a/${garden}`)
  await say(mina, 'Bonjour')
  await message(mina, 'J’ai bien lu ton message').waitFor()
  const page = await wica.people.ada.call<{ spenders: { person: string }[] }>(
    'GET',
    `/api/banks/${bank.id}`,
  )
  expect(page.spenders.map(({ person }) => person)).toEqual([wica.people.mina.id])
})
