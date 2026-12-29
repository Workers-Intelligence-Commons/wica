// Opens an address in the person's browser with the system's own opener.

import { spawn } from 'node:child_process'

const opener = (os: NodeJS.Platform): [string, string[]] =>
  os === 'darwin'
    ? ['open', []]
    : os === 'win32'
      ? ['cmd', ['/c', 'start', '""']]
      : ['xdg-open', []]

/** `false` when no opener could start, as on a server without a desktop. */
export function openBrowser(url: string, os: NodeJS.Platform = process.platform): Promise<boolean> {
  const [command, args] = opener(os)
  return new Promise((resolve) => {
    try {
      const child = spawn(command, [...args, url], { stdio: 'ignore', detached: true })
      child.once('error', () => resolve(false))
      child.once('spawn', () => {
        child.unref()
        resolve(true)
      })
    } catch {
      resolve(false)
    }
  })
}
