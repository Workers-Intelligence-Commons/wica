// Pairing, connection, tools, processes, offline calls, rotation and Local servers, through a real
// server and a real machine connected over a real WebSocket on this computer.

import { afterEach, describe, expect, test } from 'bun:test'
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'
import {
  type ConnectionEvent,
  openWebSocket,
  pair,
  readState,
  startMachine,
} from '@workers-intelligence-commons/wica-machine'
import {
  defaultSuite,
  ed25519,
  hybridSuite,
  webSuites,
  webSignature,
  x25519MlKem1024,
} from '@workers-intelligence-commons/wica-machine/suites'
import {
  description,
  makeMachine,
  pairMachine,
  runMachine,
  startWica,
  type TestWica,
  type TestMachine,
  textOf,
  failureOf,
} from './fixtures/machines.ts'

const echoServer = fileURLToPath(new URL('./fixtures/echo-server.ts', import.meta.url))

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

async function setUp(settings?: (work: string) => unknown) {
  const wica = await startWica({ suites: webSuites })
  const machine = await makeMachine(
    settings ??
      ((work) => ({
        folders: [work],
        commands: { allow: ['echo *', 'sleep *', 'cat *'] },
        localServers: ['echo'],
      })),
  )
  cleanups.push(wica.stop, machine.remove)
  return { wica, machine }
}

async function connected(wica: TestWica, machine: TestMachine) {
  const state = await pairMachine(wica, machine, webSuites)
  const run = await runMachine(machine, webSuites)
  cleanups.push(run.running.stop)
  return { state, ...run }
}

/** A refusal's status and tag. */
const refusalOf = async (response: Response) => [
  response.status,
  ((await response.json()) as { error: string }).error,
]

describe('pairing', () => {
  test('a machine without a browser shows a code, and Wica keeps only its public key', async () => {
    const { wica, machine } = await setUp()
    const state = await pairMachine(wica, machine, webSuites)
    expect(state).toEqual({
      wica: wica.url,
      machineId: expect.any(String),
      key: { store: 'file', id: expect.any(String), suite: defaultSuite.id },
    })
    expect(await readState(machine.paths.state)).toEqual({ ok: true, value: state })
    await access(join(machine.paths.keys, `${state.key.id}.key`))
    const stored = await wica.store.machine(state.machineId)
    expect(stored.ok && stored.value ? [stored.value.owner, stored.value.suite] : stored).toEqual([
      'ada',
      defaultSuite.id,
    ])

    const list = (person: string) =>
      wica
        .as(person)
        .then((headers) => fetch(`${wica.url}/machines`, { headers }))
        .then((r) => r.json())
    expect(await list('ada')).toEqual({
      machines: [expect.objectContaining({ id: state.machineId, online: false })],
    })
    expect(await list('bob')).toEqual({ machines: [] })
  })

  test("with a browser, Wica's answer reaches the machine through its local callback", async () => {
    const { wica, machine } = await setUp()
    const started = Date.now()
    const paired = await pair({
      wica: wica.url,
      name: 'laptop',
      description,
      suites: webSuites,
      keyStores: machine.stores.preferred,
      statePath: machine.paths.state,
      show: () => {},
      // The browser approves at once and follows Wica's redirect to the local address.
      openBrowser: async (url) => {
        const code = new URL(url).searchParams.get('code') ?? ''
        const { body } = await wica.approve(code)
        expect(String(body.redirect)).toStartWith('http://127.0.0.1:')
        expect((await fetch(String(body.redirect))).status).toBe(200)
        return true
      },
      // Polling alone would take a minute: only the callback can end the wait sooner.
      pollMs: 60_000,
    })
    expect(paired.ok).toBe(true)
    expect(Date.now() - started).toBeLessThan(10_000)
  })

  test('a pairing whose proof was not signed by its key, or whose callback leaves the machine, is refused', async () => {
    const { wica } = await setUp()
    const keys = await defaultSuite.generate()
    const other = await defaultSuite.generate()
    if (!keys.ok || !other.ok) throw new Error('no keys')
    const publicKey = Buffer.from(keys.value.publicKey).toString('base64url')
    const message = new TextEncoder().encode(
      `wica-machine-pair-v1\n${JSON.stringify([defaultSuite.id, publicKey, 'x'])}`,
    )
    const sign = async (privateKey: Uint8Array) => {
      const signed = await defaultSuite.sign(privateKey, message)
      return signed.ok ? Buffer.from(signed.value).toString('base64url') : ''
    }
    const request = (proof: string, callback?: string) =>
      fetch(`${wica.url}/machines/pairings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'x', suite: defaultSuite.id, publicKey, proof, callback }),
      }).then(async (r) => {
        const refusal = (await r.json()) as { error?: string; reason?: string }
        return [r.status, refusal.error, refusal.reason]
      })
    expect(await request(await sign(other.value.privateKey))).toEqual([
      400,
      'InvalidRequest',
      'BadProof',
    ])
    expect(await request(await sign(keys.value.privateKey), 'https://evil.example/steal')).toEqual([
      400,
      'InvalidRequest',
      'BadCallback',
    ])
    expect((await request(await sign(keys.value.privateKey)))[0]).toBe(201)
  })

  test('a code is approved once', async () => {
    const { wica, machine } = await setUp()
    const shown = Promise.withResolvers<string>()
    const paired = pair({
      wica: wica.url,
      name: 'laptop',
      description,
      suites: webSuites,
      keyStores: machine.stores.preferred,
      statePath: machine.paths.state,
      show: (prompt) => shown.resolve(prompt.code),
      pollMs: 20,
    })
    const code = await shown.promise
    expect((await wica.approve(code.toLowerCase().replace('-', ''))).status).toBe(200)
    expect((await wica.approve(code, 'eve')).status).toBe(410)
    expect((await paired).ok).toBe(true)
  })

  test('the machine endpoints refuse with the API refusals the client reads', async () => {
    const { wica } = await setUp()
    expect(await refusalOf(await fetch(`${wica.url}/machines`))).toEqual([401, 'Unauthenticated'])
    const asAda = await wica.as('ada')
    expect(
      await refusalOf(
        await fetch(`${wica.url}/machines/nothing`, { method: 'DELETE', headers: asAda }),
      ),
    ).toEqual([404, 'UnknownMachine'])
    const approved = await wica.approve('NOPE-CODE')
    expect([approved.status, approved.body['error']]).toEqual([404, 'UnknownPairing'])
  })
})

describe('tools', () => {
  test('agents reach the machine through the Machines MCP, whose tool list names no machine', async () => {
    const { wica, machine } = await setUp()
    const { state } = await connected(wica, machine)
    const client = new Client({ name: 'agent', version: '0' })
    const [agentSide, wicaSide] = InMemoryTransport.createLinkedPair()
    await wica.access.mcpServer({ owner: 'ada', conversationId: 'c1' }).connect(wicaSide)
    await client.connect(agentSide)
    cleanups.push(() => client.close())

    const tools = (await client.listTools()).tools.map((t) => t.name)
    expect(tools).toEqual([
      'list_machines',
      'read_file',
      'list_dir',
      'write_file',
      'edit_file',
      'run_command',
      'start_process',
      'read_process',
      'stop_process',
      'list_processes',
      'list_machine_tools',
      'call_machine_tool',
    ])
    const listed = JSON.parse(
      textOf((await client.callTool({ name: 'list_machines', arguments: {} })) as never),
    )
    expect(listed).toEqual([
      expect.objectContaining({ id: state.machineId, name: 'laptop', online: true }),
    ])

    const call = async (name: string, args: Record<string, unknown>) =>
      textOf((await client.callTool({ name, arguments: { machine: 'laptop', ...args } })) as never)
    expect(await call('write_file', { path: 'notes.txt', content: 'one\ntwo\n' })).toStartWith(
      'Written:',
    )
    expect(await readFile(join(machine.work, 'notes.txt'), 'utf8')).toBe('one\ntwo\n')
    expect(
      await call('edit_file', { path: 'notes.txt', old_text: 'two', new_text: 'deux' }),
    ).toStartWith('Edited:')
    expect(await call('read_file', { path: 'notes.txt', offset: 1, limit: 1 })).toBe('deux')
    expect(await call('run_command', { command: 'echo hello' })).toBe('hello\n\n[exit code: 0]')
  })

  test('Wica cannot widen the policy the person wrote on the machine', async () => {
    const { wica, machine } = await setUp((work) => ({
      folders: [{ path: work, readOnly: true }],
      commands: { allow: ['echo *'] },
    }))
    await connected(wica, machine)
    const call = (tool: string, input: Record<string, unknown>) =>
      wica.access.calls.call({
        owner: 'ada',
        machine: 'laptop',
        tool,
        input,
        mode: { kind: 'awaited' },
        conversationId: 'c1',
      })
    const refusal = async (tool: string, input: Record<string, unknown>) => {
      const result = await call(tool, input)
      return result.ok ? failureOf(result.value) : result.failure._tag
    }
    expect(await refusal('read_file', { path: '/etc/hostname' })).toBe('OutsideFolders')
    expect(await refusal('read_file', { path: '../../etc/hostname' })).toBe('OutsideFolders')
    expect(await refusal('write_file', { path: 'x.txt', content: 'x' })).toBe('ReadOnlyFolder')
    expect(await refusal('run_command', { command: 'rm -rf .' })).toBe('CommandNotAllowed')
    expect(await refusal('run_command', { command: 'echo ok; rm -rf .' })).toBe('CommandNotAllowed')
    expect(await refusal('run_command', { command: 'echo $(rm -rf .)' })).toBe('CommandNotAllowed')
    expect(await refusal('run_command', { command: 'echo fine' })).toBeUndefined()
    // Another person's agent does not even see the machine.
    const other = await wica.access.calls.call({
      owner: 'bob',
      machine: 'laptop',
      tool: 'read_file',
      input: { path: 'x' },
      mode: { kind: 'awaited' },
      conversationId: 'c2',
    })
    expect(other.ok ? 'ran' : other.failure._tag).toBe('UnknownMachine')
  })
})

describe('processes', () => {
  test('a process is a task whose output is read from a position, and a restart of the machine ends it', async () => {
    const { wica, machine } = await setUp()
    const { state, running } = await connected(wica, machine)
    const call = async (tool: string, input: Record<string, unknown>) => {
      const result = await wica.access.calls.call({
        owner: 'ada',
        machine: state.machineId,
        tool,
        input,
        mode: { kind: 'awaited' },
        conversationId: 'c1',
      })
      if (!result.ok) throw new Error(result.failure._tag)
      return JSON.parse(textOf(result.value)) as Record<string, unknown>
    }
    const task = await call('start_process', { command: 'echo one && sleep 0.3 && echo two' })
    expect(task).toEqual(expect.objectContaining({ status: 'working', taskId: expect.any(String) }))
    const taskId = String(task.taskId)
    const tasks = await wica.store.tasks(state.machineId)
    expect(tasks.ok ? tasks.value.map((t) => [t.taskId, t.conversationId]) : tasks).toEqual([
      [taskId, 'c1'],
    ])

    const first = await call('read_process', { task_id: taskId, position: 0, wait_ms: 5000 })
    expect(first).toEqual(expect.objectContaining({ output: 'one\n', from: 0, next: 4 }))
    let read = first
    while (read.status === 'working')
      read = await call('read_process', { task_id: taskId, position: 4, wait_ms: 5000 })
    const rest = await call('read_process', { task_id: taskId, position: 4 })
    expect(rest).toEqual({ output: 'two\n', from: 4, next: 8, status: 'completed', exitCode: 0 })

    // A new start of the machine has none of the earlier tasks, and Wica hears of it.
    await running.stop()
    const again = await runMachine(machine, webSuites)
    cleanups.push(again.running.stop)
    expect(wica.gone.map((t) => t.taskId)).toEqual([taskId])
    const stale = await wica.access.calls.call({
      owner: 'ada',
      machine: state.machineId,
      tool: 'read_process',
      input: { task_id: taskId },
      mode: { kind: 'awaited' },
      conversationId: 'c1',
    })
    expect(stale.ok ? failureOf(stale.value) : stale.failure._tag).toBe('NotFound')
  })
})

describe('offline machines', () => {
  test('an awaited call fails at once, and a background call waits for the machine up to its deadline', async () => {
    const { wica, machine } = await setUp()
    const state = await pairMachine(wica, machine, webSuites)
    const call = (mode: { kind: 'awaited' } | { kind: 'background'; deadline: Date }) =>
      wica.access.calls.call({
        owner: 'ada',
        machine: state.machineId,
        tool: 'run_command',
        input: { command: 'echo back' },
        mode,
        conversationId: 'c1',
      })
    const started = Date.now()
    const awaited = await call({ kind: 'awaited' })
    expect(awaited.ok ? 'ran' : awaited.failure._tag).toBe('MachineOffline')
    expect(Date.now() - started).toBeLessThan(1000)

    const missed = await call({ kind: 'background', deadline: new Date(Date.now() + 100) })
    expect(missed.ok ? 'ran' : missed.failure._tag).toBe('DeadlineExceeded')

    const waiting = call({ kind: 'background', deadline: new Date(Date.now() + 20_000) })
    const run = await runMachine(machine, webSuites)
    cleanups.push(run.running.stop)
    const done = await waiting
    expect(done.ok ? textOf(done.value) : done.failure._tag).toBe('back\n\n[exit code: 0]')
  })

  test('a machine the person removed is refused and stops trying', async () => {
    const { wica, machine } = await setUp()
    const { state, next, events } = await connected(wica, machine)
    const from = events.length
    const removed = await fetch(`${wica.url}/machines/${state.machineId}`, {
      method: 'DELETE',
      headers: await wica.as('ada'),
    })
    expect(removed.status).toBe(204)
    await next((e) => e.type === 'refused', from)
    expect(events.at(-1)).toEqual({ type: 'refused', reason: 'unknown-machine' })
  })

  test("a machine that connects at another machine's address is refused", async () => {
    const { wica, machine } = await setUp()
    await pairMachine(wica, machine, webSuites)
    const events: ConnectionEvent[] = []
    const started = await startMachine({
      env: machine.env,
      home: machine.home,
      suites: webSuites,
      keychain: null,
      // The address names a machine Wica would route elsewhere, such as to another object.
      openSocket: (url, protocols, socketEvents) =>
        openWebSocket(
          url.replace(/connect\/[^/]+$/, 'connect/someone-else'),
          protocols,
          socketEvents,
        ),
      onEvent: (event) => events.push(event),
    })
    if (!started.ok) throw new Error(`the machine did not start: ${started.failure._tag}`)
    cleanups.push(started.value.stop)
    const until = Date.now() + 5000
    while (!events.some((e) => e.type === 'refused') && Date.now() < until) await Bun.sleep(10)
    expect(events).toEqual([{ type: 'refused', reason: 'unknown-machine' }])
  })
})

describe('keys', () => {
  test('a machine moves to the suite Wica chooses, signing its new key with its current one', async () => {
    const strongSuite = hybridSuite(
      'ed25519+ml-dsa-87/x25519+ml-kem-1024',
      ed25519,
      webSignature('ML-DSA-87', 'raw-public'),
      x25519MlKem1024,
    )
    const suites = [defaultSuite, strongSuite]
    const wica = await startWica({ suites })
    const machine = await makeMachine((work) => ({ folders: [work] }))
    cleanups.push(wica.stop, machine.remove)
    const state = await pairMachine(wica, machine, suites)
    const run = await runMachine(machine, suites)
    cleanups.push(run.running.stop)

    const from = run.events.length
    await wica.restart(strongSuite)
    await run.next((e) => e.type === 'rotated', from)
    const after = await readState(machine.paths.state)
    if (!after.ok || after.value === null) throw new Error('no state')
    expect(after.value.key.suite).toBe(strongSuite.id)
    expect(after.value.nextKey).toBeUndefined()
    const stored = await wica.store.machine(state.machineId)
    expect(stored.ok ? stored.value?.suite : stored).toBe(strongSuite.id)
    // The old key is gone from the machine, and the new key opens the next connection.
    expect(await access(join(machine.paths.keys, `${state.key.id}.key`)).catch(() => 'gone')).toBe(
      'gone',
    )
    const reconnected = run.events.length
    await wica.restart(strongSuite)
    await run.next((e) => e.type === 'connected', reconnected)
    expect(run.events.slice(reconnected).some((e) => e.type === 'refused')).toBe(false)
  })
})

describe('Local servers', () => {
  test('Wica holds their configuration once, and each machine runs those its policy accepts', async () => {
    const { wica, machine } = await setUp((work) => ({
      folders: [work],
      commands: { allow: ['bun *'] },
      localServers: ['echo', 'tools'],
    }))
    const ada = await wica.as('ada')
    const put = (name: string, command: string, args: string[]) =>
      fetch(`${wica.url}/machines/local-servers/${name}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...ada },
        body: JSON.stringify({ command, args }),
      })
    expect((await put('echo', 'bun', [echoServer])).status).toBe(204)
    await connected(wica, machine)
    // Configured while the machine is online: Wica pushes it, and the policy refuses it.
    expect((await put('tools', 'python3', ['-m', 'tools'])).status).toBe(204)
    expect((await put('other', 'bun', [echoServer])).status).toBe(204)

    const call = async (tool: string, input: Record<string, unknown>) => {
      const result = await wica.access.calls.call({
        owner: 'ada',
        machine: 'laptop',
        tool,
        input,
        mode: { kind: 'awaited' },
        conversationId: 'c1',
      })
      if (!result.ok) throw new Error(result.failure._tag)
      return result.value
    }
    let listed: { tools: { name: string }[]; refused: { name: string }[] } = {
      tools: [],
      refused: [],
    }
    for (let i = 0; i < 50 && listed.refused.length < 2; i++) {
      listed = JSON.parse(textOf(await call('list_local_tools', {})))
      await Bun.sleep(20)
    }
    expect(listed.tools.map((t) => t.name)).toEqual(['echo__echo'])
    expect(listed.refused.map((r) => r.name).toSorted()).toEqual(['other', 'tools'])
    expect(
      textOf(await call('call_local_tool', { tool: 'echo__echo', arguments: { text: 'hi' } })),
    ).toBe('echo: hi')
    const refused = await call('call_local_tool', { tool: 'tools__run', arguments: {} })
    expect(failureOf(refused)).toBe('LocalServerNotAllowed')
  })
})
