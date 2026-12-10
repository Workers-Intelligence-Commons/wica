// The site the official instance serves at wica.app (ADR 0042): Astro builds it as static files,
// draws the design system's components and the crab at the build, and writes the policy its host
// sends with every file, which allows no inline script and no inline style.

import { expect, test } from 'bun:test'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const site = new URL('..', import.meta.url).pathname
const out = join(site, 'dist')

test('builds one static page with the crab, the design system’s fonts and the site’s policy', async () => {
  {
    const built = Bun.spawnSync(['bun', 'x', 'astro', 'build'], {
      cwd: site,
      stdout: 'pipe',
      stderr: 'pipe',
    })
    expect(built.stderr.toString()).toBe('')
    expect(built.exitCode).toBe(0)
    const page = await readFile(join(out, 'index.html'), 'utf8')
    // The crab and the design system's components are drawn once, at the build: no script runs.
    expect(page).toContain('<svg')
    expect(page).toContain('wic-btn')
    expect(page).not.toContain('<script')
    expect(page).not.toContain('<style')
    // The fonts of the design system travel with the build, since the policy allows its own only.
    const assets = await readdir(join(out, '_astro'))
    expect(assets.some((name) => name.endsWith('.woff2'))).toBe(true)
    const headers = await readFile(join(out, '_headers'), 'utf8')
    expect(headers).toContain("script-src 'self'")
    expect(headers).toContain("connect-src 'self'")
    expect(headers).toContain("frame-ancestors 'none'")
  }
}, 120_000)
