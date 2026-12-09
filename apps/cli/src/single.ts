// One copy of a long-running command at a time: the first copy writes its process id in a file,
// and a second copy that finds the file of a running process refuses to start. The file of a
// process that died is taken over.

import { readFile, rm, writeFile, mkdir } from 'node:fs/promises'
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

export type Claim =
  | { readonly ok: true; readonly release: () => Promise<void> }
  | { readonly ok: false; readonly pid: number }

/** Claims `path` for this process, or names the running process that holds it. */
export async function claimPidFile(path: string, pid = process.pid): Promise<Claim> {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await writeFile(path, `${pid}\n`, { flag: 'wx', mode: 0o600 })
      return {
        ok: true,
        release: async () => {
          const held = await readFile(path, 'utf8').catch(() => '')
          if (Number(held.trim()) === pid) await rm(path, { force: true })
        },
      }
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') throw error
    }
    const held = Number((await readFile(path, 'utf8').catch(() => '')).trim())
    if (Number.isInteger(held) && held > 0 && alive(held)) return { ok: false, pid: held }
    // The process that wrote the file is gone: its claim goes with it.
    await rm(path, { force: true })
  }
  throw new Error(`could not claim ${path}`)
}
