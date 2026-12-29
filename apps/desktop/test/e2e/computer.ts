// "Use this computer" (ADR 0095), with the program the application carries and two applications on
// the screen: what a Wicamarade reaches in each position, and what stops when the person says No.

import { cpSync } from 'node:fs'
import { join } from 'node:path'
import { hostname } from 'node:os'
import { eventually, type Running } from './application.ts'
import { check, type Scenario } from './check.ts'
import { joinOther } from './elsewhere.ts'
import { otherWica } from './other-wica.ts'

const PYTHON = '/usr/bin/python3'
const WINDOW = join(import.meta.dir, 'window.py')

const running = (name: string) =>
  Bun.spawnSync(['pgrep', '-f', `[/]computer/${name} mcp`])
    .stdout.toString()
    .split('\n')
    .filter(Boolean)
    .map(Number)

export const computer: Scenario = async (stage) => {
  const { screen, step, picture } = stage
  const other = await otherWica()
  const others: Bun.Subprocess[] = []
  let app: Running | null = null
  try {
    app = await joinOther(stage, other, ['--force-renderer-accessibility'])
    const { page } = app
    const machine = hostname()
    const kept = join(screen.home, 'kept.txt')
    // The same small application twice, as two programs.
    const notes = join(screen.home, 'notes')
    const bank = join(screen.home, 'bank')
    for (const it of [notes, bank])
      cpSync(Bun.which('python3', { PATH: '/usr/bin' }) ?? PYTHON, it, { dereference: true })
    await screen.accessible()
    for (const [title, program] of [
      ['Notes', notes],
      ['Bank', bank],
    ] as const)
      others.push(
        Bun.spawn([program, WINDOW, title, kept], {
          env: { ...screen.env, PYTHONHOME: '/usr' },
          stdout: 'ignore',
          stderr: 'inherit',
        }),
      )
    const words = () =>
      Bun.file(kept)
        .text()
        .catch(() => '')
    const use = (tool: string, input: Readonly<Record<string, unknown>>) =>
      other.calls('machines__call_machine_tool', {
        machine,
        tool: `computer__${tool}`,
        arguments: input,
      })
    /** Selects the window of this title, writes in its field and presses its button. */
    const writeIn = async (title: string, text: string): Promise<string> => {
      const listed = await eventually('the windows', async () => {
        const it = await use('apps', {})
        return it.includes('Notes') && it.includes('Bank') ? it : null
      })
      const pid = Number(new RegExp(`"pid":(\\d+),"title":"${title}"`).exec(listed)?.[1])
      await use('apps', { select: pid })
      const seen = await use('computer', {})
      const view = Number(/Current view (\d+)/.exec(seen)?.[1] ?? 1)
      return `${seen} ${await use('computer', {
        view,
        actions: [{ set: { row: 0, value: text } }, { click: { name: 'Keep' } }],
      })}`
    }
    const settings = await page('settings')
    const choose = (label: string) => settings.getByLabel(label).click()

    await step('at first a Wicamarade uses nothing here', async () => {
      check(await settings.getByLabel('No', { exact: true }).isChecked(), 'the setting is No')
      const said = await use('apps', {})
      check(said.includes('has not turned it on'), said)
      check(running('cua-driver').length === 0, 'nothing runs for it')
    })

    await step('with one application chosen, it writes in it and not in the other', async () => {
      await choose('Only these applications')
      await settings.waitForSelector('text=Choose at least one')
      check(
        (await use('apps', {})).includes('chosen no application'),
        'an empty list opens nothing',
      )
      // The list holds what the menu of the system shows; these two are not in it.
      await app?.electron.evaluate(({ app: it }) => it.getName())
      await Bun.write(
        join(screen.home, '.local/share/applications/notes.desktop'),
        `[Desktop Entry]\nType=Application\nName=My notes\nExec=${notes} %U\n`,
      )
      await settings.close()
      await screen.chooseInTray('Settings of this computer')
      const again = await page('settings')
      await again.getByRole('button', { name: /^Add an application/ }).click()
      await again.getByRole('option', { name: 'My notes' }).click()
      await again.getByRole('button', { name: 'Remove My notes' }).waitFor()
      await picture(again, 'one-application')
      const refused = await writeIn('Bank', 'taken')
      check(refused.includes('outside the capability manifest'), refused)
      const written = await writeIn('Notes', 'milk')
      check((await words()) === 'Notes:milk\n', `only it holds words: ${await words()} ${written}`)
      const launched = await use('apps', { launch: bank })
      check(launched.includes('outside the capability manifest'), launched)
    })

    await step('with all of them, it writes in both, and never reaches Wica', async () => {
      const again = await page('settings')
      await again.getByLabel('All of them, without asking me').click()
      await eventually('the other window to be written in', async () => {
        if ((await words()).includes('Bank:')) return true
        await writeIn('Bank', 'rent')
        return (await words()).includes('Bank:rent')
      })
      const listed = await use('apps', {})
      await use('apps', { select: app?.pid })
      const seen = await use('computer', {})
      check(listed.includes('Wica'), 'its windows are there')
      check(seen.includes('denied by policy'), `they stay out of reach: ${seen}`)
    })

    await step('it measures nothing', async () => {
      const [pid = 0] = running('cua-driver')
      const env = await Bun.file(`/proc/${pid}/environ`).text()
      check(env.includes('CUA_DRIVER_RS_TELEMETRY_ENABLED=false'), 'the program was told so')
      const program = await Bun.file(`/proc/${pid}/cmdline`).text()
      const status = Bun.spawnSync(
        [program.split('\0')[0] ?? '', 'telemetry', 'status', '--json'],
        {
          env: Object.fromEntries(
            env
              .split('\0')
              .flatMap((it) => (it.includes('=') ? [it.split(/=(.*)/s).slice(0, 2)] : [])),
          ) as Record<string, string>,
        },
      ).stdout.toString()
      check(JSON.parse(status).enabled === false, status)
    })

    await step('on No it stops at once, and nothing answers any more', async () => {
      const again = await page('settings')
      check(running('cua-driver').length === 1, 'it ran')
      await again.getByLabel('No', { exact: true }).click()
      await eventually('it to stop', () => running('cua-driver').length === 0, 5000)
      const said = await use('apps', {})
      check(said.includes('has not turned it on'), said)
      check(running('cua-driver').length === 0, 'it does not start again')
    })
    process.kill(app.pid, 'SIGTERM')
    await app.ended()
  } finally {
    for (const it of others) it.kill()
    await other.stop()
  }
}
