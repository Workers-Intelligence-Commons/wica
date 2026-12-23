// Setup paid for by an organization, through the whole of Wica: the house crab speaks at once with
// a model an organization of the person pays for, never with the instance's, the Wicamarades it
// makes work for that organization, and nobody of the organization reads what the person tells it.

import { afterEach, expect, test } from 'bun:test'
import type { ConversationView } from '@workers-intelligence-commons/wica-client'
import { conversationStream, indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { sqliteJournal } from '../../src/agents/adapters/sqlite/journal.ts'
import { WELCOME } from '../../src/agents/house.ts'
import { asPerson } from '../../src/authz/port.ts'
import type { Owner } from '../../src/orgs/port.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'
import { recordingOpenAi } from '../models/fake-net.ts'

let t: Whole
let openAi: ReturnType<typeof recordingOpenAi>
afterEach(async () => {
  await t?.close()
})

/**
 * Bob, a member of Acme and of Globex. Ada administers this Wica and owns both. The instance has a
 * model of its own and a key for OpenAI, which must never pay for setup.
 */
async function wica() {
  openAi = recordingOpenAi()
  t = await whole({ modelFetch: openAi.fetch })
  await t.ports.orgs.createOrganization({ id: 'globex', name: 'Globex', createdAt: t.now() })
  await t.ports.orgs.setMember('globex', { personId: 'ada', role: 'owner' })
  await t.ports.orgs.setMember('globex', { personId: 'bob', role: 'member' })
  await pays({ kind: 'instance' }, 'instance-key')
}
const pays = (owner: Owner, key: string) =>
  t.secrets.write({ owner, name: openAi.secretName }, { kind: 'key', key })
const acme = { kind: 'organization', organizationId: 'acme' } as const
const globex = { kind: 'organization', organizationId: 'globex' } as const
const bob = { kind: 'person', personId: 'bob' } as const

const does = async <A>(name: string, input: object, who = 'bob') =>
  (await t.wica.services.byPerson(asPerson(who), name, input)) as A
type Opened = { readonly conversation: ConversationView; readonly talks: boolean }
const open = async (organizationId?: string) => {
  const input = organizationId === undefined ? {} : { organizationId }
  const opened = await does<Opened>('open_setup_conversation', input)
  await t.settle()
  return { ...opened, payer: opened.conversation.organizationId }
}
const texts = async (id: string) =>
  (await sqliteJournal(t.db, sqliteSyncLog).read(id)).flatMap((item) =>
    item.kind === 'text' ? [item.text] : [],
  )

test("an organization's model talks at once, asks for no provider, and what it makes works for the organization", async () => {
  await wica()
  await pays(acme, 'acme-key')
  const opened = await open()
  expect(opened).toMatchObject({ talks: true, payer: 'acme' })
  const { id } = opened.conversation
  expect(await texts(id)).toEqual(['From the provider.'])
  expect(await texts(id)).not.toContain(WELCOME)
  await does('send_to_conversation', { conversation: id, text: 'I run the ovens at night.' })
  await t.settle()
  expect(openAi.keys).toEqual(['acme-key', 'acme-key'])
  expect(t.model.requests).toHaveLength(0)

  // Made by the crab, which names no organization, the Wicamarade is Acme's.
  await t.wica.services.call(await t.caller(id, 'c1'), 'create_agent', { name: 'Night shift' })
  const theirs = await t.wica.agents.list('bob')
  expect(theirs.ok && theirs.value.map((a) => [a.title, a.organizationId])).toEqual([
    ['Night shift', 'acme'],
  ])
})

test('what the person tells the crab is read by nobody else, not even who administers the organization and this Wica', async () => {
  await wica()
  await pays(acme, 'acme-key')
  const { id } = (await open()).conversation
  await does('send_to_conversation', { conversation: id, text: 'My secret is sourdough.' })
  await t.settle()
  expect(JSON.stringify(await does('read_messages', { conversation: id }))).toContain('sourdough')
  for (const [name, input] of [
    ['read_messages', { conversation: id }],
    ['read_conversation_details', { conversation: id }],
    ['send_to_conversation', { conversation: id, text: 'Hello' }],
    ['find_conversations', { query: 'sourdough' }],
    ['find_conversations', { query: 'Setting up' }],
  ] as const) {
    const answer = await does<unknown>(name, input, 'ada').catch((refused: unknown) => refused)
    expect(JSON.stringify(answer) + String(answer)).not.toMatch(/sourdough|Setting up Wica/u)
  }
  // The streams the interface reads are refused to her too, and open to him.
  const status = async (who: string, stream: string) => {
    const headers = await signedIn(t.ports.auth, who)
    const path = `/api/streams/${encodeURIComponent(stream)}`
    return (await t.wica.app.request(path, { headers })).status
  }
  for (const stream of [conversationStream(id), indexStream('bob')]) {
    expect(await status('bob', stream)).toBe(200)
    expect(await status('ada', stream)).toBe(403)
  }
})

test("the person's own model comes first, and an organization they are in comes before another", async () => {
  await wica()
  await pays(acme, 'acme-key')
  await pays(globex, 'globex-key')
  expect(await open('globex')).toMatchObject({ talks: true, payer: 'globex' })
  expect(await open('acme')).toMatchObject({ talks: true, payer: 'acme' })
  // An organization they are not in pays for nothing.
  expect((await open('initech')).payer).not.toBe('initech')
  await pays(bob, 'bob-key')
  expect(await open('acme')).toMatchObject({ talks: true, payer: null })
})

test('with only the instance to pay, or where the person only reads, the crab asks for a provider', async () => {
  await wica()
  expect(await open()).toMatchObject({ talks: false, payer: null })
  await pays(acme, 'acme-key')
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'viewer' })
  const refused = await open('acme')
  expect(refused).toMatchObject({ talks: false, payer: null })
  expect(await texts(refused.conversation.id)).toEqual([WELCOME])
  expect(openAi.keys).toEqual([])
  expect(t.model.requests).toHaveLength(0)

  // Once they may work for Acme, its model takes the same conversation over; once Acme no longer
  // pays, the conversation is theirs again, to connect a provider of their own.
  await t.ports.orgs.setMember('acme', { personId: 'bob', role: 'member' })
  expect(await open()).toMatchObject({ talks: true, payer: 'acme' })
  await t.secrets.remove({ owner: acme, name: openAi.secretName })
  expect(await open()).toMatchObject({ talks: false, payer: null })
})
