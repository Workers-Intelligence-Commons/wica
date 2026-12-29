// The program a person installs: `bun build --compile` makes one file that starts and prints its
// version and its help, with nothing else installed. The sources' entry runs as a program too.

import { expect, test } from 'bun:test'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, hostSystem } from '../scripts/build.ts'
import { VERSION } from '../src/config.ts'

/** The one place the version is set: the repository's package.json. */
const version = (
  (await Bun.file(new URL('../../../package.json', import.meta.url)).json()) as { version: string }
).version

test("the compiled wica of this computer's system starts and prints its version", async () => {
  const outdir = await mkdtemp(join(tmpdir(), 'wica-build-'))
  try {
    const [program] = await build({ systems: [hostSystem()], outdir })
    if (program === undefined) throw new Error('nothing was built')
    // Run with an empty environment and from another folder: the program needs nothing around it.
    const run = (args: string[]) =>
      Bun.spawnSync([program, ...args], { cwd: outdir, env: {}, stdout: 'pipe', stderr: 'pipe' })
    const printed = run(['--version'])
    expect(printed.exitCode).toBe(0)
    expect(printed.stdout.toString()).toBe(`wica ${version}\n`)
    const help = run(['help'])
    expect(help.exitCode).toBe(0)
    expect(help.stdout.toString()).toStartWith('Usage: wica [command] [options]')
    // The screens need a terminal, and the library they draw with loads from the program itself.
    const drawn: string[] = []
    const terminal = new Bun.Terminal({
      cols: 90,
      rows: 30,
      data: (_, bytes) => void drawn.push(new TextDecoder().decode(bytes)),
    })
    const child = Bun.spawn([program], {
      cwd: outdir,
      env: { HOME: outdir, TERM: 'xterm-256color', WICA_KEYCHAIN: 'file', PATH: '/nonexistent' },
      terminal,
    })
    for (let i = 0; i < 500 && !drawn.join('').includes('address of your Wica'); i++)
      await Bun.sleep(20)
    expect(drawn.join('')).toContain('address of your Wica')
    terminal.write('\u0003')
    expect(await child.exited).toBe(0)
    terminal.close()
  } finally {
    await rm(outdir, { recursive: true, force: true })
  }
}, 60_000)

test("the sources print the repository's version too", () => {
  expect(VERSION).toBe(version)
})

test('the entry of the sources is executable, for a link to it on the PATH', async () => {
  const { mode } = await stat(new URL('../src/main.ts', import.meta.url))
  expect(mode & 0o111).toBe(0o111)
})
