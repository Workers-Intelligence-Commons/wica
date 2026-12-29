// What the person opens of this computer from the page of a local Wica (ADR 0071), through the real
// settings file and the tools an agent then uses.

import { afterAll, expect, test } from 'bun:test'
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { machineOffer } from '../src/config/offer.ts'
import { LiveSettings, readSettings } from '../src/config/settings.ts'
import { readTextFile, writeTextFile } from '../src/tools/files.ts'
import { settingsGuard } from '../src/tools/outcome.ts'
import { Processes, runningAccount } from '../src/tools/processes.ts'

const homes: string[] = []
afterAll(async () => {
  for (const home of homes) await rm(home, { recursive: true, force: true })
})

const WRITTEN = `{
    "folders": [ "~/music" ],
    "theme": "dark"
}
`

async function computer(settings: string | null = WRITTEN) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'wica-offer-')))
  homes.push(home)
  for (const folder of ['music', 'projects', 'private', 'config'])
    await mkdir(join(home, folder), { recursive: true })
  await writeFile(join(home, 'projects', 'a.txt'), 'in a')
  const path = join(home, 'settings.json')
  if (settings !== null) await writeFile(path, settings)
  const read = await readSettings(path, home)
  if (!read.ok) throw new Error(read.failure._tag)
  const live = new LiveSettings(path, home, read.value, [join(home, 'config')])
  const guard = settingsGuard(live, {})
  return {
    home,
    guard,
    offer: machineOffer(live, runningAccount),
    settings: () => readFile(path, 'utf8'),
  }
}
const tag = (result: { ok: boolean; failure?: { _tag: string } }) =>
  result.ok ? 'ok' : result.failure?._tag

test('a folder opens to read, then to write, then closes, and the rest of the file stays as written', async () => {
  const { home, guard, offer, settings } = await computer()
  const file = join(home, 'projects', 'a.txt')
  expect(tag(await readTextFile(guard, { path: file }))).toBe('OutsideFolders')
  expect(tag(await offer.openFolder('~/projects', false))).toBe('ok')
  expect(tag(await readTextFile(guard, { path: file }))).toBe('ok')
  expect(tag(await readTextFile(guard, { path: '~/projects/a.txt' }))).toBe('ok')
  expect(tag(await writeTextFile(guard, { path: file, content: 'x' }))).toBe('ReadOnlyFolder')
  expect(tag(await offer.openFolder(join(home, 'projects'), true))).toBe('ok')
  expect(tag(await writeTextFile(guard, { path: file, content: 'x' }))).toBe('ok')
  // Opened again to read only, it is no longer written.
  expect(tag(await offer.openFolder('~/projects/', false))).toBe('ok')
  expect(tag(await writeTextFile(guard, { path: file, content: 'y' }))).toBe('ReadOnlyFolder')
  expect(JSON.parse(await settings())).toEqual({
    folders: ['~/music', { path: '~/projects', readOnly: true }],
    theme: 'dark',
  })
  expect(await settings()).toContain('    "theme": "dark"')
  expect(tag(await offer.closeFolder(join(home, 'projects')))).toBe('ok')
  expect(tag(await readTextFile(guard, { path: file }))).toBe('OutsideFolders')
  expect(offer.view().folders.map((f) => f.path)).toEqual([join(home, 'music')])
})

test('a link, a file, a missing folder and what the settings never open do not open', async () => {
  const { home, offer, settings } = await computer()
  await symlink(join(home, 'private'), join(home, 'link'))
  expect(await offer.openFolder('~/link', false)).toEqual({
    ok: false,
    failure: { _tag: 'LinkedFolder', path: '~/link', real: join(home, 'private') },
  })
  // A folder swapped for a link once the person accepted it does not open either.
  await rename(join(home, 'projects'), join(home, 'moved'))
  await symlink(join(home, 'private'), join(home, 'projects'))
  expect(tag(await offer.openFolder('~/projects', false))).toBe('LinkedFolder')
  // A name almost right leads to the folder it means, which still has to be asked for.
  expect(await offer.folder('~/Musics')).toMatchObject({
    failure: { _tag: 'NotAFolder', near: join(home, 'music') },
  })
  expect(await offer.folder('~/confg')).toMatchObject({
    failure: { _tag: 'NotAFolder', near: null },
  })
  for (const path of ['~/moved/a.txt', '~/nowhere', 'music', ''])
    expect(tag(await offer.openFolder(path, false))).toBe('NotAFolder')
  expect(tag(await offer.openFolder('~/config', true))).toBe('DeniedFolder')
  expect(await settings()).toBe(WRITTEN)
})

test('the terminal opens to the account the machine runs under, and closes, without a settings file at first', async () => {
  const { home, guard, offer, settings } = await computer(null)
  const run = () => new Processes(guard).run('echo hi', home, { timeoutMs: 5000, maxOutput: 1000 })
  expect(offer.view()).toEqual({
    account: runningAccount(),
    shell: false,
    folders: [],
    computer: { use: 'none', apps: [] },
  })
  expect(tag(await run())).toBe('CommandNotAllowed')
  expect(tag(await offer.openFolder('~', false))).toBe('ok')
  expect(tag(await offer.setShell(true))).toBe('ok')
  expect(JSON.parse(await settings()).shell).toBe(runningAccount())
  expect(offer.view().shell).toBe(true)
  expect(tag(await run())).toBe('ok')
  expect(tag(await offer.setShell(false))).toBe('ok')
  expect(tag(await run())).toBe('CommandNotAllowed')
})
