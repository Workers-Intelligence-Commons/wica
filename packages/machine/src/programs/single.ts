// One copy of a long-running command at a time: the first copy writes its process id in a file,
// and a second copy that finds the file of a running process refuses to start. The file of a
// process that died is taken over.

import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { uptime } from 'node:os'
import { dirname } from 'node:path'

/** Whether the person's process `pid` runs. */
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // The process exists, but belongs to someone else.
    return (error as { code?: string }).code === 'EPERM'
  }
}

/** The files this process holds. */
const claimed = new Set<string>()

/** The running process that holds `path`, or `null`. */
export async function runningPid(path: string): Promise<number | null> {
  try {
    const pid = Number((await readFile(path, 'utf8')).trim())
    // A computer that started again gives the numbers of its processes anew.
    const written = (await stat(path)).mtimeMs
    if (written < Date.now() - uptime() * 1000) return null
    // A container that starts again may give this process the number of the one before it.
    if (pid === process.pid) return claimed.has(path) ? pid : null
    return Number.isInteger(pid) && pid > 0 && alive(pid) ? pid : null
  } catch {
    return null
  }
}

export type Claim =
  | { readonly ok: true; readonly release: () => Promise<void> }
  | { readonly ok: false; readonly pid: number }

/** Claims `path` for this process, or names the running process that holds it. */
export async function claimPidFile(path: string): Promise<Claim> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await writeFile(path, `${process.pid}\n`, { flag: 'wx', mode: 0o600 })
      claimed.add(path)
      return {
        ok: true,
        release: async () => {
          claimed.delete(path)
          const held = await readFile(path, 'utf8').catch(() => '')
          if (Number(held.trim()) === process.pid) await rm(path, { force: true })
        },
      }
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') throw error
    }
    const held = await runningPid(path)
    if (held !== null) return { ok: false, pid: held }
    // The process that wrote the file is gone: its claim goes with it.
    await rm(path, { force: true })
  }
  throw new Error(`could not claim ${path}`)
}
