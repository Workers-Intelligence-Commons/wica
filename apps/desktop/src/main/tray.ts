// The icon near the clock. Where the system shows none, opening the application again does what a
// click on it does.

import { Menu, nativeImage, Tray } from 'electron'
import { say as words } from '../language.ts'

export type TrayIcon = {
  /** Shows `status`, one line, at the top of its menu. */
  readonly say: (status: string) => void
}

export function trayIcon(options: {
  readonly icon: string
  readonly open: () => void
  readonly settings: () => void
  readonly quit: () => void
}): TrayIcon {
  const side = process.platform === 'darwin' ? 18 : 32
  const tray = new Tray(
    nativeImage.createFromPath(options.icon).resize({ width: side, height: side }),
  )
  tray.on('click', options.open)
  let said = ''
  const say = (status: string) => {
    if (status === said) return
    said = status
    tray.setToolTip(words('desktop', 'tip', { status }))
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: status, enabled: false },
        { type: 'separator' },
        { label: words('desktop', 'openWica'), click: options.open },
        { label: words('desktop', 'settings'), click: options.settings },
        { type: 'separator' },
        { label: words('desktop', 'quitTitle'), click: options.quit },
      ]),
    )
  }
  return { say }
}
