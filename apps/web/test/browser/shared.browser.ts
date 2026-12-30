// A Wicamarade two people talk to, in a real browser (ADR 0082): its owner reads who wrote each
// message and for whom it asks, in the story and in the room, and allows that call one time only.
//
//   bun test test/browser/shared.browser.ts   # in apps/web, after `bun run build`

import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, chromium, type Page } from 'playwright-core'
import { CALENDAR_URL } from '../../../../packages/core/test/connectors/apps-server.ts'
import type { DemoScript } from '../e2e/demo-model.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { atField, press } from './ready.ts'

setDefaultTimeout(60_000)
const PASSWORD = 'a boat of folded paper'
let browser: Browser
let home = ''
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-shared-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

let calls = 0
/** It writes a note whenever someone speaks to it. */
const script: DemoScript = (request) =>
  request.view.at(-1)?.kind === 'tool_result'
    ? [{ type: 'text', text: 'It is done.' }]
    : [
        {
          type: 'tool_call',
          callId: `note-${++calls}`,
          tool: 'write_note',
          input: { text: 'Call the plumber' },
        },
      ]

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })

for (const width of [360, 1280])
  test(`the owner reads whose words they answer for, at ${width} pixels`, async () => {
    const wica = await startDemoWica('accounts', 0, { delayMs: 1, script })
    const contexts = [await browser.newContext({ viewport: { width, height: 860 } })]
    contexts.push(await browser.newContext())
    try {
      const [ada, bob] = await Promise.all(
        ['Ada', 'Bob'].map(async (name, i) => {
          const { request } = contexts[i]!
          const call = async (method: string, path: string, data: object = {}) => {
            const answer = await request.fetch(`${wica.url}${path}`, {
              method,
              data,
              headers: { origin: wica.url },
            })
            if (!answer.ok()) throw new Error(`${path}: ${await answer.text()}`)
            return (await answer.json().catch(() => ({}))) as { id: string }
          }
          const email = `${name.toLowerCase()}@example.org`
          await wica.auth.signUp.invite({ email, invitedBy: null, invitedAt: new Date() })
          await call('POST', '/auth/wica/password/create', { name, email, password: PASSWORD })
          await call('POST', '/api/me/setup')
          const me = await request.get(`${wica.url}/api/me`)
          return { call, id: ((await me.json()) as { id: string }).id }
        }),
      )
      if (!ada || !bob) throw new Error('nobody came in')
      await wica.orgs.setInstanceAdmin(ada.id, true)
      const connector = { name: 'agenda', url: CALENDAR_URL }
      const { id: agenda } = await ada.call('POST', '/api/connectors', connector)
      const { id } = await ada.call('POST', '/api/agents', { name: 'Garden' })
      await ada.call('PUT', `/api/agents/${id}/grants`, { connectors: [agenda] })
      const access = { with: { kind: 'person', id: bob.id }, level: 'use' }
      await ada.call('PUT', `/api/access/agent/${id}`, access)
      // They are no contacts yet: Bob accepts Ada's request, and what it promised is his.
      const asks = await contexts[1]!.request.get(`${wica.url}/api/contacts`)
      const [{ username }] = ((await asks.json()) as { asks: [{ username: string }] }).asks
      await bob.call('POST', `/api/contacts/${username}/accept`)
      await wica.permissions.set({ kind: 'person', personId: ada.id }, {}, 'ask')
      const parts = [{ type: 'text', text: 'Note it, please.' }]
      await bob.call('POST', `/api/conversations/${id}/messages`, { parts })

      const page = await contexts[0]!.newPage()
      page.setDefaultTimeout(15_000)
      await page.goto(wica.url)
      await page.getByText('1 story for you').waitFor()
      await press(button(page, 'Open it'))
      const story = page.getByRole('dialog')
      await story.getByText('Garden asks you, for Bob').waitFor()
      await story.getByRole('button', { name: 'Allow once', exact: true }).waitFor()
      expect(await story.getByRole('button', { name: 'Always allow' }).count()).toBe(0)
      expect(await story.getByRole('button', { name: 'Always refuse' }).count()).toBe(1)

      await page.goto(`${wica.url}/a/${id}`)
      await page.getByText('Bob', { exact: true }).first().waitFor()
      expect(await page.getByText(/Another Wicamarade/u).count()).toBe(0)
      await page.getByText('Garden asks you, for Bob').waitFor()
      await press(page.getByRole('button', { name: 'Allow once', exact: true }))
      await page.getByText('It is done.').waitFor()

      // Bob reads which model answers, and only Ada chooses it.
      const his = await contexts[1]!.newPage()
      his.setDefaultTimeout(15_000)
      await his.setViewportSize({ width, height: 860 })
      await his.goto(`${wica.url}/a/${id}`)
      await atField(his)
      await atField(page)
      const said = his.getByRole('note', { name: /Only those who manage it change its model/u })
      await said.waitFor()
      expect((await said.innerText()).trim()).not.toBe('')
      await said.focus()
      expect(await his.getByRole('button', { name: /Change the model/u }).count()).toBe(0)
      expect(await page.getByRole('button', { name: /Change the model/u }).count()).toBe(1)
      if (process.env['WICA_SHOTS'])
        await his.screenshot({ path: `${process.env['WICA_SHOTS']}/bob-${width}.png` })
      await his.getByRole('textbox', { name: /./u }).last().fill('Thank you.')
      await his.keyboard.press('Enter')
      await page.getByText('Thank you.').waitFor()
      await press(page.getByRole('button', { name: 'Allow once', exact: true }))
      await page.getByText('It is done.').nth(1).waitFor()

      // What Ada asks for herself is hers to allow for good.
      await ada.call('POST', `/api/conversations/${id}/messages`, { parts })
      await page.getByText('Garden asks you', { exact: true }).waitFor()
      await page.getByRole('button', { name: 'Always allow' }).waitFor()
    } finally {
      await Promise.all(contexts.map((context) => context.close()))
      await wica.stop()
    }
  })
