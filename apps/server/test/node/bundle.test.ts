// The bundle the Docker image and Fly.io run: it loads every module of the Node entry and stops at
// its first missing setting. The program beside it runs the scripts of agents.

import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { processScripts } from '@workers-intelligence-commons/wica-core/platform/scripts'
import { startScriptProcess } from '@workers-intelligence-commons/wica-core/scripts/process'
import { onNode } from '../../src/node/scripts.ts'

test('the built bundle loads every module, stops at its first missing setting, and runs a script apart', async () => {
  const folder = fileURLToPath(new URL('../..', import.meta.url))
  const out = await mkdtemp(join(tmpdir(), 'wica-server-bundle-'))
  try {
    // The package's own build command, writing elsewhere than its dist folder.
    const pkg = (await Bun.file(join(folder, 'package.json')).json()) as {
      scripts: { build: string }
    }
    const argv = pkg.scripts.build.replace('--outdir=dist', `--outdir=${out}`).split(' ')
    const built = Bun.spawnSync(argv, { cwd: folder, stderr: 'pipe' })
    expect(built.exitCode).toBe(0)
    const started = Bun.spawnSync(['bun', join(out, 'main.js')], {
      cwd: out,
      env: { PATH: process.env.PATH ?? '' },
      stderr: 'pipe',
    })
    expect(started.stderr.toString()).toContain('DATABASE_URL is not set')
    // The program that runs one script of an agent (ADR 0076), on Node as in the image.
    const command = onNode(Bun.which('node') ?? 'node', join(out, 'script-process.js'))
    const scripts = processScripts({ start: () => startScriptProcess(command) })
    const ended = await scripts.run(
      { source: 'return (await tools.x({})) + 1', at: 0, remembered: 'null', exchanges: [] },
      async () => [{ ok: true, value: '2' }],
    )
    expect(ended).toEqual({ type: 'returned', value: '3' })
  } finally {
    await rm(out, { recursive: true, force: true })
  }
}, 60_000)
