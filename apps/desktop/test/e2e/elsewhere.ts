// A Wica elsewhere, end to end in the built application: this computer becomes one of its machines,
// comes back after a cut, and answers its agents within its own settings alone.

import { mkdirSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { eventually, pressLast, type Running, startApplication } from './application.ts'
import { check, type Scenario, type Stage } from './check.ts'
import { otherWica, type OtherWica } from './other-wica.ts'

/** Chooses `other` in the application, signs in there and connects this computer to it. */
export async function joinOther(
  { screen, step, picture }: Stage,
  other: OtherWica,
  args: readonly string[] = [],
): Promise<Running> {
  const app = await startApplication(screen, args)
  await step('the person gives the address of another Wica, and signs in there', async () => {
    const choose = await app.page('choose')
    await choose.getByLabel('Address').fill(other.url)
    await pressLast(choose.getByRole('button', { name: 'Open this Wica' }))
    const wica = await app.wica()
    check(new URL(wica.url()).origin === other.url, 'the window shows it')
    await wica.goto(other.signIn)
    await wica.waitForSelector('text=Rosa', { timeout: 20_000 })
  })
  await step('they connect this computer, and accept its code in the window of Wica', async () => {
    check((await other.machines()).length === 0, 'it is no machine of that Wica before')
    await screen.chooseInTray('Settings of this computer')
    const settings = await app.page('settings')
    await settings.getByRole('button', { name: 'Connect this computer' }).click()
    const code = await settings.locator('code').first().innerText()
    const wica = await app.wica()
    const shown = wica.getByLabel('Code shown by the computer')
    await eventually('the same code', async () => (await shown.inputValue()) === code)
    await picture(wica, 'code')
    await wica.getByRole('button', { name: 'Approve this machine' }).click()
    await settings.waitForSelector(`text=under the name ${hostname()}`)
    await picture(settings, 'connected')
  })
  return app
}

export const elsewhere: Scenario = async (stage) => {
  const { screen, step, picture } = stage
  const other = await otherWica()
  try {
    let app = await joinOther(stage, other)
    const machine = hostname()
    const online = async () => (await other.machines()).find((it) => it.name === machine)?.online
    check((await online()) === true, 'the computer is there as a machine')

    await step('its notifications show here, and leave once they are seen elsewhere', async () => {
      const { client } = other
      await eventually('this computer among the devices', async () => {
        const read = await client.notificationSettings()
        return read.ok && read.value.targets.some((it) => it.channel === 'computer')
      })
      // A window in front shows what waits by itself: the person goes on without it.
      await (await app.wica()).close()
      const made = await client.createAgent({ name: 'Garden' })
      if (!made.ok) throw new Error(JSON.stringify(made))
      const { id, journal } = made.value
      const remind = async (note: string) => {
        const set = await client.setTimer(id, {
          note,
          at: new Date(Date.now() + 500).toISOString(),
        })
        if (!set.ok) throw new Error(JSON.stringify(set))
      }
      const garden = async () =>
        (await screen.notifications()).filter((it) => it.title.includes('Garden'))
      await remind('Water the plants')
      const [first] = await eventually(
        'the notification',
        async () => {
          const it = await garden()
          return it.length > 0 && it
        },
        40_000,
      )
      check(first?.title === 'Garden tells you something', JSON.stringify(first))
      const seen = await client.markSeen([
        { journal, upTo: await other.lengthOf(journal), alone: [] },
      ])
      check(seen.ok, JSON.stringify(seen))
      await eventually('it to leave', async () => (await garden()).length === 0)
      await remind('Cut the hedge')
      await eventually('another', async () => (await garden()).length > 0, 40_000)
      await screen.clickNotification('Garden tells you something')
      const wica = await app.wica()
      await eventually('the room of Garden', () => wica.url().includes(id))
      check((await garden()).length === 0, 'the one that was pressed left')
    })

    const folder = join(screen.home, 'papers')
    mkdirSync(folder)
    writeFileSync(join(folder, 'a.txt'), 'the words of the file')
    const read = () => other.calls('machines__read_file', { machine, path: join(folder, 'a.txt') })

    await step('a command asked from there is refused, though accepted there', async () => {
      const said = await other.calls('machines__run_command', { machine, command: 'id -un' })
      check(/does not allow this command/.test(said), said)
    })

    await step('a file is asked about here, and refused, then read once', async () => {
      const refused = read()
      const question = await app.page('question')
      await question.waitForSelector('text=a.txt')
      await picture(question, 'question')
      await pressLast(question.getByRole('button', { name: 'Refuse', exact: true }))
      check(/did not confirm/.test(await refused), await refused)
      const allowed = read()
      await pressLast((await app.page('question')).getByRole('button', { name: 'Allow this time' }))
      check((await allowed).includes('the words of the file'), await allowed)
    })

    await step('a question closed without an answer refuses', async () => {
      const asked = read()
      await (await app.page('question')).close()
      check(/did not confirm/.test(await asked), await asked)
    })

    await step('a folder the person opens here is read without a question', async () => {
      // The window of the system that picks a folder is outside the application: its answer is given.
      await app.electron.evaluate(({ dialog }, path) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
      }, folder)
      const settings = await app.page('settings')
      await settings.getByRole('button', { name: 'Folder to read' }).click()
      await settings.getByText(folder).waitFor()
      check((await read()).includes('the words of the file'), 'the file is read')
      const said = await other.calls('machines__write_file', {
        machine,
        path: join(folder, 'a.txt'),
        content: 'other words',
      })
      check(said.includes('read-only'), said)
    })

    await step('once the person lets them run commands here, the command runs', async () => {
      const settings = await app.page('settings')
      await settings.getByLabel('Let them run commands').click()
      const said = await eventually('the command to run', async () => {
        const it = await other.calls('machines__run_command', { machine, command: 'echo $((6*7))' })
        return it.includes('42') ? it : null
      })
      check(said.includes('42'), said)
      await settings.getByLabel('Let them run commands').click()
      await eventually('the command to be refused again', async () =>
        (await other.calls('machines__run_command', { machine, command: 'echo again' })).includes(
          'does not allow',
        ),
      )
    })

    await step('the computer comes back by itself after the network was cut', async () => {
      other.cut(true)
      await eventually('Wica to see it gone', async () => (await online()) === false, 40_000)
      await eventually('its icon to say so', async () =>
        (await screen.tray())?.some((it) => it.startsWith('Trying to reach')),
      )
      other.cut(false)
      await eventually('Wica to see it back', async () => (await online()) === true, 60_000)
    })

    await step('and after the application stopped and started without a window', async () => {
      await screen.chooseInTray('Quit Wica')
      const quit = await app.page('quit')
      await quit.waitForSelector('text=your Wicamarades will not reach it')
      await pressLast(quit.getByRole('button', { name: 'Quit', exact: true }))
      await app.ended()
      await eventually('Wica to see it gone', async () => (await online()) === false, 40_000)
      // A reminder rings there meanwhile.
      const made = await other.client.createAgent({ name: 'Bakery' })
      if (!made.ok) throw new Error(JSON.stringify(made))
      const at = new Date(Date.now() + 200).toISOString()
      await other.client.setTimer(made.value.id, { note: 'The oven', at })
      await eventually(
        'the reminder there',
        async () => {
          const waits = await other.client.waitingNotifications()
          return waits.ok && waits.value.waiting.length > 0
        },
        40_000,
      )
      app = await startApplication(screen, ['--hidden'])
      await eventually('Wica to see it back', async () => (await online()) === true, 40_000)
      check(app.open().length === 0, 'no window opened')
      const missed = await eventually('the word of what came meanwhile', async () =>
        (await screen.notifications()).find((it) => it.title !== 'Wica keeps running'),
      )
      check(missed.title === 'Something waits for you in Wica', JSON.stringify(missed))
    })
    process.kill(app.pid, 'SIGTERM')
    await app.ended()
  } finally {
    await other.stop()
  }
}
