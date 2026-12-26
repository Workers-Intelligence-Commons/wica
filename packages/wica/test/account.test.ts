// The person's own account through the published client: who they are and their roles, their
// name, their API keys, their answers and gifts to the commons (ADR 0015), and everything the
// account holds as one file.

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { createWicaClient, type WicaClient } from '@workers-intelligence-commons/wica-client'
import type { ConsentText, Instance } from '../src/consent/port.ts'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'
import { recordingOpenAi } from './models/fake-net.ts'
import { accountIn } from './fixtures/unzip.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

const terms: ConsentText = { id: 'terms', version: '1', title: 'Terms', body: 'The terms.' }
const contribution: ConsentText = { id: 'contribution', version: '1', title: 'Give', body: 'CC0' }
const official: Instance = { kind: 'official', texts: [terms], contribution }
const faux = recordingOpenAi()

let wica: RunningWica
let client: WicaClient
let cookie: string

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Noted.'), {
    secrets: true,
    instance: official,
    models: { fetch: faux.fetch },
  })
  cookie = await wica.launch()
  client = createWicaClient({
    url: wica.url,
    fetch: (request) => {
      request.headers.set('cookie', cookie)
      return fetch(request)
    },
  })
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

test('the account shows its name, whether it administers the instance, and its roles', async () => {
  // The one person of a local Wica administers it (ADR 0040).
  expect(value(await client.me())).toEqual({
    id: 'local',
    name: 'Ada',
    administrator: true,
    signedInAt: expect.any(String),
    setupEndedAt: null,
    theme: null,
    organizations: [],
  })
  await wica.ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
  await wica.ports.orgs.setMember('acme', { personId: 'local', role: 'member' })
  await wica.ports.orgs.setInstanceAdmin('local', true)
  value(await client.rename('Ada Lovelace'))
  expect(value(await client.me())).toEqual({
    id: 'local',
    name: 'Ada Lovelace',
    administrator: true,
    signedInAt: expect.any(String),
    setupEndedAt: null,
    theme: null,
    organizations: [{ id: 'acme', name: 'Acme', role: 'member' }],
  })
})

test('setup ends once, finished or skipped, and stays ended', async () => {
  const ended = value(await client.endSetup())
  expect(ended.setupEndedAt).toEqual(expect.any(String))
  const again = value(await client.endSetup())
  expect(again.setupEndedAt).toBe(ended.setupEndedAt)
  expect(value(await client.me()).setupEndedAt).toBe(ended.setupEndedAt)
})

test('API keys are listed, created with their token shown once, renamed and revoked', async () => {
  const created = value(await client.createApiKey({ name: 'script', rights: ['agents'] }))
  expect(created.token).toStartWith('wica_')
  expect(created.key).toMatchObject({ name: 'script', rights: ['agents'] })
  value(await client.renameApiKey(created.key.id, 'backup script'))
  expect(value(await client.apiKeys()).keys).toEqual([
    expect.objectContaining({ id: created.key.id, name: 'backup script' }),
  ])
  expect(JSON.stringify(value(await client.apiKeys()))).not.toContain(created.token)
  value(await client.revokeApiKey(created.key.id))
  expect(value(await client.apiKeys()).keys).toEqual([])
})

test("the account's answers, its gifts to the commons, and everything it holds in one file", async () => {
  expect(value(await client.consentAnswers())).toEqual({ answers: [] })
  value(await client.acceptConsent('terms', { version: '1' }))
  value(await client.setContributor({ on: true, version: '1' }))
  const answers = value(await client.consentAnswers()).answers
  expect(answers.map((a) => [a.consentId, a.version])).toEqual([
    ['contribution', '1'],
    ['terms', '1'],
  ])

  const agent = value(await client.createAgent({ name: 'Diary' }))
  value(await client.send(agent.id, { parts: [{ type: 'text', text: 'Dear diary' }] }))
  await wica.settle()
  value(await client.contribute(agent.id))
  expect(value(await client.contributions()).contributions).toEqual([
    expect.objectContaining({ conversationId: agent.id, version: '1' }),
  ])
  value(await client.connectModelKey('openai', { key: 'sk-very-secret' }))
  value(
    await client.addSkill({ name: 'diary', description: 'Keep a diary.', body: 'Write daily.' }),
  )

  // Bob, a member of Acme like Ada, shares his own Connector with Acme: it is not Ada's.
  const at = new Date()
  await wica.ports.connectors.create({
    id: 'bobs-notes',
    name: 'bobs-notes',
    url: 'https://notes.example/mcp',
    catalogId: null,
    machineId: null,
    placement: {
      owner: { kind: 'person', personId: 'bob' },
      visibility: { level: 'organization', organizationId: 'acme' },
    },
    accounts: [
      {
        id: 'bobs-account',
        connectorId: 'bobs-notes',
        label: 'bobs-notes',
        auth: 'none',
        status: 'ready',
        client: null,
        createdBy: 'bob',
        createdAt: at,
        updatedAt: at,
      },
    ],
    createdBy: 'bob',
    createdAt: at,
    updatedAt: at,
  })

  const file = await accountIn(value(await client.exportData()))
  const text = JSON.stringify(file)
  expect(text).not.toContain('bobs-notes')
  expect(file['account']).toMatchObject({ id: 'local', name: 'Ada Lovelace' })
  expect(text).toContain('Dear diary')
  expect(text).toContain('Noted.')
  expect(text).toContain(faux.secretName)
  expect(text).toContain('Write daily.')
  expect(text).not.toContain('sk-very-secret')
  expect(file['contributions']).toEqual([expect.objectContaining({ conversationId: agent.id })])
})

test('a guest has no account to read', async () => {
  const guest = (await (await fetch(`${wica.url}/auth/guests`, { method: 'POST' })).json()) as {
    id: string
    secret: string
  }
  const response = await fetch(`${wica.url}/api/me`, {
    headers: { 'x-wica-guest': `${guest.id}.${guest.secret}` },
  })
  expect(response.status).toBe(403)
  const setup = await fetch(`${wica.url}/api/me/setup`, {
    method: 'POST',
    headers: { 'x-wica-guest': `${guest.id}.${guest.secret}` },
  })
  expect(setup.status).toBe(403)
})

test('a guest who signs in keeps their conversations, and the guest key is gone', async () => {
  const guest = (await (await fetch(`${wica.url}/auth/guests`, { method: 'POST' })).json()) as {
    id: string
    secret: string
  }
  const asGuest = (path: string, init: RequestInit = {}) =>
    fetch(`${wica.url}${path}`, {
      ...init,
      headers: {
        'x-wica-guest': `${guest.id}.${guest.secret}`,
        'content-type': 'application/json',
      },
    })
  const started = await asGuest('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({ title: 'Asked as a guest' }),
  })
  const conversation = (await started.json()) as { id: string }
  expect(value(await client.takeGuestConversations(guest))).toEqual({ conversations: 1 })
  expect((await asGuest('/api/conversations')).status).toBe(401)
  const mine = value(await client.searchConversations('guest')).conversations
  expect(mine.map((t) => t.id)).toEqual([conversation.id])
  const again = await client.takeGuestConversations(guest)
  expect(again.ok ? null : again.failure._tag).toBe('Forbidden')
})
