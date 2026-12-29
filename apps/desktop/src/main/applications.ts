// The applications of this computer a person can choose for their agents, each named as what drives
// them knows it: by the program that shows its windows, or on macOS by its bundle identifier.

import { execFile } from 'node:child_process'
import { access, constants, open, readdir, readFile, realpath } from 'node:fs/promises'
import { delimiter, isAbsolute, join } from 'node:path'
import type { Application } from '../bridge.ts'

/** Programs that run others: allowing one would allow all that it can run. */
const RUNS_OTHERS =
  /^(electron|python|node|deno|bun|java|ruby|perl|php|wine|mono|dotnet|bash|dash|zsh|fish|sh|env|busybox|gjs|flatpak|snap|bwrap|xdg-open|gtk-launch|kioclient|sudo|pkexec)[\d.-]*$/

/** The program at `path`, or the one that a script there puts in its own place. */
async function programAt(path: string, through = 3): Promise<string | null> {
  const real = await realpath(path).catch(() => null)
  if (real === null || RUNS_OTHERS.test(real.slice(real.lastIndexOf('/') + 1))) return null
  const file = await open(real).catch(() => null)
  if (file === null) return null
  const start = Buffer.alloc(8192)
  const { bytesRead } = await file.read(start, 0, start.length, 0).finally(() => file.close())
  if (start.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return real
  const script = start.toString('utf8', 0, bytesRead)
  if (through === 0 || !/^#!.*\b(ba|da|z)?sh\b/.test(script)) return null
  const next = /^\s*exec\s+(?:-a\s+\S+\s+)?["']?(\/[^\s"'$]+)["']?(?=\s|$)/m.exec(script)?.[1]
  return next === undefined ? null : programAt(next, through - 1)
}

/** The program a command line starts, found as the shell finds it. */
async function programOf(command: string, path: string): Promise<string | null> {
  const [, quoted, bare] = /^\s*(?:"((?:[^"\\]|\\.)+)"|(\S+))/.exec(command) ?? []
  const name = quoted?.replaceAll(/\\(.)/g, '$1') ?? bare
  if (name === undefined) return null
  if (isAbsolute(name)) return programAt(name)
  for (const folder of path.split(delimiter)) {
    const at = join(folder, name)
    const runs = await access(at, constants.X_OK).then(
      () => true,
      () => false,
    )
    if (runs) return programAt(at)
  }
  return null
}

/** The keys of the entry itself in a desktop file, without those of its actions. */
function entryOf(text: string): ReadonlyMap<string, string> {
  const own = /^\[Desktop Entry\]\s*$([\s\S]*?)(?=^\[|$(?![\s\S]))/m.exec(text)?.[1] ?? ''
  return new Map(
    [...own.matchAll(/^([\w[\]@-]+)\s*=\s*(.*)$/gm)].map(([, k = '', v = '']) => [k, v]),
  )
}

/**
 * The applications of the menu of a Linux desktop whose windows belong to a program of their own;
 * `null` elsewhere, where the person picks the file of one.
 */
export async function installedApplications(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
  os: NodeJS.Platform = process.platform,
): Promise<readonly Application[] | null> {
  if (os !== 'linux') return null
  const folders = [
    env['XDG_DATA_HOME'] || join(home, '.local', 'share'),
    ...(env['XDG_DATA_DIRS'] || '/usr/local/share:/usr/share').split(':'),
  ].map((folder) => join(folder, 'applications'))
  const seen = new Set<string>()
  const found = new Map<string, string>()
  for (const folder of folders) {
    for (const name of (await readdir(folder).catch(() => [])).toSorted()) {
      // The first folder that has an entry decides for the others.
      if (!name.endsWith('.desktop') || seen.has(name)) continue
      seen.add(name)
      const entry = entryOf(await readFile(join(folder, name), 'utf8').catch(() => ''))
      const hidden = ['NoDisplay', 'Hidden', 'Terminal'].some((key) => entry.get(key) === 'true')
      if (hidden || entry.get('Type') !== 'Application') continue
      const id = await programOf(entry.get('Exec') ?? '', env['PATH'] ?? '')
      if (id !== null && !found.has(id)) found.set(id, entry.get('Name') ?? id)
    }
  }
  return [...found]
    .map(([id, name]) => ({ id, name }))
    .toSorted((a, b) => a.name.localeCompare(b.name))
}

/** The application whose file the person picked, or `null` when it is none. */
export async function applicationAt(
  path: string,
  os: NodeJS.Platform = process.platform,
): Promise<string | null> {
  if (os === 'win32') return /[.]exe$/i.test(path) ? path : null
  if (os !== 'darwin') return programAt(path)
  return new Promise((resolve) => {
    execFile(
      '/usr/bin/plutil',
      ['-extract', 'CFBundleIdentifier', 'raw', join(path, 'Contents', 'Info.plist')],
      (error, id) => resolve(error || id.trim() === '' ? null : id.trim()),
    )
  })
}
