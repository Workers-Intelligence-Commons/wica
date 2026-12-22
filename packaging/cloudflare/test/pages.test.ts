// The official instance's host serves the site at every path and the interface under /space, each
// with its own Content-Security-Policy (ADR 0042).

import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assemblePages } from '../scripts/pages.ts'

const SITE_POLICY = "default-src 'self'; connect-src 'self'"
const INTERFACE_POLICY = "default-src 'self'; connect-src 'self' https://api.wica.app"

test("lays the site at the root and the interface under /space, with each one's policy", async () => {
  const home = await mkdtemp(join(tmpdir(), 'wica-pages-'))
  try {
    const site = join(home, 'site')
    const api = join(home, 'interface')
    for (const [folder, policy, page] of [
      [site, SITE_POLICY, 'the site'],
      [api, INTERFACE_POLICY, 'the interface'],
    ] as const) {
      await mkdir(folder, { recursive: true })
      await writeFile(join(folder, 'index.html'), page)
      await writeFile(join(folder, '_headers'), `/*\n  Content-Security-Policy: ${policy}\n`)
    }
    const out = join(home, 'pages')
    await assemblePages({ site, interface: api, out })
    expect(await readFile(join(out, 'index.html'), 'utf8')).toBe('the site')
    expect(await readFile(join(out, 'space', 'index.html'), 'utf8')).toBe('the interface')
    // The interface's rule comes last, so it replaces the site's under /space.
    const headers = await readFile(join(out, '_headers'), 'utf8')
    expect(headers).toBe(
      `/*\n  Content-Security-Policy: ${SITE_POLICY}\n\n/space/*\n  Content-Security-Policy: ${INTERFACE_POLICY}\n`,
    )
    expect(headers.indexOf(SITE_POLICY)).toBeLessThan(headers.indexOf(INTERFACE_POLICY))
    // Every page of the interface loads its own index.html, which Astro builds under /space.
    expect(await readFile(join(out, '_redirects'), 'utf8')).toBe('/space/* /space/index.html 200\n')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('names the build that carries no policy', async () => {
  const home = await mkdtemp(join(tmpdir(), 'wica-pages-'))
  try {
    const site = join(home, 'site')
    const api = join(home, 'interface')
    await mkdir(site, { recursive: true })
    await mkdir(api, { recursive: true })
    await writeFile(join(site, '_headers'), `/*\n  Content-Security-Policy: ${SITE_POLICY}\n`)
    const assembled = assemblePages({ site, interface: api, out: join(home, 'pages') })
    await expect(assembled).rejects.toThrow('Content-Security-Policy')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

// The one closed frame's own document goes without the interface's policy (ADR 0059), which would
// stop its script and its framing; its rule comes after the ones that give a policy, under /space.
test("carries the interface's rules for its own paths under /space, after both policies", async () => {
  const home = await mkdtemp(join(tmpdir(), 'wica-pages-'))
  try {
    const site = join(home, 'site')
    const api = join(home, 'interface')
    await mkdir(site, { recursive: true })
    await mkdir(api, { recursive: true })
    await writeFile(join(site, '_headers'), `/*\n  Content-Security-Policy: ${SITE_POLICY}\n`)
    await writeFile(
      join(api, '_headers'),
      `/*\n  Content-Security-Policy: ${INTERFACE_POLICY}\n\n/page-frame.html\n  ! Content-Security-Policy\n`,
    )
    const out = join(home, 'pages')
    await assemblePages({ site, interface: api, out })
    const headers = await readFile(join(out, '_headers'), 'utf8')
    expect(headers).toEndWith(
      `/space/*\n  Content-Security-Policy: ${INTERFACE_POLICY}\n\n/space/page-frame.html\n  ! Content-Security-Policy\n`,
    )
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
