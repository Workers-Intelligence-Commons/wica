// `wica start` as the person runs it, in a temporary home: the local server with its record, this
// machine connected to it, a second start that finds the running server, and the stop.

import { afterEach, expect, test } from 'bun:test'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Item } from '@workers-intelligence-commons/harness'
import { conversationStream, createWicaClient } from '@workers-intelligence-commons/wica-client'
import { start } from '../src/commands/start.ts'
import { withHeaders } from '@workers-intelligence-commons/wica-oauth-client'
import { launchSession, runningLocalServer } from '../src/local-record.ts'
import { cliPaths } from '../src/paths.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const value = await read()
    if (done(value)) return value
    await Bun.sleep(20)
  }
  throw new Error('it never happened')
}

test('runs the local server and this machine until it is stopped', async () => {
  const home = await mkdtemp(join(tmpdir(), 'wica-start-'))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  const env = {
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_STATE_HOME: join(home, 'state'),
    WICA_WEB: join(home, 'no-build'),
  }
  const paths = cliPaths(env, home)
  await mkdir(join(home, 'config', 'wica'), { recursive: true })
  await writeFile(paths.machine.settings, JSON.stringify({ folders: [home] }))
  const lines: string[] = []
  const { promise: stopped, resolve: stop } = Promise.withResolvers<void>()
  const options = {
    paths,
    env,
    home,
    port: 0,
    browser: false,
    keychain: null,
    log: (line: string) => lines.push(line),
  }
  const running = start({ ...options, stopped })

  const record = await eventually(
    async () => {
      const found = await runningLocalServer(paths.localServer)
      return found.ok ? found.value : null
    },
    (found) => found !== null,
  )
  expect(record!.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  await access(paths.wicaDatabase)
  const session = await launchSession(record!)
  if (!session.ok) throw new Error('the launch failed')
  const client = createWicaClient({ url: record!.url, ...withHeaders({ cookie: session.value }) })

  const machines = await eventually(
    async () =>
      (await (
        await fetch(`${record!.url}/machines`, { headers: { cookie: session.value } })
      ).json()) as { machines: { online: boolean }[] },
    (found) => found.machines.some((m) => m.online),
  )
  expect(machines.machines).toHaveLength(1)

  // Without a model, a conversation answers through the Test provider, and the start says how to
  // set one.
  expect(lines.some((line) => line.includes('WICA_MODEL_URL'))).toBe(true)
  const thread = await client.startConversation('Hello')
  if (!thread.ok) throw new Error('no thread')
  await client.send(thread.value.id, { parts: [{ type: 'text', text: 'Hi' }] })
  const answered = await eventually(
    async () => {
      const read = await client.read(conversationStream(thread.value.id), null)
      return read.ok && read.value.kind === 'reload'
        ? read.value.entries.map((e) => (e.value as unknown as { item: Item }).item)
        : []
    },
    (items) => items.some((i) => i.kind === 'text'),
  )
  expect(answered.find((i) => i.kind === 'text')).toMatchObject({
    text: expect.stringContaining('Test provider'),
  })

  // A second start finds Wica that runs.
  expect(await start({ ...options, stopped: Promise.resolve() })).toBe(0)
  expect(lines).toContain(`The local server already runs at ${record!.url}.`)

  stop()
  expect(await running).toBe(0)
  expect(await runningLocalServer(paths.localServer)).toEqual({ ok: true, value: null })
  expect(fetch(`${record!.url}/health`)).rejects.toThrow()
})
