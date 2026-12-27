// A server that cannot keep files where its image holds them says so, instead of starting (ADR 0072).

import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openFolder } from '../../src/node/objects.ts'

const folder = await mkdtemp(join(tmpdir(), 'wica-start-files-'))
afterAll(() => rm(folder, { recursive: true, force: true }))

test('a folder that takes files opens, and keeps nothing of the trial', async () => {
  const objects = await openFolder(folder)
  expect((await objects.get('nothing')).ok).toBe(true)
  expect(await readdir(folder)).toEqual([])
})

test('a place that takes none stops the start, which names it and what to do', async () => {
  const file = join(folder, 'a-file')
  await writeFile(file, '')
  await expect(openFolder(file)).rejects.toThrow(
    new RegExp(`cannot keep files in ${file} .*Mount a volume there`, 'u'),
  )
})
