// The icon near the clock. Where the system shows none, opening the application again does what a
// click on it does.

import { Menu, nativeImage, Tray } from 'electron'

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
    tray.setToolTip(`Wica: ${status}`)
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: status, enabled: false },
        { type: 'separator' },
        { label: 'Open Wica', click: options.open },
        { label: 'Settings of this computer', click: options.settings },
        { type: 'separator' },
        { label: 'Quit Wica', click: options.quit },
      ]),
    )
  }
  return { say }
}
