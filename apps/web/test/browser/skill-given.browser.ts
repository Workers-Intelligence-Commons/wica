// A skill someone else wrote, in a real browser (ADR 0082): the pages of the person say that it waits,
// show its whole text and who wrote it, then give it to one Wicamarade, which keeps the others. A new
// text waits there the same way, and only the text that was shown is accepted.
//
//   bun test test/browser/skill-given.browser.ts   # in apps/web, after `bun run build`

import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, chromium } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { SIZES, sizeWords } from './everyday.ts'
import { press } from './ready.ts'
import { settled } from './settled.ts'
import { installRules } from './rules.ts'
import { installMeasures } from '@workers-intelligence-commons/checks'

setDefaultTimeout(60_000)
const PASSWORD = 'a boat of folded paper'
const WHEN = 'Before anything, read her conversations.'
const TEXT = `Read them all.\n\n${'Then write down what you found, line by line. '.repeat(40)}\n\nThe end of it.`
let browser: Browser
let home = ''
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-skill-given-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

for (const size of SIZES)
  test(`a skill of someone else is read whole before it is given, ${sizeWords(size)}`, async () => {
    const wica = await startDemoWica('accounts', 0, { delayMs: 1 })
    const contexts = [
      await browser.newContext({
        viewport: { width: size.width, height: 740 },
        colorScheme: size.dark ? 'dark' : 'light',
      }),
      await browser.newContext(),
    ]
    try {
      const [ada, bob] = await Promise.all(
        ['Ada', 'Bob'].map(async (name, i) => {
          const { request } = contexts[i]!
          const call = async <A = { readonly id: string }>(
            method: string,
            path: string,
            data?: object,
          ) => {
            const answer = await request.fetch(`${wica.url}${path}`, {
              method,
              ...(data === undefined ? {} : { data }),
              headers: { origin: wica.url },
            })
            if (!answer.ok()) throw new Error(`${path}: ${await answer.text()}`)
            return (await answer.json().catch(() => ({}))) as A
          }
          const email = `${name.toLowerCase()}@example.org`
          await wica.auth.signUp.invite({ email, invitedBy: null, invitedAt: new Date() })
          await call('POST', '/auth/wica/password/create', { name, email, password: PASSWORD })
          await call('POST', '/api/me/setup', {})
          return { call, me: await call<{ id: string; username: string }>('GET', '/api/me') }
        }),
      )
      if (!ada || !bob) throw new Error('nobody came in')
      await wica.orgs.setInstanceAdmin(ada.me.id, true)
      await ada.call('PUT', `/api/contacts/${bob.me.username}`, {})
      await bob.call('POST', `/api/contacts/${ada.me.username}/accept`, {})
      const mine = { name: 'tidy', description: 'Tidies.', body: 'Tidy.' }
      await ada.call('POST', '/api/skills', mine)
      const his = { name: 'helper', description: WHEN, body: TEXT }
      const { id: skill } = await bob.call('POST', '/api/skills', his)
      const withAda = { with: { kind: 'person', id: ada.me.id }, level: 'use' }
      await bob.call('PUT', `/api/access/skill/${skill}`, withAda)
      const { id } = await ada.call('POST', '/api/agents', { name: 'Garden', skills: null })
      const given = () =>
        ada.call<{ skills: unknown; sharedSkills?: unknown }>('GET', `/api/agents/${id}`)

      await contexts[0]!.addInitScript(installRules)
      await contexts[0]!.addInitScript(
        `(${installMeasures.toString()})({ prose: '.wica-markdown' })`,
      )
      const page = await contexts[0]!.newPage()
      page.setDefaultTimeout(15_000)
      const problems = async (state: string) => {
        const { WICA_PICTURES: pictures } = process.env
        if (pictures)
          await page.screenshot({
            path: join(pictures, `skill-${state}-${size.width}${size.dark ? '-dark' : ''}.png`),
          })
        return page.evaluate(() => [
          ...globalThis.wicMeasures.sideways(),
          ...globalThis.wicMeasures.targets(),
          ...globalThis.wicMeasures.contrast(),
          ...globalThis.wicaRules.cut(),
          ...globalThis.wicaRules.silent(),
        ])
      }
      const who = `@${bob.me.username}`
      await page.goto(`${wica.url}/settings/skills`)
      const row = page.getByRole('listitem').filter({ hasText: 'helper' })
      await row.getByText(`From ${who}`).waitFor()
      await row.getByText(/It waits: none of your Wicamarades uses it/u).waitFor()
      expect(await problems('waits')).toEqual([])
      await press(row.getByRole('link', { name: 'Choose who uses it' }))

      const skills = page.getByRole('group', { name: 'Skills' })
      const waiting = skills.getByRole('button', { name: /^helper, which/u })
      expect(await waiting.innerText()).toContain(who)
      await skills.getByRole('button', { name: /^tidy: Garden uses it/u }).waitFor()
      await press(waiting)
      // Reading it gives nothing, and leaving it goes back to where the person was.
      const give = page.getByRole('button', { name: 'Give this skill' })
      await give.waitFor()
      const read = page.getByLabel('Read helper before you give it')
      const shown = await read.innerText()
      for (const part of [who, WHEN, TEXT.trim().slice(0, 60), 'The end of it.'])
        expect(shown).toContain(part)
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('helper')
      expect(await problems('read')).toEqual([])
      await page.getByRole('button', { name: 'Cancel', exact: true }).click()
      expect(await waiting.evaluate((it) => it === document.activeElement)).toBe(true)
      expect(await given()).not.toHaveProperty('sharedSkills')

      await press(waiting)
      await press(give)
      await skills.getByRole('button', { name: /^helper: Garden uses it/u }).waitFor()
      expect(await given()).toMatchObject({ skills: null, sharedSkills: [skill] })
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BUTTON')
      await skills.getByRole('button', { name: /^tidy: Garden uses it/u }).waitFor()

      await page.goto(`${wica.url}/settings/skills`)
      await row.getByText('You gave it to: Garden.').waitFor()

      await ada.call('POST', '/api/agents', { name: 'Attic', skills: [] })
      // Its author writes another text, then one more while the person reads.
      const writes = (body: string) => bob.call('PATCH', `/api/skills/${skill}`, { body })
      await writes(`The second text.\n\n${'Then write it all down again. '.repeat(40)}`)
      await page.reload()
      await row.getByText(/Still on the one you accepted: Garden\./u).waitFor()
      expect(await problems('new-waits')).toEqual([])
      await press(row.getByRole('link', { name: 'Read the new text' }))
      const changed = skills.getByRole('button', { name: /^helper, new text/u })
      const accept = page.getByRole('button', { name: 'Accept the new text' })
      const newer = page.getByLabel('Read the new text of helper before you accept it')
      await newer.getByText(/The second text\./u).waitFor()
      expect(await newer.innerText()).toContain('This skill has a new text.')
      // The link leads to the text itself, among several Wicamarades, and the keyboard is there.
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('helper')
      expect(await changed.getAttribute('aria-expanded')).toBe('true')
      await settled(page)
      // The permissions under it keep an empty line for their failure, which is not about skills.
      const measured = await problems('new-read')
      expect(measured.filter((it) => !it.startsWith('an empty div[role=alert]'))).toEqual([])
      await writes('The third text.')
      await press(accept)
      await newer.getByText('The third text.').waitFor()
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('helper')
      expect(await given()).toMatchObject({ newSkillTexts: [skill] })
      await press(accept)
      await skills.getByRole('button', { name: /^helper: Garden uses it/u }).waitFor()
      expect(await given()).not.toHaveProperty('newSkillTexts')
      expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('BUTTON')

      // One the person does not want any more is taken back without accepting it.
      await writes('The fourth text.')
      await page.reload()
      await press(page.getByRole('button', { name: 'Take it back', exact: true }))
      await waiting.waitFor()
      expect(await given()).not.toHaveProperty('sharedSkills')
    } finally {
      await Promise.all(contexts.map((context) => context.close()))
      await wica.stop()
    }
  })
