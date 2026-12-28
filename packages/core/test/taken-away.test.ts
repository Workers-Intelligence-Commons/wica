// What is under way when an access is taken away stops at once (ADR 0082): the stream someone has
// open, the command that runs for them on a machine, and the message of theirs that waits its turn.

import { afterEach, expect, test } from 'bun:test'
import { callTool, reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'
import type { MachineConnection } from '../src/machines/port.ts'
import { assembleWica } from '../src/platform/assemble.ts'
import { inProcessWake } from '../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../src/platform/sqlite.ts'
import { closed } from './auth/fake-sign-in.ts'
import { acquainted } from './fixtures/contacts.ts'
import { memoryFiles } from './fixtures/memory-files.ts'
import { arrive } from './fixtures/signed-in.ts'
import { peopled } from './storage.ts'
import { yolo } from './yolo.ts'

/** Far under the 30 seconds after which each of them asks again by itself. */
const AT_ONCE_MS = 5_000

type ToolResult = Awaited<ReturnType<MachineConnection['call']>>

const closing: (() => unknown)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).toReversed()) await close()
})

/** Resolves once `holds`; fails when it does not hold at once. */
async function soon(holds: () => boolean | Promise<boolean>, what: string): Promise<void> {
  const until = Date.now() + AT_ONCE_MS
  while (Date.now() < until) {
    if (await holds()) return
    await Bun.sleep(10)
  }
  throw new Error(`not at once: ${what}`)
}

/** Ada administers Acme, where Bob is a member, and her machine `laptop` is Acme's to use. */
async function served(script: Parameters<typeof scriptedModel>[0]) {
  const { db, close } = await peopled.sqlite()
  closing.push(close)
  const ports = sqlitePorts(db)
  const at = new Date()
  await ports.machines.createPairing({
    id: 'p1',
    code: 'AAAA-BBBB',
    secretHash: 'h',
    name: 'laptop',
    suite: 's',
    publicKey: 'k',
    description: null,
    callback: null,
    createdAt: at,
    expiresAt: new Date(at.getTime() + 60_000),
    machineId: null,
  })
  await ports.machines.approvePairing({ code: 'AAAA-BBBB', owner: 'ada', machineId: 'm1', now: at })
  await ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: at })
  await ports.orgs.setMember('acme', { personId: 'ada', role: 'owner' })
  await ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  const links = inProcessLinks()
  const pending = new Set<Promise<unknown>>()
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', signIn: closed } },
    now: () => new Date(),
    defaultModel: { id: 'scripted', port: scriptedModel(script) },
    quotas: { kind: 'none' },
    machines: {
      links,
      routes: { host: links, suites: {} as never, suite: { id: 's' } as never },
    },
    background: (work) => {
      const tracked = work.catch(() => undefined).finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    websocket,
    fetch: (request, bun) => wica.app.fetch(request, { server: bun }),
  })
  closing.push(async () => {
    await server.stop(true)
    while (pending.size > 0) await Promise.all(pending)
  })
  const headers = { ada: await arrive(ports.auth, 'ada'), bob: await arrive(ports.auth, 'bob') }
  const origin = `http://127.0.0.1:${server.port}`
  const as = async (person: 'ada' | 'bob', method: string, path: string, body?: unknown) => {
    const answer = await fetch(`${origin}${path}`, {
      method,
      headers: { ...headers[person], 'content-type': 'application/json', origin },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await answer.text()
    return { status: answer.status, body: text === '' ? null : JSON.parse(text) }
  }
  const made = async (person: 'ada' | 'bob') => {
    const created = await wica.agents.create(person, { name: 'Builder' })
    if (!created.ok) throw new Error('no agent')
    return created.value.id
  }
  return { wica, ports, links, as, made, headers, origin }
}
type Served = Awaited<ReturnType<typeof served>>

/** The machine is there, and `run` is what it does with a call. */
const laptop = (t: Served, run: (signal?: AbortSignal) => Promise<ToolResult>) =>
  t.links.attach({
    machineId: 'm1',
    owner: 'ada',
    call: (_tool, _input, signal) => run(signal),
    forward: async () =>
      ({ ok: false, failure: { _tag: 'Failed', message: 'no forwarding here' } }) as const,
    pushLocalServers: () => undefined,
    close: () => undefined,
  })

const withBob = { with: { kind: 'person', id: 'bob' } }
const withAcme = { with: { kind: 'organization', id: 'acme' } }

/** Opens the stream of the conversation as Bob; `closed` says why once the server closed it. */
async function readingAsBob(t: Served, conversation: string) {
  const stream = encodeURIComponent(conversationStream(conversation))
  const socket = new WebSocket(`${t.origin.replace('http', 'ws')}/api/streams/${stream}/socket`, {
    headers: { ...t.headers.bob, origin: t.origin },
  } as never)
  closing.push(() => socket.close())
  const heard: { readonly t: string; readonly reason?: string }[] = []
  socket.addEventListener('message', ({ data }) => heard.push(JSON.parse(String(data))))
  await new Promise((opened, failed) => {
    socket.addEventListener('open', opened)
    socket.addEventListener('error', failed)
  })
  socket.send(JSON.stringify({ t: 'open', attempt: 1, after: null }))
  await soon(() => heard.length > 0, 'the stream opens')
  expect(heard.some(({ t: kind }) => kind === 'closed')).toBe(false)
  return { closed: () => heard.find(({ t: kind }) => kind === 'closed')?.reason }
}

test('the stream someone reads closes as the access of the person is taken away', async () => {
  const t = await served(() => reply('Noted.'))
  const agent = await t.made('ada')
  const path = `/api/access/agent/${agent}`
  expect((await t.as('ada', 'PUT', path, { ...withBob, level: 'see' })).status).toBe(204)
  const reading = await readingAsBob(t, agent)
  expect((await t.as('ada', 'DELETE', path, withBob)).status).toBe(204)
  await soon(() => reading.closed() === 'forbidden', 'the stream closes')
})

test('the stream closes for someone who leaves the organization it was shared with', async () => {
  const t = await served(() => reply('Noted.'))
  const agent = await t.made('ada')
  const path = `/api/access/agent/${agent}`
  expect((await t.as('ada', 'PUT', path, { ...withAcme, level: 'see' })).status).toBe(204)
  const reading = await readingAsBob(t, agent)
  const left = await t.as('ada', 'DELETE', '/api/admin/organizations/acme/members/bob')
  expect(left.status).toBeLessThan(300)
  await soon(() => reading.closed() === 'forbidden', 'the stream closes')
})

for (const background of [false, true])
  test(`a command that runs${background ? ' in the background' : ''} stops as the machine is taken away`, async () => {
    const t = await served((_request, n) =>
      n === 0
        ? callTool('c1', 'machines__run_command', {
            machine: 'laptop',
            command: 'make',
            background,
          })
        : reply('Done.'),
    )
    let stopped = false
    let running = false
    laptop(t, (signal) => {
      running = true
      return new Promise((_, reject) => {
        signal?.addEventListener('abort', () => {
          stopped = true
          reject(new Error('stopped'))
        })
      })
    })
    const shared = { ...withBob, level: 'use' }
    expect((await t.as('ada', 'PUT', '/api/access/machine/m1', shared)).status).toBe(204)
    await yolo(t.ports, 'bob')
    const agent = await t.made('bob')
    await t.wica.agents.send('bob', agent, [{ type: 'text', text: 'Build it.' }])
    await soon(() => running, 'the command starts')
    expect((await t.as('ada', 'DELETE', '/api/access/machine/m1', withBob)).status).toBe(204)
    await soon(() => stopped, 'the command stops')
    await soon(async () => {
      const { body } = await t.as('bob', 'GET', `/api/conversations/${agent}/messages`)
      return JSON.stringify(body).includes('may no longer use this machine')
    }, 'the Wicamarade learns why')
  })

test('a message that waits its turn is never answered once its author lost the access', async () => {
  const asked: string[] = []
  const t = await served((request, n) => {
    asked.push(JSON.stringify(request))
    return n === 0
      ? callTool('c1', 'machines__run_command', { machine: 'laptop', command: 'make' })
      : reply('Noted.')
  })
  let made: (() => void) | null = null
  laptop(t, () => new Promise((resolve) => (made = () => resolve({ content: [] }))))
  await yolo(t.ports, 'ada')
  const agent = await t.made('ada')
  const path = `/api/access/agent/${agent}`
  await t.as('ada', 'PUT', path, { ...withBob, level: 'use' })
  const messages = `/api/conversations/${agent}/messages`
  await t.as('ada', 'POST', messages, { text: 'First' })
  await soon(() => made !== null, 'the first turn is under way')
  expect((await t.as('bob', 'POST', messages, { text: 'And mine' })).status).toBeLessThan(300)
  expect((await t.as('ada', 'DELETE', path, withBob)).status).toBe(204)
  ;(made as (() => void) | null)?.()
  await soon(() => asked.length > 1, 'the first turn goes on')
  await t.wica.agents.drain(agent)
  expect(asked.filter((request) => request.includes('And mine'))).toEqual([])
})

test('what someone shares at the very moment their access is taken away is not shared', async () => {
  const { db, close } = await peopled.sqlite()
  closing.push(close)
  const ports = sqlitePorts(db)
  const at = new Date()
  await ports.auth.people.create({ id: 'dora', name: 'dora', at })
  await acquainted(ports, 'bob', 'dora')
  await ports.skills.create({
    id: 's1',
    name: 'letters',
    description: 'Writes letters.',
    body: 'Write them down.',
    placement: { owner: { kind: 'person', personId: 'ada' }, visibility: { level: 'private' } },
    createdBy: 'ada',
    createdAt: at,
    updatedAt: at,
  } as never)
  const bob = { kind: 'person', personId: 'bob' } as const
  const giving = { to: bob, level: 'manage', givenBy: 'ada', givenAt: at } as const
  const { give, take } = ports.access
  /** Bob gives Dora the skill, while Ada takes it away from him just before or after it is written. */
  for (const moment of ['before', 'after'] as const) {
    expect(await give('skill', 's1', giving)).toMatchObject({ ok: true })
    const wica = assembleWica({
      ports: {
        ...ports,
        access: {
          ...ports.access,
          async give(...asked) {
            if (moment === 'before') await take('skill', 's1', bob)
            const given = await give(...asked)
            if (moment === 'after') await take('skill', 's1', bob)
            return given
          },
        },
      },
      agentsStorage: sqliteAgentsStorage(db),
      files: memoryFiles(),
      wake: inProcessWake(),
      upgradeWebSocket,
      auth: { mode: { kind: 'sign-in', signIn: closed } },
      now: () => new Date(),
      defaultModel: { id: 'scripted', port: scriptedModel(() => reply('ok')) },
      quotas: { kind: 'none' },
    })
    const answer = await wica.app.request('http://localhost/api/access/skill/s1', {
      method: 'PUT',
      headers: {
        ...(await arrive(ports.auth, 'bob')),
        'content-type': 'application/json',
        origin: 'http://localhost',
      },
      body: JSON.stringify({ with: { kind: 'person', id: 'dora' }, level: 'manage' }),
    })
    expect(answer.status).toBe(403)
    expect(await ports.access.of('skill', 's1')).toEqual({ ok: true, value: [] })
  }
})
