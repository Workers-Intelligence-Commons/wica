// The files of the Docker deployment: the images carry the version of Wica (ADR 0037), and Caddy
// sends Wica's paths to Wica and every other path to the interface.

import { expect, test } from 'bun:test'
import { apiPaths, interfacePages } from '../../../packages/client/src/api/protocol.ts'
import { wicaVersion } from '../scripts/compose.ts'

test('both images take the version of Wica as their tag and their label', async () => {
  const { version } = (await Bun.file(
    new URL('../../../package.json', import.meta.url),
  ).json()) as { version: string }
  // `bun run compose` and the end-to-end suite pass this version as WICA_VERSION.
  expect(await wicaVersion()).toBe(version)
  const dockerfile = await Bun.file(new URL('../Dockerfile', import.meta.url)).text()
  // Each stage, from its FROM to the next, by its name.
  const stages = new Map(
    dockerfile
      .split(/^FROM /mu)
      .slice(1)
      .map((stage) => [/ AS (\S+)/u.exec(stage.split('\n')[0] ?? '')?.[1], stage]),
  )
  const compose = Bun.YAML.parse(
    await Bun.file(new URL('../docker-compose.yml', import.meta.url)).text(),
  ) as {
    services: Record<string, { image: string; build: { args: Record<string, string> } }>
  }
  for (const target of ['wica', 'proxy']) {
    const stage = stages.get(target) ?? ''
    expect(stage).toMatch(/^ARG WICA_VERSION$/mu)
    expect(stage).toMatch(/^LABEL org\.opencontainers\.image\.version=\$WICA_VERSION$/mu)
    const service = compose.services[target]
    expect(service?.image).toMatch(/:\$\{WICA_VERSION:-[^}]*\}$/u)
    expect(service?.build.args.WICA_VERSION).toBe('${WICA_VERSION:-}')
  }
})

const matches = (patterns: string[], path: string) =>
  patterns.some((m) => (m.endsWith('/*') ? path.startsWith(m.slice(0, -1)) : path === m))

/** Whether Caddy sends `path` to Wica, as the matcher `@wica` of the Caddyfile decides. */
async function caddyPassesToWica(): Promise<(path: string) => boolean> {
  const caddyfile = await Bun.file(new URL('../Caddyfile', import.meta.url)).text()
  const block = /@wica \{([^}]*)\}/u.exec(caddyfile)?.[1] ?? ''
  const words = (prefix: string) =>
    block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith(`${prefix} `))
      .flatMap((line) => line.slice(prefix.length).trim().split(/\s+/u))
  const included = words('path')
  const excluded = words('not path')
  return (path) => matches(included, path) && !matches(excluded, path)
}

test("Caddy passes every path of Wica's client on to Wica", async () => {
  const passes = await caddyPassesToWica()
  // Every other function of `apiPaths` takes identifiers only, so any text stands for them.
  const { permissionsAt, ...named } = apiPaths
  const levels = ['instance', 'organization', 'person', 'agent', 'program'] as const
  const paths = [
    ...Object.values(named).map((pathOf) => (pathOf as (...ids: string[]) => string)('x', 'y')),
    ...levels.map((level) => permissionsAt({ level, id: 'x' })),
  ]
  expect(paths.length).toBeGreaterThan(10)
  expect(paths.filter((path) => !passes(path))).toEqual([])
})

test('Caddy serves every page of the interface Wica sends a browser to, never Wica', async () => {
  const passes = await caddyPassesToWica()
  expect(Object.values(interfacePages).filter((path) => passes(path))).toEqual([])
})
