// A model server's key goes through a machine only for someone who may manage it (ADR 0054):
// a person's key through that person's machine, an organization's through the machine of a member
// who manages the organization's secrets, the instance's through the machine of one of its
// administrators, checked when the server is given its machine and again
// at each request. Wica is assembled as a platform assembles it, with the real authorization and
// the real forwarding; the machines are in-process links whose forwarding hands each request to a
// fake model server, and Wica's own way out reaches nothing.

import { afterEach, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket } from 'hono/bun'
import { hashToken } from '../../src/auth/tokens.ts'
import { inProcessLinks } from '../../src/machines/adapters/in-process/links.ts'
import type { MachineConnection, MachineStore } from '../../src/machines/port.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { databases } from '../storage.ts'
import { chatText, fakeNet, json } from './fake-net.ts'

const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)))
const at = new Date('2026-12-16T10:00:00.000Z')
const SERVER = 'http://100.80.210.91:8080'
const closing: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0).toReversed()) await close()
})

const nowhere = (async () => {
  throw new TypeError('fetch failed: Wica reaches this server only through a machine')
}) as unknown as typeof fetch

async function pairMachine(store: MachineStore, owner: string, id: string) {
  const code = `CODE-${id}`
  await store.createPairing({
    id: `p-${id}`,
    code,
    secretHash: 'h',
    name: `${owner}-laptop`,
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

/**
 * Acme has Ada as its admin, Bob as a member and Vic as a viewer, who may not use its secrets.
 * Each has a machine, `m-<name>`, which Bob and Vic share with Acme. Each request a machine
 * forwards is written in `through` as `<machine> <method> <path> <authorization>`.
 */
async function setUp() {
  const { db, close } = await databases.sqlite()
  closing.push(close)
  const net = fakeNet({
    [`GET ${SERVER}/v1/models`]: () => json({ data: [{ id: 'qwen3-coder' }] }),
    [`POST ${SERVER}/v1/chat/completions`]: () => chatText('From the laptop.'),
  })
  const ports = sqlitePorts(db)
  const links = inProcessLinks()
  const pending = new Set<Promise<unknown>>()
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', methods: [] } },
    now: () => new Date(),
    defaultModel: { id: 'scripted', port: scriptedModel(() => reply('Scripted.')) },
    modelFetch: nowhere,
    quotas: { kind: 'none' },
    secrets: createSecrets({
      store: ports.secrets,
      masterKey: environmentMasterKey({ current: MASTER_KEY }),
      now: () => new Date(),
      fetch: nowhere,
    }),
    machines: { links },
    background: (work) => {
      const tracked = work.catch(() => undefined).finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  closing.push(() => wica.close())
  await ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: at })
  await ports.orgs.setMember('acme', { personId: 'ada', role: 'admin' })
  await ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  await ports.orgs.setMember('acme', { personId: 'vic', role: 'viewer' })
  const through: string[] = []
  for (const owner of ['ada', 'bob', 'vic']) {
    const machineId = `m-${owner}`
    await pairMachine(ports.machines, owner, machineId)
    if (owner !== 'ada')
      await ports.machines.setMachineVisibility(owner, machineId, {
        level: 'organization',
        organizationId: 'acme',
      })
    const connection: MachineConnection = {
      machineId,
      owner,
      call: async () => ({ content: [] }),
      async forward(request) {
        const headers = new Headers(
          request.headers.map(([name, value]) => [name, value] as [string, string]),
        )
        const path = new URL(request.url).pathname
        through.push(`${machineId} ${request.method} ${path} ${headers.get('authorization')}`)
        const response = await net.fetch(
          new Request(request.url, {
            method: request.method,
            headers,
            body: request.body,
            duplex: 'half',
          } as RequestInit),
        )
        return {
          ok: true,
          value: {
            status: response.status,
            statusText: response.statusText,
            headers: [...response.headers],
            body: response.body ?? new ReadableStream({ start: (c) => c.close() }),
          },
        }
      },
      pushLocalServers: () => undefined,
      close: () => undefined,
    }
    links.attach(connection)
  }

  async function person(personId: string) {
    await ports.auth.people.create({ id: personId, name: personId, at })
    const token = `wica_key_${personId}`
    await ports.auth.apiKeys.create({
      id: `key-${personId}`,
      name: 'tests',
      rights: ['wica'],
      createdAt: at,
      personId,
      tokenHash: await hashToken(token),
    })
    return async (method: string, path: string, body?: unknown) => {
      const response = await wica.app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      const text = await response.text()
      return {
        status: response.status,
        body: text === '' ? null : (JSON.parse(text) as Record<string, unknown>),
      }
    }
  }

  /** Has `personId`'s agent, spending for `organizationId`, call `model` once. */
  async function call(personId: string, model: string, organizationId: string | null) {
    const agent = await wica.agents.create(personId, {
      name: `Agent ${Math.random()}`,
      model,
      organizationId,
    })
    if (!agent.ok) throw new Error(JSON.stringify(agent.failure))
    await wica.agents.send(personId, agent.value.id, [{ type: 'text', text: 'Hello.' }])
    while (pending.size > 0) await Promise.all(pending)
  }

  return { ports, through, person, call }
}

const server = (machine: string, key?: string) => ({
  name: 'Llama',
  baseUrl: `${SERVER}/v1`,
  api: 'chat-completions',
  machine,
  ...(key === undefined ? {} : { key }),
})
const ACME_SERVERS = '/api/models/access/organizations/acme/servers'

test("an organization's server key goes only through the machine of someone who manages the organization's secrets", async () => {
  const t = await setUp()
  const ada = await t.person('ada')
  await t.person('vic')
  // Ada may use Vic's machine, which Vic shares with Acme, but Vic is a viewer of Acme.
  const refused = await ada('POST', ACME_SERVERS, server('m-vic', 'acme-key'))
  expect(refused.status).toBe(403)
  expect(refused.body).toEqual({
    error: 'SecretWithheld',
    reason:
      'Wica does not send this key or sign-in through the machine vic-laptop, because the person whose machine it is does not manage it.',
  })
  expect(t.through).toEqual([])
  // Bob, a member, may use Acme's secrets but not manage them: the key does not go through his
  // machine either (ADR 0054).
  await t.person('bob')
  const member = await ada('POST', ACME_SERVERS, server('m-bob', 'acme-key'))
  expect(member.status).toBe(403)
  expect(member.body?.['error']).toBe('SecretWithheld')
  expect(t.through).toEqual([])
  // As an admin of Acme, Bob manages its secrets: the key goes through his machine.
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'admin' })
  const added = await ada('POST', ACME_SERVERS, server('m-bob', 'acme-key'))
  expect(added.status).toBe(201)
  expect(t.through[0]).toBe('m-bob GET /v1/models Bearer acme-key')
})

test("a person's own server key goes through their own machine, for them and for their agent", async () => {
  const t = await setUp()
  const ada = await t.person('ada')
  const added = await ada('POST', '/api/models/access/person/servers', server('m-ada', 'ada-key'))
  expect(added.status).toBe(201)
  expect(t.through[0]).toBe('m-ada GET /v1/models Bearer ada-key')
  await t.call('ada', `${added.body?.['id'] as string}/qwen3-coder`, null)
  expect(t.through).toContain('m-ada POST /v1/chat/completions Bearer ada-key')
})

test("a person who stops managing the organization's secrets stops carrying its server key at the next request", async () => {
  const t = await setUp()
  const ada = await t.person('ada')
  await t.person('bob')
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'admin' })
  const added = await ada('POST', ACME_SERVERS, server('m-bob', 'acme-key'))
  expect(added.status).toBe(201)
  const model = `${added.body?.['id'] as string}/qwen3-coder`
  await t.call('ada', model, 'acme')
  expect(t.through).toContain('m-bob POST /v1/chat/completions Bearer acme-key')

  // Bob becomes a member of Acme, who uses its secrets without managing them: his machine stays
  // shared, but no longer carries Acme's key.
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  t.through.length = 0
  await t.call('ada', model, 'acme')
  expect(t.through).toEqual([])
})

test("the instance's server key goes only through the machine of someone who administers the instance", async () => {
  const t = await setUp()
  const ada = await t.person('ada')
  await t.person('bob')
  await t.ports.orgs.setInstanceAdmin('ada', true)
  const INSTANCE_SERVERS = '/api/models/access/instance/servers'
  // Bob administers Acme, and so manages Acme's secrets, but not the instance's: the instance's
  // key does not go through his machine (ADR 0054).
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'admin' })
  const refused = await ada('POST', INSTANCE_SERVERS, server('m-bob', 'instance-key'))
  expect(refused.status).toBe(403)
  expect(refused.body?.['error']).toBe('SecretWithheld')
  expect(t.through).toEqual([])
  // Ada administers the instance: the key goes through her machine.
  const added = await ada('POST', INSTANCE_SERVERS, server('m-ada', 'instance-key'))
  expect(added.status).toBe(201)
  expect(t.through[0]).toBe('m-ada GET /v1/models Bearer instance-key')
})
