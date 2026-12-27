// The program a person installs: `bun build --compile` makes one file that starts and prints its
// version and its help, with nothing else installed. The sources' entry runs as a program too.

import { expect, test } from 'bun:test'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { processScripts } from '@workers-intelligence-commons/wica-core/platform/scripts'
import { startScriptProcess } from '@workers-intelligence-commons/wica-core/scripts/process'
import { build, hostSystem } from '../scripts/build.ts'
import { VERSION } from '../src/config.ts'
import { SCRIPT_PROCESS } from '../src/scripts.ts'

/** The one place the version is set: the repository's package.json. */
const version = (
  (await Bun.file(new URL('../../../package.json', import.meta.url)).json()) as { version: string }
).version

test("the compiled wica of this computer's system starts and prints its version", async () => {
  const outdir = await mkdtemp(join(tmpdir(), 'wica-build-'))
  try {
    const [program] = await build({ systems: [hostSystem()], outdir, web: false })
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
    // It is its own program for the scripts of agents (ADR 0076), whose engine it carries.
    const scripts = processScripts({ start: () => startScriptProcess([program, SCRIPT_PROCESS]) })
    const ended = await scripts.run(
      { source: 'return (await tools.x({})) + 1', at: 0, remembered: 'null', exchanges: [] },
      async () => [{ ok: true, value: '2' }],
    )
    expect(ended).toEqual({ type: 'returned', value: '3' })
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
