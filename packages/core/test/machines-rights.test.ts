// Which machine an agent's call reaches, and whether it still may (ADR 0004, 0012, 0020): a call
// names a machine of its person before one shared with them, and a background call that waited
// for its machine runs only if its agent still may use that machine when it would reach it.

import { afterEach, expect, test } from 'bun:test'
import { callTool, reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { defaultSuite, webSuites } from '../src/protocol/suites/index.ts'
import { upgradeWebSocket } from 'hono/bun'
import { sqliteJournal } from '../src/agents/adapters/sqlite/journal.ts'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'
import { machineCalls } from '../src/machines/calls.ts'
import type { MachineStore } from '../src/machines/port.ts'
import { assembleWica } from '../src/platform/assemble.ts'
import { inProcessWake } from '../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../src/platform/sqlite.ts'
import { sqliteSyncLog } from '../src/sync/adapters/sqlite/log.ts'
import { peopled } from './storage.ts'
import { memoryFiles } from './fixtures/memory-files.ts'
import { closed } from './auth/fake-sign-in.ts'

const at = new Date('2026-12-05T10:00:00.000Z')
const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
})

/** Pairs a machine named `name` as `id` for `owner`. */
async function pairMachine(store: MachineStore, owner: string, id: string, name: string) {
  const code = `CODE-${id}`
  await store.createPairing({
    id: `p-${id}`,
    code,
    secretHash: 'h',
    name,
    suite: 's',
    publicKey: `k-${id}`,
    description: null,
    callback: null,
    createdAt: at,
    expiresAt: new Date(at.getTime() + 60_000),
    machineId: null,
  })
  await store.approvePairing({ code, owner, machineId: id, now: at })
}

/** A server where Ada shares her machine `laptop` with Acme, of which Bob is a member. */
async function sharedLaptop() {
  const { db, close } = await peopled.sqlite()
  closing.push(close)
  const ports = sqlitePorts(db)
  await pairMachine(ports.machines, 'ada', 'm1', 'laptop')
  await ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: at })
  await ports.orgs.setMember('acme', { personId: 'ada', role: 'owner' })
  await ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  await ports.machines.setMachineVisibility(
    'ada',
    'm1',
    {
      level: 'organization',
      organizationId: 'acme',
    },
    new Date(0),
  )
  return { db, ports }
}

/** Bob's agent queues a command on `laptop` in the background while the machine is offline. */
async function queuedByBob() {
  const { db, ports } = await sharedLaptop()
  const model = scriptedModel((_request, n) =>
    n === 0
      ? callTool('c1', 'machines__run_command', {
          machine: 'laptop',
          command: 'rm -rf build',
          background: true,
        })
      : reply('Done.'),
  )
  const pending = new Set<Promise<unknown>>()
  const links = inProcessLinks()
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', signIn: closed } },
    now: () => new Date(),
    defaultModel: { id: 'scripted', port: model },
    quotas: { kind: 'none' },
    machines: { links },
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  await wica.agents.setPermissionRules('bob', [{ tool: 'machines__*', answer: 'allow' }])
  const created = await wica.agents.create('bob', { name: 'Builder' })
  if (!created.ok) throw new Error('no agent')
  await wica.agents.send('bob', created.value.id, [{ type: 'text', text: 'Clean the build.' }])
  for (let tries = 0; tries < 200; tries++) {
    const kept = await ports.machines.backgroundCalls()
    if (kept.ok && kept.value.length === 1) break
    await Bun.sleep(5)
  }
  const kept = await ports.machines.backgroundCalls()
  expect(kept.ok && kept.value.length).toBe(1)
  const received: string[] = []
  /** The machine connects, and runs whatever reaches it. */
  const attach = async () => {
    links.attach({
      machineId: 'm1',
      owner: 'ada',
      async call(_tool, input) {
        received.push(String(input['command']))
        return { content: [{ type: 'text', text: 'ran' }] }
      },
      // These tests forward nothing through the machine.
      forward: async () =>
        ({ ok: false, failure: { _tag: 'Failed', message: 'no forwarding here' } }) as const,
      pushLocalServers: () => undefined,
      close: () => undefined,
    })
    // The call asks whether its machine came back once a second.
    for (let tries = 0; tries < 300 && pending.size > 0; tries++) await Bun.sleep(10)
  }
  return { ports, received, attach }
}

test('a background call still runs on a machine its agent may use when it connects', async () => {
  const bob = await queuedByBob()
  await bob.attach()
  expect(bob.received).toEqual(['rm -rf build'])
})

test('a background call whose person became a viewer while it waited never reaches the machine', async () => {
  const bob = await queuedByBob()
  await bob.ports.orgs.setMember('acme', { personId: 'bob', role: 'viewer' })
  await bob.attach()
  expect(bob.received).toEqual([])
})

test('a background call on a machine made private while it waited never reaches the machine', async () => {
  const bob = await queuedByBob()
  await bob.ports.machines.setMachineVisibility('ada', 'm1', { level: 'private' }, new Date(0))
  await bob.attach()
  expect(bob.received).toEqual([])
})

test("a person's own endpoint keeps its name over a machine shared under the same name", async () => {
  const { ports } = await sharedLaptop()
  const calls = machineCalls({
    store: ports.machines,
    links: inProcessLinks(),
    now: () => at,
    organizationsOf: async () => ({ ok: true, value: ['acme'] }),
  })
  await ports.machines.putEndpoint({
    id: 'e1',
    owner: 'bob',
    name: 'laptop',
    url: 'https://bob.example/mcp',
    createdAt: at,
  })
  const found = await calls.find('bob', 'laptop')
  expect(found.ok && [found.value.kind, found.value.id]).toEqual(['endpoint', 'e1'])
  // Ada's machine stays reachable by its identifier.
  const byId = await calls.find('bob', 'm1')
  expect(byId.ok && [byId.value.kind, byId.value.id]).toEqual(['machine', 'm1'])
})

test('a name two shared machines carry reaches neither', async () => {
  const { ports } = await sharedLaptop()
  await pairMachine(ports.machines, 'carol', 'm2', 'laptop')
  await ports.orgs.setMember('acme', { personId: 'carol', role: 'member' })
  await ports.machines.setMachineVisibility(
    'carol',
    'm2',
    {
      level: 'organization',
      organizationId: 'acme',
    },
    new Date(0),
  )
  const calls = machineCalls({
    store: ports.machines,
    links: inProcessLinks(),
    now: () => at,
    organizationsOf: async () => ({ ok: true, value: ['acme'] }),
  })
  expect(await calls.find('bob', 'laptop')).toEqual({
    ok: false,
    failure: { _tag: 'UnknownMachine', machine: 'laptop' },
  })
})

test('nobody is asked about a command on the computer of Wica while its terminal is closed', async () => {
  for (const [shell, asked] of [
    [false, 'deny'],
    [true, 'pending'],
  ] as const)
    for (const machine of ['laptop', 'm1']) {
      const { db, ports } = await sharedLaptop()
      const links = inProcessLinks()
      const wica = assembleWica({
        ports,
        agentsStorage: sqliteAgentsStorage(db),
        files: memoryFiles(),
        wake: inProcessWake(),
        upgradeWebSocket,
        auth: { mode: { kind: 'sign-in', signIn: closed } },
        now: () => new Date(),
        defaultModel: {
          id: 'scripted',
          port: scriptedModel((_request, n) =>
            n === 0
              ? callTool('c1', 'machines__run_command', { machine, command: 'ls' })
              : reply('Done.'),
          ),
        },
        quotas: { kind: 'none' },
        machines: {
          links,
          routes: {
            host: links,
            suites: webSuites,
            suite: defaultSuite,
            computer: {
              machine: () => 'm1',
              view: () => ({ account: 'ada', shell, folders: [] }),
              folder: () => null,
              openFolder: () => null,
              closeFolder: () => null,
              setShell: () => null,
            },
          },
        },
      })
      const created = await wica.agents.create('ada', { name: 'Builder' })
      if (!created.ok) throw new Error('no agent')
      const { id } = created.value
      await wica.agents.send('ada', id, [{ type: 'text', text: 'List the files.' }])
      const answer = async () =>
        (await sqliteJournal(db, sqliteSyncLog).read(id)).find((i) => i.kind === 'permission')
      for (let tries = 0; tries < 200 && !(await answer()); tries++) await Bun.sleep(5)
      expect(await answer()).toMatchObject({ answer: asked })
    }
})
