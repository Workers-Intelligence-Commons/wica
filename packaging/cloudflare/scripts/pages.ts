// What wica.app serves on Cloudflare Pages for the official instance (ADR 0042): the site at every
// path, and the interface under /space. The assembly reads each build's own `_headers`, so each
// keeps its Content-Security-Policy in one place, and writes both beside the interface's fallback.
//
//   bun packaging/cloudflare/scripts/pages.ts \
//     --site apps/site/dist --interface apps/web/dist-space --out packaging/cloudflare/pages
//
// The interface is built with WICA_BASE_PATH=/space and WICA_SERVER_URL=https://api.wica.app.
// Nothing here deploys: `wrangler pages deploy --config packaging/cloudflare/wrangler.pages.toml`
// does, after `bun install` and both builds.

import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export type Pages = {
  /** The folder Astro built the site into. */
  readonly site: string
  /** The folder the interface was built into, for the base path `/space`. */
  readonly interface: string
  /** Where the assembled files go, the folder Wrangler deploys. */
  readonly out: string
}

/** The `Content-Security-Policy` of a build, from the `_headers` file it wrote. */
async function policyOf(folder: string): Promise<string> {
  const headers = await readFile(join(folder, '_headers'), 'utf8').catch(() => '')
  const line = headers
    .split('\n')
    .find((one) => one.toLowerCase().startsWith('  content-security-policy:'))
  if (line === undefined)
    throw new Error(`${folder}/_headers names no Content-Security-Policy: build it first.`)
  return line.slice(line.indexOf(':') + 1).trim()
}

/** The rules of a build's `_headers` for paths other than all of them, such as `/page-frame.html`. */
async function ownRulesOf(folder: string): Promise<string[]> {
  const headers = await readFile(join(folder, '_headers'), 'utf8').catch(() => '')
  return headers
    .split(/\n(?=\/)/u)
    .filter((rule) => rule.startsWith('/') && !rule.startsWith('/*'))
    .map((rule) => rule.trimEnd())
}

/**
 * Lays the site and the interface out for one host, with each one's policy on its own paths. The
 * interface's rule comes last, so it replaces the site's for `/space`.
 */
export async function assemblePages({ site, interface: api, out }: Pages): Promise<void> {
  const sitePolicy = await policyOf(site)
  const interfacePolicy = await policyOf(api)
  const interfaceRules = await ownRulesOf(api)
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  await cp(site, out, { recursive: true })
  // The site's own `_headers` gives way to the assembled one, and its files stay.
  await rm(join(out, '_headers'), { force: true })
  await cp(api, join(out, 'space'), { recursive: true })
  await rm(join(out, 'space', '_headers'), { force: true })
  await writeFile(
    join(out, '_headers'),
    [
      `/*`,
      `  Content-Security-Policy: ${sitePolicy}`,
      '',
      `/space/*`,
      `  Content-Security-Policy: ${interfacePolicy}`,
      '',
      // The interface's rules for its own paths come after, so they change what both gave.
      ...interfaceRules.flatMap((rule) => [`/space${rule}`, '']),
    ].join('\n'),
  )
  // Every page of the interface loads its `index.html`, under the base path it was built for.
  await writeFile(join(out, '_redirects'), '/space/* /space/index.html 200\n')
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const value = (name: string) => {
    const at = args.indexOf(`--${name}`)
    const found = at < 0 ? undefined : args[at + 1]
    if (found === undefined) throw new Error(`pages.ts takes --${name} <folder>`)
    return found
  }
  await assemblePages({
    site: value('site'),
    interface: value('interface'),
    out: value('out'),
  })
  console.log(`Assembled ${value('out')}`)
}
