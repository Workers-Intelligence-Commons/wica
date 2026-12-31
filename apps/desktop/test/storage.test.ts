// Every suite of the stores, over the database of the application: its driver, on the SQLite that
// Electron carries. The suites run in a process of their own, which opens these databases wherever
// a suite asks for SQLite.

import { expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const suites = fileURLToPath(new URL('../../../packages/core/test', import.meta.url))

test('the stores hold on the SQLite of Electron', async () => {
  const files = readdirSync(suites, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.test.ts'))
    .map((name) => join(suites, name))
    .filter((path) => /Conformance\((databases|peopled)/.test(readFileSync(path, 'utf8')))
  expect(files.length).toBeGreaterThan(15)
  const child = Bun.spawn(
    ['bun', 'test', ...files, '-t', '[sS][qQ][lL]ite', '--timeout', '60000'],
    {
      env: {
        ...process.env,
        WICA_TEST_SQLITE: fileURLToPath(new URL('./electron-sqlite.ts', import.meta.url)),
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )
  const said = await new Response(child.stderr).text()
  if ((await child.exited) !== 0) throw new Error(said)
  expect(Number(/^\s*(\d+) pass$/m.exec(said)?.[1])).toBeGreaterThan(250)
}, 300_000)
