import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'

/** The processes started by `pid`. */
const startedBy = (pid: number) =>
  Bun.spawnSync(['pgrep', '-P', String(pid)])
    .stdout.toString()
    .split('\n')
    .filter((line) => line !== '')
    .map(Number)

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test.skipIf(process.platform === 'win32')(
  'the server of a run that is killed at once ends with it',
  async () => {
    const run = Bun.spawn(['bun', fileURLToPath(new URL('./miniflare-host.ts', import.meta.url))], {
      stdout: 'pipe',
      stderr: 'inherit',
    })
    await run.stdout.getReader().read()
    const servers = startedBy(run.pid)
    expect(servers).toHaveLength(1)
    run.kill('SIGKILL')
    await run.exited
    for (let look = 0; look < 100 && servers.some(alive); look++) await Bun.sleep(50)
    const left = servers.filter(alive)
    for (const pid of left) process.kill(pid, 'SIGKILL')
    expect(left).toEqual([])
  },
  15_000,
)
