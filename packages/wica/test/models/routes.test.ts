// Access to models through the published client against a real server (ADR 0008, 0022): the
// models the composer offers, the providers each level connects, keys, subscription sign-ins that
// show a code to paste, and the model a message names.

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import {
  createWicaClient,
  type ModelAccessOwner,
  type ModelSignInEvent,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { SUBSCRIPTION_WARNING, TERMS_NOTICE } from '../../src/models/port.ts'
import { type RunningWica, startSinglePersonWica } from '../fixtures/wica.ts'
import { fakeSubscription, GOOD_CODE, recordingProvider } from './fake-provider.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const tagOf = (result: { ok: true } | { ok: false; failure: { _tag: string } }) =>
  result.ok ? 'ok' : result.failure._tag

const subscription = fakeSubscription()
const faux = recordingProvider({ oauth: subscription.oauth })
const fauxId = faux.provider.id

let wica: RunningWica
let client: WicaClient

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Done.'), {
    secrets: true,
    providers: [faux.provider],
  })
  const cookie = await wica.launch()
  // The one person of a local Wica administers it (ADR 0040); these tests name them when needed.
  await wica.ports.orgs.forgetInstanceAdmin('local')
  client = createWicaClient({
    url: wica.url,
    fetch: (request) => {
      request.headers.set('cookie', cookie)
      return fetch(request)
    },
    webSocket: (url) => new WebSocket(url, { headers: { cookie } } as never),
  })
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

/** Runs a sign-in, answering each prompt with what `answers` gives, and returns its events. */
async function signIn(
  answers: (prompt: Extract<ModelSignInEvent, { type: 'prompt' }>) => string,
  owner?: ModelAccessOwner,
  beforeAnswer: () => Promise<unknown> = async () => undefined,
): Promise<ModelSignInEvent[]> {
  const events: ModelSignInEvent[] = []
  let id = ''
  for await (const event of value(await client.signInModel(fauxId, owner))) {
    events.push(event)
    if (event.type === 'started') id = event.signInId
    if (event.type === 'prompt') {
      await beforeAnswer()
      value(await client.answerModelSignIn(id, answers(event)))
    }
  }
  return events
}

/** The person of the single-person instance. */
async function adaId(): Promise<string> {
  const people = value(await wica.ports.auth.people.list())
  const id = people[0]?.id
  if (id === undefined) throw new Error('no person')
  return id
}

describe('access to models through the client', () => {
  test('with no access, the composer offers the Test models, which an agent naming none calls', async () => {
    const models = value(await client.models())
    expect(models.default).toBe('test/replies')
    expect(models.models.map((m) => m.id)).toEqual(['test/replies', 'test/tools', 'test/questions'])
    for (const model of models.models) {
      expect(model.provider).toEqual({ id: 'test', name: 'Test', logo: null })
      expect(model.reasoningLevels.length).toBeGreaterThan(0)
      expect(model.contextSize).toBeGreaterThan(0)
      expect(model.access).toBeNull()
    }
  })

  test('each level lists every provider, the ways to connect it, and the notice about its terms', async () => {
    const access = value(await client.modelAccess())
    expect(access.notice).toBe(TERMS_NOTICE)
    expect(access.providers).toEqual([
      {
        id: fauxId,
        name: 'Faux',
        logo: null,
        apiKey: { name: 'Faux key', settings: [] },
        signIn: { name: 'Faux (subscription)', subscription: true },
        connection: null,
      },
      {
        id: 'test',
        name: 'Test',
        logo: null,
        apiKey: null,
        signIn: null,
        connection: { kind: 'always' },
      },
    ])
  })

  test('a key connects a provider, whose models the composer offers until it is disconnected', async () => {
    const connected = value(await client.connectModelKey(fauxId, { key: 'ada-key' }))
    expect(connected.notice).toBe(TERMS_NOTICE)
    expect(connected.provider.connection?.kind).toBe('key')
    const offered = value(await client.models()).models.find((m) => m.id === faux.name)
    expect(offered).toEqual({
      id: faux.name,
      name: faux.model.name,
      provider: { id: fauxId, name: 'Faux', logo: null },
      reasoningLevels: [],
      contextSize: faux.model.contextWindow,
      access: 'person',
    })
    value(await client.disconnectModel(fauxId))
    expect(value(await client.models()).models.some((m) => m.id === faux.name)).toBe(false)
    expect(value(await client.modelAccess()).providers[0]?.connection).toBeNull()
  })

  test('a subscription sign-in names the installation, shows the page and the code to paste, keeps the token, and warns once', async () => {
    const first = await signIn(() => GOOD_CODE)
    expect(first.map((e) => e.type)).toEqual(['started', 'open', 'prompt', 'done'])
    expect(first[0]).toMatchObject({ type: 'started', notice: TERMS_NOTICE })
    expect(first[1]).toEqual({ type: 'open', url: 'https://faux.example/authorize' })
    expect(first[2]).toEqual({
      type: 'prompt',
      prompt: { kind: 'code', message: 'Paste the code' },
    })
    expect(first[3]).toMatchObject({
      type: 'done',
      notice: TERMS_NOTICE,
      warning: SUBSCRIPTION_WARNING,
      provider: { id: fauxId, connection: { kind: 'sign-in' } },
    })
    const again = await signIn(() => GOOD_CODE)
    expect(again.at(-1)).toMatchObject({ type: 'done', warning: null })
    // The provider is told the same installation at every sign-in.
    expect(subscription.deviceIds).toHaveLength(2)
    expect(subscription.deviceIds[1]).toBe(subscription.deviceIds[0])
    expect(value(await client.models()).models.some((m) => m.id === faux.name)).toBe(true)
    value(await client.disconnectModel(fauxId))
  })

  test('a code the provider refuses ends the sign-in with its reason and connects nothing', async () => {
    const events = await signIn(() => 'wrong')
    expect(events.at(-1)).toEqual({
      type: 'failed',
      code: 'refused',
      reason: 'The provider refused the code.',
    })
    expect(value(await client.modelAccess()).providers[0]?.connection).toBeNull()
    expect(tagOf(await client.answerModelSignIn('no-such-sign-in', 'x'))).toBe('UnknownSignIn')
  })

  test("an organization's admin connects its access, which stays the organization's; a member may not", async () => {
    const ada = await adaId()
    await wica.ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'owner' }))
    const acme: ModelAccessOwner = { kind: 'organization', id: 'acme' }
    value(await client.connectModelKey(fauxId, { key: 'acme-key' }, acme))
    const at = async (owner?: ModelAccessOwner) =>
      value(await client.modelAccess(owner)).providers.find((p) => p.id === fauxId)?.connection
    expect((await at(acme))?.kind).toBe('key')
    expect(await at()).toBeNull()
    // An agent spending for the organization reaches the model; the person alone does not.
    expect(value(await client.models('acme')).models.some((m) => m.id === faux.name)).toBe(true)
    expect(value(await client.models()).models.some((m) => m.id === faux.name)).toBe(false)

    value(await wica.ports.orgs.setMember('acme', { personId: 'olga', role: 'owner' }))
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'member' }))
    expect(tagOf(await client.connectModelKey(fauxId, { key: 'x' }, acme))).toBe('Forbidden')
    expect(tagOf(await client.disconnectModel(fauxId, acme))).toBe('Forbidden')
    expect(tagOf(await client.signInModel(fauxId, acme))).toBe('Forbidden')
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'admin' }))
    value(await client.disconnectModel(fauxId, acme))
  })

  test('a sign-in whose person lost the right to manage that level meanwhile keeps nothing', async () => {
    const ada = await adaId()
    const acme: ModelAccessOwner = { kind: 'organization', id: 'acme' }
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'admin' }))
    const events = await signIn(
      () => GOOD_CODE,
      acme,
      () => wica.ports.orgs.setMember('acme', { personId: ada, role: 'member' }),
    )
    expect(events.at(-1)).toMatchObject({ type: 'failed', code: 'forbidden' })
    value(await wica.ports.orgs.setMember('acme', { personId: ada, role: 'admin' }))
    const connection = value(await client.modelAccess(acme)).providers.find(
      (p) => p.id === fauxId,
    )?.connection
    expect(connection).toBeNull()
  })

  test("the instance's admin connects the instance's access, which serves a person with none", async () => {
    const instance: ModelAccessOwner = { kind: 'instance' }
    const ada = await adaId()
    expect(tagOf(await client.connectModelKey(fauxId, { key: 'x' }, instance))).toBe('Forbidden')
    value(await wica.ports.orgs.setInstanceAdmin(ada, true))
    value(await client.connectModelKey(fauxId, { key: 'instance-key' }, instance))
    value(await wica.ports.orgs.forgetInstanceAdmin(ada))
    expect(
      value(await client.modelAccess()).providers.find((p) => p.id === fauxId)?.connection,
    ).toBeNull()
    const offered = value(await client.models()).models.find((m) => m.id === faux.name)
    expect(offered?.access).toBe('instance')
    value(await wica.ports.orgs.setInstanceAdmin(ada, true))
    value(await client.disconnectModel(fauxId, instance))
    value(await wica.ports.orgs.forgetInstanceAdmin(ada))
  })

  test('a message names its model among those the access reaches, and the agent keeps it', async () => {
    const agent = value(await client.createAgent({ name: 'Helper' }))
    expect(agent.model).toBeNull()
    const text = [{ type: 'text' as const, text: 'Ask me something.' }]
    value(await client.send(agent.id, { parts: text, model: 'test/questions' }))
    await wica.settle()
    expect(value(await client.agent(agent.id)).model).toBe('test/questions')
    const refused = await client.send(agent.id, { parts: text, model: faux.name })
    expect(tagOf(refused)).toBe('NotOffered')
    expect(tagOf(await client.send(agent.id, { parts: text, model: 'no slash' }))).toBe(
      'InvalidRequest',
    )
  })

  test('an edited message names its model too, and the conversation keeps it', async () => {
    const started = value(await client.startConversation('Edits'))
    const text = [{ type: 'text' as const, text: 'Hello.' }]
    value(await client.send(started.id, { parts: text }))
    await wica.settle()
    const original = client.conversation(started.id)
    await original.preload()
    const message = original.toArray.find((row) => row.item.kind === 'message')
    const itemId = message?.id ?? ''
    const refused = await client.edit(started.id, { itemId, parts: text, model: faux.name })
    expect(tagOf(refused)).toBe('NotOffered')
    const rewritten = value(
      await client.edit(started.id, { itemId, parts: text, model: 'test/questions' }),
    )
    await wica.settle()
    expect(rewritten.id).toBe(started.id)
    expect(value(await client.conversationInfo(started.id)).model).toBe('test/questions')
  })

  test('a provider Wica does not know is refused', async () => {
    expect(tagOf(await client.connectModelKey('nowhere', { key: 'k' }))).toBe('UnknownProvider')
    expect(tagOf(await client.signInModel('test'))).toBe('UnknownProvider')
    expect(tagOf(await client.disconnectModel('nowhere'))).toBe('UnknownProvider')
  })
})
