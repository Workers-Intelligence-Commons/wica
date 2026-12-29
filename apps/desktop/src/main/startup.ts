// Whether the application starts with the session of its person, without a window.

import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { app } from 'electron'
import { thisApplication } from './relay.ts'

/** The argument of a start without a window. */
export const HIDDEN = '--hidden'

/** An argument of a desktop entry, quoted as its specification says. */
const quoted = (argument: string) =>
  `"${argument.replaceAll('%', '%%').replaceAll(/["`$\\]/g, String.raw`\$&`)}"`

/** The desktop entry that starts `command` with the session. */
export const autostartEntry = (command: readonly string[]) =>
  [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Wica',
    'Icon=wica',
    `Exec=${command.map(quoted).join(' ')}`,
    'X-GNOME-Autostart-enabled=true',
    'NoDisplay=true',
    '',
  ].join('\n')

export async function setStartsWithComputer(on: boolean, home: string): Promise<void> {
  if (process.platform !== 'linux') {
    // From the sources it would be Electron itself that starts with the computer.
    if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN] })
    return
  }
  const config = process.env.XDG_CONFIG_HOME
  const folder = config && isAbsolute(config) ? config : join(home, '.config')
  const path = join(folder, 'autostart', 'wica.desktop')
  if (!on) return rm(path, { force: true })
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, autostartEntry([...thisApplication(), HIDDEN]))
}
