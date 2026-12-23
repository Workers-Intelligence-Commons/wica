// What the machine does with a request its settings neither allow nor deny (ADR 0048): it asks
// its person, whose answer can hold once or be written into settings.json, through the tools the
// agents call and the settings file on disk.

import { afterAll, expect, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AttachedTools } from '../src/attach/attached.ts'
import { LiveSettings, readSettings } from '../src/config/settings.ts'
import type { ConfirmableAction } from '../src/policy/policy.ts'
import { LocalServers } from '../src/tools/local-servers.ts'
import { type Answer, type Ask, settingsGuard } from '../src/tools/outcome.ts'
import { Processes } from '../src/tools/processes.ts'
import { callMachineTool } from '../src/tools/server.ts'

const folders: string[] = []
afterAll(async () => {
  for (const folder of folders) await rm(folder, { recursive: true, force: true })
})

// Four spaces, a key the machine does not know, and a list on one line: the person's own way.
const WRITTEN = `{
    "folders": [ "~/project" ],
    "theme": "dark",
    "confirm": [ "write" ]
}
`

/**
 * A home with `project` (allowed), `outside` (in no rule) and their files, settings.json holding
 * `settings`, and a machine whose person gives `answers` in turn. `asked` and `confirmed` record
 * the questions.
 */
async function machine(answers: (Answer | null)[], settings = WRITTEN) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'wica-asking-')))
  folders.push(home)
  for (const folder of ['project', 'outside', 'project/secret'])
    await mkdir(join(home, folder), { recursive: true })
  for (const file of ['project/a.txt', 'outside/b.txt', 'project/secret/c.txt'])
    await writeFile(join(home, file), `in ${file}`)
  const path = join(home, 'settings.json')
  await writeFile(path, settings)
  const read = await readSettings(path, home)
  if (!read.ok) throw new Error(`the settings did not read: ${read.failure._tag}`)
  const asked: Parameters<Ask>[0][] = []
  const confirmed: ConfirmableAction[] = []
  const failures: unknown[] = []
  const guard = settingsGuard(new LiveSettings(path, home, read.value), {
    ask: async (question) => {
      asked.push(question)
      if (answers.length === 0) throw new Error(`no answer left for ${question.summary}`)
      return answers.shift() ?? null
    },
    confirm: async ({ action }) => {
      confirmed.push(action)
      return true
    },
    onAddFailure: (failure) => failures.push(failure),
  })
  const services = {
    guard,
    processes: new Processes(guard),
    localServers: new LocalServers(guard, () => {
      throw new Error('no Local server here')
    }),
    attached: new AttachedTools(guard),
  }
  const call = async (name: string, input: Record<string, unknown>) => {
    const result = await callMachineTool(services, name, input)
    const text = (result.content as { text?: string }[]).map((c) => c.text ?? '').join('')
    return { refused: result.isError === true, text }
  }
  return {
    home,
    asked,
    confirmed,
    failures,
    settings: () => readFile(path, 'utf8'),
    read: (file: string) => call('read_file', { path: join(home, file) }),
    write: (file: string) => call('write_file', { path: join(home, file), content: 'new' }),
  }
}

test('"accept this time" lets the request through, asks again next time, and writes nothing', async () => {
  const m = await machine(['once', 'once'])
  expect(await m.read('outside/b.txt')).toEqual({ refused: false, text: 'in outside/b.txt' })
  expect(m.asked).toEqual([
    {
      action: 'read',
      summary: expect.stringContaining(join(m.home, 'outside/b.txt')),
      always: [{ list: ['folders'], value: { path: '~/outside/b.txt', readOnly: true } }],
      never: [{ list: ['deniedFolders'], value: '~/outside/b.txt' }],
    },
  ])
  expect(await m.read('outside/b.txt')).toEqual({ refused: false, text: 'in outside/b.txt' })
  expect(m.asked.length).toBe(2)
  expect(await m.settings()).toBe(WRITTEN)
})

test('"always accept" writes the allow rule in the person\'s own layout, and is not asked again', async () => {
  const m = await machine(['always'])
  expect((await m.read('outside/b.txt')).refused).toBe(false)
  expect(await m.settings()).toBe(`{
    "folders": [ "~/project", {"path":"~/outside/b.txt","readOnly":true} ],
    "theme": "dark",
    "confirm": [ "write" ]
}
`)
  expect((await m.read('outside/b.txt')).refused).toBe(false)
  expect(m.asked.length).toBe(1)
  expect(m.failures).toEqual([])
})

test('"refuse this time" refuses the request and asks again next time', async () => {
  const m = await machine(['not-now', 'once'])
  const refused = await m.read('outside/b.txt')
  expect(refused.refused).toBe(true)
  expect(refused.text).not.toContain('in outside/b.txt')
  expect((await m.read('outside/b.txt')).refused).toBe(false)
  expect(m.asked.length).toBe(2)
  expect(await m.settings()).toBe(WRITTEN)
})

test('"always refuse" writes a deny rule, and the request is then refused without asking', async () => {
  const m = await machine(['never'])
  expect((await m.read('outside/b.txt')).refused).toBe(true)
  expect(JSON.parse(await m.settings())).toEqual({
    folders: ['~/project'],
    theme: 'dark',
    confirm: ['write'],
    deniedFolders: ['~/outside/b.txt'],
  })
  const again = await m.read('outside/b.txt')
  expect(again.refused).toBe(true)
  expect(m.asked.length).toBe(1)
})

test('a deny rule wins over an allow rule, without asking', async () => {
  const m = await machine(
    [],
    WRITTEN.replace('"theme"', '"deniedFolders": [ "~/project/secret" ],\n    "theme"'),
  )
  expect((await m.read('project/a.txt')).refused).toBe(false)
  expect((await m.read('project/secret/c.txt')).refused).toBe(true)
  expect(m.asked).toEqual([])
})

test('without anyone to answer, the request gets the refusal the settings give', async () => {
  const m = await machine([null])
  // The refusal of a policy that does not expose the file, as Wica hears any policy refusal.
  expect(await m.read('outside/b.txt')).toEqual({
    refused: true,
    text: `${join(m.home, 'outside/b.txt')} is not open to agents. The open folders are: ${join(m.home, 'project')}. Only the person of this machine opens another.`,
  })
  expect(await m.settings()).toBe(WRITTEN)
})

test('an allow rule from "always accept" keeps the confirmation the settings ask for', async () => {
  const m = await machine(['always'])
  // The answer to the question is this time's confirmation.
  expect((await m.write('outside/new.txt')).refused).toBe(false)
  expect(m.confirmed).toEqual([])
  // Next time the rule allows the write, and the settings still want it confirmed.
  expect((await m.write('outside/new.txt')).refused).toBe(false)
  expect(m.asked.length).toBe(1)
  expect(m.confirmed).toEqual(['write'])
})

test('"always accept" writes into the copy of a repeated key that the settings are read from, the last', async () => {
  const m = await machine(
    ['always'],
    `{
    "folders": [ "~/old" ],
    "theme": "dark",
    "folders": [ "~/project" ]
}
`,
  )
  expect((await m.read('outside/b.txt')).refused).toBe(false)
  expect(await m.settings()).toBe(`{
    "folders": [ "~/old" ],
    "theme": "dark",
    "folders": [ "~/project", {"path":"~/outside/b.txt","readOnly":true} ]
}
`)
  // The rule holds where the settings are read from, so the person is not asked again.
  expect((await m.read('outside/b.txt')).refused).toBe(false)
  expect(m.asked.length).toBe(1)
  expect(m.failures).toEqual([])
})
