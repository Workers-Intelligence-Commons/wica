// "Use this computer" (ADR 0095) through the real settings file and a real process that stands for
// the program that drives the applications: it says what it was started with, so these tests hold
// the limits it receives. What it does within them is tried in `apps/desktop/test/e2e`.

import { afterAll, expect, test } from 'bun:test'
import { chmod, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { machineOffer } from '../src/config/offer.ts'
import { LiveSettings, readSettings } from '../src/config/settings.ts'
import { Computer, computerLimits } from '../src/tools/computer.ts'
import { LocalServers, stdioLocalServer } from '../src/tools/local-servers.ts'
import { settingsGuard } from '../src/tools/outcome.ts'
import { Processes, runningAccount } from '../src/tools/processes.ts'
import { callMachineTool } from '../src/tools/server.ts'

const ends: (() => Promise<unknown>)[] = []
afterAll(async () => {
  for (const end of ends) await end()
})

const DRIVER = `#!${process.execPath}
import { createInterface } from 'node:readline'
if (process.argv[2] !== 'mcp') process.exit(0)
const { appendFileSync } = await import('node:fs')
appendFileSync(process.env.HOME + '/starts', process.pid + '\\n')
const tool = (name) => ({ name, description: name, inputSchema: { type: 'object' } })
for await (const line of createInterface({ input: process.stdin })) {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) continue
  const result =
    method === 'initialize'
      ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'd', version: '1' } }
      : method === 'tools/list'
        ? { tools: [tool('apps'), tool('computer')] }
        : { content: [{ type: 'text', text: JSON.stringify(process.env) }] }
  console.log(JSON.stringify({ jsonrpc: '2.0', id, result }))
}
`

async function machine(settings: unknown, now?: () => number) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'wica-computer-')))
  const program = join(home, 'driver.mjs')
  await writeFile(program, DRIVER)
  await chmod(program, 0o755)
  const path = join(home, 'settings.json')
  await writeFile(path, JSON.stringify(settings))
  const read = await readSettings(path, home)
  if (!read.ok) throw new Error(JSON.stringify(read.failure))
  const live = new LiveSettings(path, home, read.value)
  const guard = settingsGuard(live, {})
  const session = {
    HOME: home,
    DISPLAY: ':7',
    OPENROUTER_API_KEY: 'a-secret',
    CUA_DRIVER_DANGEROUSLY_BYPASS_APPROVALS: '1',
    CUA_DRIVER_PERMISSION_MODE: 'unrestricted',
    CUA_DRIVER_RS_TELEMETRY_ENABLED: 'true',
  }
  const computer = new Computer(
    guard,
    { program, folder: join(home, 'state'), notThese: [40, 41, 90], session },
    now ? { now } : {},
  )
  live.onChange(() => void computer.settle())
  const services = {
    guard,
    computer,
    processes: new Processes(guard),
    localServers: new LocalServers(guard, stdioLocalServer(undefined)),
  }
  ends.push(async () => {
    await computer.close()
    await services.localServers.closeAll()
    await rm(home, { recursive: true, force: true })
  })
  const text = async (tool: string, input: unknown) => {
    const { content, isError } = await callMachineTool(services, tool, input)
    return { text: (content[0] as { text: string }).text, isError: isError === true }
  }
  return {
    home,
    services,
    offer: machineOffer(live, runningAccount),
    use: () => text('call_local_tool', { tool: 'computer__apps', arguments: {} }),
    call: (tool: string) => text('call_local_tool', { tool, arguments: {} }),
    tools: async () =>
      (
        JSON.parse((await text('list_local_tools', {})).text) as {
          tools: { name: string; description: string }[]
        }
      ).tools,
    starts: async () =>
      (await readFile(join(home, 'starts'), 'utf8').catch(() => ''))
        .split('\n')
        .filter(Boolean)
        .map(Number),
  }
}

const runs = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const until = async (holds: () => Promise<boolean> | boolean) => {
  for (let i = 0; i < 100 && !(await holds()); i++) await Bun.sleep(50)
  expect(await holds()).toBe(true)
}

test('without a word in the settings, or on No, nothing starts and no tool shows', async () => {
  for (const settings of [{}, { computer: { use: 'none', apps: ['/usr/bin/notes'] } }]) {
    const m = await machine(settings)
    expect(await m.tools()).toEqual([])
    const used = await m.use()
    expect(used.isError).toBe(true)
    expect(used.text).toContain('its person has not turned it on')
    expect(await m.starts()).toEqual([])
  }
})

test('in each position the program measures nothing, never runs without limits and gets no secret', async () => {
  for (const computer of [{ use: 'all' }, { use: 'apps', apps: ['/usr/bin/notes'] }]) {
    const m = await machine({ computer })
    const env = JSON.parse((await m.use()).text) as Record<string, string>
    expect(env).toMatchObject({
      CUA_DRIVER_RS_TELEMETRY_ENABLED: 'false',
      CUA_TELEMETRY_ENABLED: 'false',
      CUA_TELEMETRY: '0',
      DO_NOT_TRACK: '1',
      CUA_DRIVER_DISABLE_UNRESTRICTED: '1',
      CUA_DRIVER_PERMISSION_MODE: computer.use === 'all' ? 'standard' : 'bounded',
      DISPLAY: ':7',
    })
    expect(env).not.toHaveProperty('CUA_DRIVER_DANGEROUSLY_BYPASS_APPROVALS')
    expect(env).not.toHaveProperty('OPENROUTER_API_KEY')
  }
})

test('only the chosen applications are allowed, in a file only the person reads', async () => {
  const m = await machine({ computer: { use: 'apps', apps: ['/usr/bin/notes'] } })
  const env = JSON.parse((await m.use()).text) as Record<string, string>
  const file = env['CUA_DRIVER_CAPABILITY_MANIFEST_FILE'] ?? ''
  const limits = JSON.parse(await readFile(file, 'utf8'))
  expect(limits.resources).toEqual({
    apps: [
      { executable: '/usr/bin/notes', launch: true, windows: 'all', terminate: 'driver_launched' },
    ],
    desktop: { display: false },
  })
  expect(limits.allow.tools).not.toContain('browser')
  expect((await stat(file)).mode & 0o777).toBe(0o600)
  const apps = (await m.tools()).find(({ name }) => name === 'computer__apps')
  expect(apps?.description).toContain('/usr/bin/notes')
})

test('the windows of Wica are out of reach in every position, and every other process is not', () => {
  for (const use of ['apps', 'all'] as const) {
    const { policy } = computerLimits({ use, apps: ['/x'] }, { notThese: [41, 40, 90] })
    const { rules } = (
      policy as {
        allow: { rules: { tool: string; constraints: { pid: { min?: number; max?: number } } }[] }
      }
    ).allow
    const may = (tool: string, pid: number) =>
      rules.some(
        ({ tool: of, constraints: { pid: at } }) =>
          of === tool && pid >= (at.min ?? 0) && pid <= (at.max ?? Infinity),
      )
    for (const tool of ['click', 'type_text', 'get_window_state']) {
      expect([40, 41, 90].map((pid) => may(tool, pid))).toEqual([false, false, false])
      expect([1, 39, 42, 89, 91, 4_000_000].every((pid) => may(tool, pid))).toBe(true)
    }
  }
})

test('turning it off, or changing the applications, stops the program that runs at once', async () => {
  const m = await machine({ computer: { use: 'apps', apps: ['/usr/bin/notes'] } })
  await m.use()
  const [first = 0] = await m.starts()
  expect(runs(first)).toBe(true)
  await m.offer.setComputer({ use: 'apps', apps: ['/usr/bin/other'] })
  await until(() => !runs(first))
  expect((await m.use()).text).toContain('computer-applications.json')
  const second = (await m.starts())[1] ?? 0
  await m.offer.setComputer({ use: 'none', apps: ['/usr/bin/other'] })
  await until(() => !runs(second))
  expect((await m.use()).isError).toBe(true)
  expect(await m.starts()).toHaveLength(2)
  expect(m.offer.view().computer).toEqual({ use: 'none', apps: ['/usr/bin/other'] })
})

test('the limits are written again before they end', async () => {
  let now = 0
  const m = await machine({ computer: { use: 'all' } }, () => now)
  await m.use()
  now += 22 * 3_600_000
  await m.use()
  expect(await m.starts()).toHaveLength(1)
  now += 2 * 3_600_000
  expect((await m.use()).isError).toBe(false)
  expect(await m.starts()).toHaveLength(2)
})

test('a Local server that Wica holds never passes for what uses this computer', async () => {
  const m = await machine({ shell: runningAccount(), localServers: ['*'] })
  await m.services.localServers.update([
    { name: 'computer', command: join(m.home, 'driver.mjs'), args: ['mcp'] },
  ])
  expect(await m.tools()).toEqual([])
  expect((await m.use()).text).toContain('its person has not turned it on')
})

test('an agent calls only the tools it is shown', async () => {
  const m = await machine({ computer: { use: 'all' } })
  const { text, isError } = await m.call('computer__kill_app')
  expect(isError).toBe(true)
  expect(text).toContain('Not found')
  expect(await m.starts()).toEqual([])
})

test('a value the settings do not know opens nothing', async () => {
  await expect(machine({ computer: { use: 'everything' } })).rejects.toThrow('SettingsInvalid')
  await expect(machine({ computer: true })).rejects.toThrow('SettingsInvalid')
})
