// Wica is the only name, and the word hub is gone (ADR 0025): no file of the repository says it,
// except the places below, each kept for its own reason.

import { expect, test } from 'bun:test'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')

/** Where the word stays, and why. */
const KEPT: readonly RegExp[] = [
  // This check.
  /^test\/one-name\.test\.ts$/,
  // The record of the decision itself, and the index that names it.
  /^docs\/adr\/0025-one-name-wica\.md$/,
  /^docs\/adr\/README\.md$/,
  // The migrations that renamed stored values, and their test, read the old values.
  /^packages\/core\/migrations\//,
  /^packages\/core\/test\/migrations\.test\.ts$/,
  // The local server moves its key entry and its database from their old names once.
  /^apps\/desktop\/src\/(engine\/local-server|paths)\.ts$/,
  /^apps\/desktop\/test\/local-server\.test\.ts$/,
  // The machine's state file reads its old server field once to move it to the new name, and its
  // test reads that field.
  /^packages\/machine\/src\/config\/state\.ts$/,
  /^packages\/machine\/test\/state\.test\.ts$/,
  // The design system names Wica's mark `hub`.
  /^apps\/web\/src\/ui\/kit\.tsx$/,
]

test('no file says hub, except where it is kept on purpose', async () => {
  const listed = Bun.spawnSync(['git', 'ls-files', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
  })
  const files = listed.stdout
    .toString()
    .split('\n')
    .filter((file) => file !== '' && !file.startsWith('vendor/'))
  expect(files.length).toBeGreaterThan(100)
  const saying: string[] = []
  for (const file of files) {
    if (KEPT.some((kept) => kept.test(file))) continue
    const handle = Bun.file(join(root, file))
    if (!(await handle.exists())) continue
    if (/\bhub\b/i.test(await handle.text())) saying.push(file)
  }
  expect(saying).toEqual([])
})
