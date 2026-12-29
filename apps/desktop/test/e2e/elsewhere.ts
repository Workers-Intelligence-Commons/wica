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
      check(
        (await screen.tray())?.some((it) => it.startsWith('Trying to reach')) === true,
        'its icon says so',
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
      app = await startApplication(screen, ['--hidden'])
      await eventually('Wica to see it back', async () => (await online()) === true, 40_000)
      check(app.open().length === 0, 'no window opened')
    })
    process.kill(app.pid, 'SIGTERM')
    await app.ended()
  } finally {
    await other.stop()
  }
}
