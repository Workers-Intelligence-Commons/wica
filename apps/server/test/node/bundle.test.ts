// The bundle the Docker image and Fly.io run: it loads every module of the Node entry and stops at
// its first missing setting.

import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

test('the built bundle loads every module and stops at its first missing setting', async () => {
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
  } finally {
    await rm(out, { recursive: true, force: true })
  }
}, 60_000)
