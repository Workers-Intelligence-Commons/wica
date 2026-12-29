// The Wica on this computer, end to end in the built application: chosen on the first page, it
// answers, outlives its window and its own crash, and does what was missed while it was stopped.

import { join } from 'node:path'
import { desktopPaths } from '../../src/paths.ts'
import { eventually, localClient, pressLast, runs, startApplication } from './application.ts'
import { check, type Scenario } from './check.ts'
import type { Page } from 'playwright-core'

const said = (page: Page) => page.locator('body').innerText()

export const here: Scenario = async ({ screen, step, picture }) => {
  let app = await startApplication(screen)
  const choose = await app.page('choose')
  await step('the first page offers three places', async () => {
    await choose.waitForSelector('text=Wica online')
    const words = await said(choose)
    for (const it of ['Wica online', 'On this computer', 'Another Wica', 'Address'])
      check(words.includes(it), `the page says ${it}`)
    await picture(choose, 'choose')
  })

  await step('an address where no Wica is says so, and nothing is chosen', async () => {
    await choose.getByLabel('Address').fill('127.0.0.1:9')
    await choose.getByRole('button', { name: 'Open this Wica' }).click()
    await choose.waitForSelector('text=Nothing answers at this address')
    check(app.open().length === 1, 'no other window opened')
  })

  await step('the Wica on this computer opens signed in, and a Wicamarade answers', async () => {
    await choose.getByRole('button', { name: 'Use this computer' }).click()
    const wica = await app.wica()
    await wica.getByText('Skip setup').click({ timeout: 20_000 })
    await wica.locator('textarea').first().fill('Hello from the application')
    await wica.locator('textarea').first().press('Enter')
    await wica.waitForSelector('text=try Wica before you connect a provider', { timeout: 20_000 })
    await picture(wica, 'answer')
    const processes = await app.electron.evaluate(({ app: it }) =>
      it.getAppMetrics().map(({ type, name }) => `${type} ${name ?? ''}`),
    )
    check(
      processes.some((it) => it.startsWith('Utility') && it.includes('Wica')),
      `the server has a process of its own among ${processes.join(', ')}`,
    )
  })

  await step('the window closed while a reply is written loses none of it', async () => {
    const wica = await app.wica()
    await wica.locator('textarea').first().fill('And again')
    await wica.locator('textarea').first().press('Enter')
    // The second reply of the Test provider, before its last words.
    await wica.waitForSelector('text=The Test provider gives', { timeout: 20_000 })
    const partial = await said(wica)
    await wica.close()
    check(!partial.includes('to talk to a real one'), 'the reply was not whole at that moment')
    check(app.open().length === 0, 'no window is left')
    check(runs(app.pid), 'the application still runs')
    const told = await eventually('the word that Wica goes on', async () =>
      (await screen.notifications()).find((it) => it.title === 'Wica keeps running'),
    )
    check(told.body.includes('near the clock'), 'it says where to find it')
    await screen.clickTray()
    const again = await app.wica()
    // The window opens on the hall: the conversation is one click away.
    await eventually('the whole reply', async () => {
      if ((await said(again)).includes('to talk to a real one')) return true
      await again.getByText('Hello from the application').first().click({ timeout: 1000 })
      return null
    })
  })

  await step('opening the application again shows the window of the one that runs', async () => {
    await (await app.wica()).close()
    const second = Bun.spawn(app.electron.process().spawnargs, {
      env: { ...screen.env, WICA_KEYCHAIN: 'file' },
      stdout: 'ignore',
      stderr: 'ignore',
    })
    check((await second.exited) === 0, 'the second one ends by itself')
    await app.wica()
  })

  await step('its server killed starts again by itself, at the same address', async () => {
    const before = await localClient(screen)
    process.kill(before.pid, 'SIGKILL')
    const after = await eventually('another server', async () => {
      const now = await localClient(screen)
      return now.pid === before.pid ? null : now
    })
    check(after.url === before.url, 'the address is the same')
    const wica = await app.wica()
    await eventually('an answer in the window that stayed', async () => {
      const talk = await after.client.listAgents()
      return talk.ok
    })
    await wica.goto(`${after.url}/`)
    await wica.locator('textarea').first().fill('Are you back?')
    await wica.locator('textarea').first().press('Enter')
    await wica.waitForSelector('text=try Wica before you connect a provider', { timeout: 20_000 })
  })

  let agent = ''
  let due = 0
  await step('Quit says what stops, and Keep it running changes nothing', async () => {
    const { client } = await localClient(screen)
    const made = await client.createAgent({ name: 'Rosa' })
    if (!made.ok) throw new Error(JSON.stringify(made))
    agent = made.value.id
    due = Date.now() + 8000
    const set = await client.setTimer(agent, {
      note: 'Water the plants',
      at: new Date(due).toISOString(),
    })
    if (!set.ok) throw new Error(JSON.stringify(set))
    await screen.chooseInTray('Quit Wica')
    const quit = await app.page('quit')
    await quit.waitForSelector('text=Your reminders will not ring any more')
    await picture(quit, 'quit')
    await pressLast(quit.getByRole('button', { name: 'Keep it running' }))
    await eventually('the question to close', () => !app.open().some((it) => it.includes('/quit')))
    check(runs(app.pid), 'it still runs')
  })

  await step('Quit stops everything', async () => {
    const { pid } = await localClient(screen)
    await screen.chooseInTray('Quit Wica')
    const quit = await app.page('quit')
    await pressLast(quit.getByRole('button', { name: 'Quit', exact: true }))
    await app.ended()
    check(Date.now() < due, 'before the reminder was due')
    check(!runs(pid), 'the server is gone')
    check((await screen.tray()) === null, 'the icon is gone')
  })

  await step('it starts with the computer without a window, and does what was missed', async () => {
    const entry = await Bun.file(join(screen.home, '.config/autostart/wica.desktop')).text()
    check(/^Exec=.*--hidden/m.test(entry), `the session starts it hidden: ${entry}`)
    await Bun.sleep(Math.max(0, due + 1000 - Date.now()))
    app = await startApplication(screen, ['--hidden'])
    await eventually('the icon', async () => (await screen.tray()) !== null)
    const { client } = await localClient(screen)
    await eventually('the reminder caught up', async () => {
      const timers = await client.timers(agent)
      return timers.ok && !JSON.stringify(timers.value).includes('"nextAt"')
    })
    check(app.open().length === 0, 'no window opened')
    await screen.clickTray()
    const wica = await app.wica()
    await wica.waitForSelector('text=1 story for you')
    await picture(wica, 'missed')
  })

  await step('the settings show, and the person chooses another place', async () => {
    await screen.chooseInTray('Settings of this computer')
    const settings = await app.page('settings')
    await settings.waitForSelector('text=Use this computer')
    await picture(settings, 'settings')
    await settings.getByRole('button', { name: 'Choose another Wica' }).click()
    const again = await app.page('choose')
    await again.waitForSelector('text=Keep the present one')
  })

  await step('turned off, it no longer starts with the computer', async () => {
    const settings = await app.page('settings')
    await settings.getByLabel('Start with the computer').click()
    const entry = join(screen.home, '.config/autostart/wica.desktop')
    await eventually('the entry to go', async () => !(await Bun.file(entry).exists()))
  })

  const log = await Bun.file(desktopPaths({}, screen.home).log).text()
  check(!log.includes('Hello from the application'), 'the log holds no word of a conversation')
  process.kill(app.pid, 'SIGTERM')
  await app.ended()
}
