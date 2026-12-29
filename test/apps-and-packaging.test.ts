// apps/ keeps the applications, and packaging/ holds every file that describes a deployment
// (ADR 0044). A deployment change then happens in one place, and the server keeps one home with
// two entries, the Node one and the Workers one.

import { expect, test } from 'bun:test'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

/**
 * The applications: the interface, the server, the application for computers, the command line, and
 * the site the official instance adds.
 */
const APPLICATIONS = ['cli', 'desktop', 'server', 'site', 'web']

/** Every file of the repository, submodules aside, which git lists. */
function tracked(): string[] {
  const listed = Bun.spawnSync(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
  })
  return listed.stdout
    .toString()
    .split('\n')
    .filter((file) => file !== '')
}

test('apps holds the applications and nothing else', () => {
  const files = tracked()
  const folders = new Set(
    files.filter((file) => file.startsWith('apps/')).map((file) => file.split('/')[1] ?? ''),
  )
  expect([...folders].filter((folder) => !APPLICATIONS.includes(folder))).toEqual([])
  // The deployments that used to live there are gone.
  expect([...folders].filter((folder) => ['cloudflare', 'compose'].includes(folder))).toEqual([])
})

test('every file that describes a deployment lives in packaging', () => {
  const deployment = tracked().filter((file) =>
    /(?:^|\/)(?:Dockerfile|[^/]*\.Dockerfile|[^/]*compose[^/]*\.ya?ml|Caddyfile|wrangler[^/]*\.jsonc?|fly\.toml)$/u.test(
      file,
    ),
  )
  expect(deployment.length).toBeGreaterThan(4)
  // `.dockerignore` stays at the top: Docker reads it from no other place than the build context.
  expect(deployment.filter((file) => !file.startsWith('packaging/'))).toEqual([])
})

test('the server has one home with two entries, and the e2e suite sits beside the Docker files', () => {
  const files = tracked()
  for (const path of [
    'apps/server/src/node/main.ts',
    'apps/server/src/worker/worker.ts',
    'packaging/docker/e2e/run.ts',
  ])
    expect(files).toContain(path)
})
