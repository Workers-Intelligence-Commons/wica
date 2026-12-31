import { uncounted } from '../fixtures/uncounted.ts'
import { knowing } from '../../src/known-rows.ts'
// The model a conversation uses when nobody names one for its message (ADR 0065). The expected
// results come from the record: a Wicamarade's own model first; then its person's for a Wicamarade
// of the person, or its organization's for one of an organization, never its person's; then the
// instance's; with no level set, a model the payer's access reaches; and the Test provider only
// when no access reaches one. A Wicamarade that another makes takes its maker's model.

import { afterEach, describe, expect, test } from 'bun:test'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { MODEL_CALL_META, type ModelCallMeta } from '@workers-intelligence-commons/wica-client/api'
import { sqliteJournal } from '../../src/agents/adapters/sqlite/journal.ts'
import type { Conversation } from '../../src/agents/port.ts'
import type { Principal } from '../../src/auth/port.ts'
import { asPerson } from '../../src/authz/port.ts'
import { createModelAccess } from '../../src/models/access.ts'
import type { ModelChoice } from '../../src/models/port.ts'
import { offeredProviders } from '../../src/platform/providers.ts'
import { waysOn } from '../fixtures/settings.ts'
import type { Owner } from '../../src/orgs/port.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { ok } from '../../src/result.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { yolo } from '../yolo.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'
import { peopled } from '../storage.ts'
import { fakeNet, json, recordingOpenAi, withKeys } from './fake-net.ts'

const QWEN = 'openrouter/qwen/qwen4-35b-a3b'
const ada: Owner = { kind: 'person', personId: 'ada' }
const acme: Owner = { kind: 'organization', organizationId: 'acme' }
const INSTANCE: Owner = { kind: 'instance' }
const asAda: Principal = { kind: 'person', personId: 'ada', credential: 'local', rights: [] }

/** A Wicamarade of Ada, of Acme when `organizationId` is given, with its own model or none. */
const wicamarade = (
  own: ModelChoice | null = null,
  organizationId: string | null = null,
): Pick<Conversation, 'id' | 'owner' | 'organizationId' | 'model' | 'reasoning' | 'place'> => ({
  id: 'w1',
  owner: 'ada',
  organizationId,
  model: own?.model ?? null,
  reasoning: own?.reasoning ?? null,
  place: null,
})

/**
 * The models module over a real store, with OpenRouter behind a fake network that lists Qwen4 35B
 * for whoever connected a key, and the instance's default when `instanceDefault` is given.
 */
async function levels(
  instanceDefault?: ModelChoice,
  listed = [{ id: 'qwen/qwen4-35b-a3b', name: 'Qwen: Qwen4 35B', context_length: 1000 }],
) {
  const net = fakeNet({
    'GET https://openrouter.ai/api/v1/models': withKeys(['ada-key', 'acme-key', 'wica-key'], () =>
      json({ data: listed }),
    ),
  })
  const { db, close } = await peopled.sqlite()
  await knowing(db, { organizations: ['acme'] })
  const ports = sqlitePorts(db)
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
  })
  const access = createModelAccess({
    meter: uncounted,
    store: ports.models,
    authorization: { may: async () => ok(true), isGuest: async () => ok(false) },
    providers: () =>
      offeredProviders({ setting: waysOn(), fetch: net.fetch, now: () => new Date() }),
    now: () => new Date(),
    newId: () => 'id',
    secrets,
    fetch: net.fetch,
  })
  const connect = async (owner: Owner, key: string) => {
    const written = await secrets.write({ owner, name: 'model:openrouter' }, { kind: 'key', key })
    if (!written.ok) throw new Error('the key was not kept')
  }
  const chosen = async (agent: ReturnType<typeof wicamarade>) => {
    const found = await access.chosen(agent)
    if (!found.ok) throw new Error(found.failure._tag)
    return found.value
  }
  const set = async (owner: Owner, choice: ModelChoice | null) => {
    const done = await access.setDefaultModel(owner, choice)
    if (!done.ok) throw new Error('not kept')
  }
  if (instanceDefault) await set({ kind: 'instance' }, instanceDefault)
  return { access, connect, chosen, set, close }
}

const test1: ModelChoice = { model: 'test/tools', reasoning: 'low' }
const test2: ModelChoice = { model: 'test/questions', reasoning: null }
const test3: ModelChoice = { model: 'test/replies', reasoning: 'high' }

describe('the order of the levels (ADR 0065)', () => {
  test('with no level set and no access, the Test provider answers', async () => {
    const t = await levels()
    expect(await t.chosen(wicamarade())).toEqual({
      model: 'test/replies',
      reasoning: null,
      level: 'test',
    })
    await t.close()
  })

  test("with no level set, a Wicamarade uses a model its person's access reaches, not the Test provider", async () => {
    const t = await levels()
    await t.connect(ada, 'ada-key')
    expect(await t.chosen(wicamarade())).toEqual({
      model: QWEN,
      reasoning: null,
      level: 'reachable',
    })
    await t.close()
  })

  test('with no level set, OpenRouter gives its preferred model, wherever it lists it', async () => {
    const t = await levels(undefined, [
      { id: 'qwen/qwen4-35b-a3b', name: 'Qwen: Qwen4 35B', context_length: 1000 },
      { id: 'mistralai/mistral-5-nano', name: 'Mistral: Mistral 5 Nano', context_length: 1000 },
    ])
    await t.connect(ada, 'ada-key')
    expect(await t.chosen(wicamarade())).toEqual({
      model: 'openrouter/mistralai/mistral-5-nano',
      reasoning: null,
      level: 'reachable',
    })
    await t.close()
  })

  test("with no level set, the instance's access serves a person who has none of their own", async () => {
    const t = await levels()
    await t.connect(INSTANCE, 'wica-key')
    expect(await t.chosen(wicamarade())).toEqual({
      model: QWEN,
      reasoning: null,
      level: 'reachable',
    })
    await t.close()
  })

  test("the instance's model comes before what the access reaches", async () => {
    const t = await levels(test1)
    await t.connect(ada, 'ada-key')
    expect(await t.chosen(wicamarade())).toEqual({ ...test1, level: 'instance' })
    await t.close()
  })

  test("a person's model comes before the instance's, for the person's own Wicamarades", async () => {
    const t = await levels(test1)
    await t.set(ada, test2)
    expect(await t.chosen(wicamarade())).toEqual({ ...test2, level: 'person' })
    await t.close()
  })

  test("an organization's Wicamarade uses the organization's model, then the instance's, never its person's", async () => {
    const t = await levels(test1)
    await t.set(ada, test2)
    expect(await t.chosen(wicamarade(null, 'acme'))).toEqual({ ...test1, level: 'instance' })
    await t.set(acme, test3)
    expect(await t.chosen(wicamarade(null, 'acme'))).toEqual({ ...test3, level: 'organization' })
    await t.close()
  })

  test("an organization's Wicamarade with no level set uses the organization's access", async () => {
    const t = await levels()
    await t.connect(acme, 'acme-key')
    expect(await t.chosen(wicamarade(null, 'acme'))).toEqual({
      model: QWEN,
      reasoning: null,
      level: 'reachable',
    })
    // Ada's access does not pay for Acme's Wicamarades, and Acme's does not pay for hers.
    expect((await t.chosen(wicamarade())).level).toBe('test')
    await t.close()
  })

  test("a Wicamarade's own model comes first, with its thinking level", async () => {
    const t = await levels(test1)
    await t.set(ada, test2)
    await t.set(acme, test2)
    expect(await t.chosen(wicamarade(test3))).toEqual({ ...test3, level: 'wicamarade' })
    expect(await t.chosen(wicamarade(test3, 'acme'))).toEqual({ ...test3, level: 'wicamarade' })
    await t.close()
  })

  test('changing a level changes every Wicamarade under it that has no model of its own', async () => {
    const t = await levels()
    await t.set(ada, test2)
    expect(await t.chosen(wicamarade())).toEqual({ ...test2, level: 'person' })
    await t.set(ada, test3)
    expect(await t.chosen(wicamarade())).toEqual({ ...test3, level: 'person' })
    await t.set(ada, null)
    expect((await t.chosen(wicamarade())).level).toBe('test')
    await t.close()
  })

  test('the composer reads the same model as the one a Wicamarade naming none uses', async () => {
    const t = await levels(test1)
    await t.set(acme, test3)
    const mine = await t.access.models({ principal: asAda })
    const acmes = await t.access.models({ principal: asAda, organizationId: 'acme' })
    expect(mine.ok && [mine.value.default, mine.value.defaultReasoning]).toEqual([
      'test/tools',
      'low',
    ])
    expect(acmes.ok && [acmes.value.default, acmes.value.defaultLevel]).toEqual([
      'test/replies',
      'organization',
    ])
    await t.close()
  })
})

// Through the whole of Wica, as the interface and the agents reach it.

const asPersonAda = asPerson('ada')
let t: Whole | undefined
afterEach(async () => {
  await t?.close()
  t = undefined
})

const does = async <A>(name: string, input: object, who = asPersonAda) =>
  (await t!.wica.services.byPerson(who, name, input)) as A

const said = async (conversation: string) =>
  JSON.stringify(await does('read_messages', { conversation }))

describe('the levels through the whole of Wica', () => {
  test("a Wicamarade that names no model answers with its person's access, not the instance's or the Test provider's", async () => {
    const openAi = recordingOpenAi()
    t = await whole({ modelFetch: openAi.fetch })
    await t.secrets.write({ owner: ada, name: openAi.secretName }, { kind: 'key', key: 'ada-key' })
    await does('send_to_conversation', { conversation: t.agent, text: 'Hello' })
    await t.settle()
    expect(openAi.keys).toEqual(['ada-key'])
    expect(await said(t.agent)).toContain('From the provider.')
  })

  test("the person's model, set as a service, answers from the next message, at its thinking level", async () => {
    t = await whole()
    const set = await does<{ own: ModelChoice }>('set_default_model', {
      model: 'wica/scripted',
      reasoning: 'high',
    })
    expect(set.own).toEqual({ model: 'wica/scripted', reasoning: 'high' })
    await does('send_to_conversation', { conversation: t.agent, text: 'Hello' })
    await t.settle()
    expect(t.model.requests.at(-1)?.reasoning).toBe('high')
    const asked = t.model.requests.length
    await does('set_default_model', { model: 'test/replies' })
    await does('send_to_conversation', { conversation: t.agent, text: 'Again' })
    await t.settle()
    // The Test provider answered, and the scripted model was not called again.
    expect(t.model.requests.length).toBe(asked)
    expect(await said(t.agent)).toContain('Test provider')
    // Each reply notes the model that wrote it, though the Wicamarade names none.
    const items = await sqliteJournal(t.db, sqliteSyncLog).read(t.agent)
    const noted = items.flatMap((item) => {
      const call = item.meta?.[MODEL_CALL_META] as ModelCallMeta | undefined
      return call === undefined ? [] : [call.model]
    })
    expect(noted).toEqual(['wica/scripted', 'test/replies'])
  })

  test('only the administrators of an organization, or of the instance, set its model', async () => {
    t = await whole()
    const bob = asPerson('bob')
    const acmeOwner = { owner: { kind: 'organization', id: 'acme' } }
    const refused = await does<{ error: string }>(
      'set_default_model',
      { ...acmeOwner, model: 'test/tools' },
      bob,
    )
    expect(refused.error).toBe('Forbidden')
    // A member reads it, and Ada, who owns Acme, sets it.
    const done = await does<{ own: ModelChoice }>('set_default_model', {
      ...acmeOwner,
      model: 'test/tools',
    })
    expect(done.own).toEqual({ model: 'test/tools', reasoning: null })
    const read = await does<{ own: ModelChoice }>('read_default_model', acmeOwner, bob)
    expect(read.own).toEqual({ model: 'test/tools', reasoning: null })
    const everyones = { owner: { kind: 'instance' }, model: 'test/tools' }
    const member = await does<{ error: string }>('set_default_model', everyones, bob)
    expect(member.error).toBe('Forbidden')
    // Ada administers this Wica too.
    const instance = await does<{ own: ModelChoice }>('set_default_model', everyones)
    expect(instance.own).toEqual({ model: 'test/tools', reasoning: null })
  })

  test('a model no access reaches is refused at every level', async () => {
    t = await whole()
    const level = await does<{ error: string }>('set_default_model', { model: 'openai/gpt-x' })
    expect(level.error).toBe('NotOffered')
    const own = await does<{ error: string }>('change_agent', {
      agent: t.agent,
      model: 'openai/gpt-x',
    })
    expect(own.error).toBe('NotOffered')
  })

  test("a Wicamarade's own model, set as the composer does, comes before the person's", async () => {
    t = await whole()
    await does('set_default_model', { model: 'test/replies' })
    const changed = await does<{ model: string; reasoning: string }>('change_agent', {
      agent: t.agent,
      model: 'wica/scripted',
      reasoning: 'low',
    })
    expect([changed.model, changed.reasoning]).toEqual(['wica/scripted', 'low'])
    await does('send_to_conversation', { conversation: t.agent, text: 'Hello' })
    await t.settle()
    expect(t.model.requests.at(-1)?.reasoning).toBe('low')
  })

  test('a Wicamarade that another makes takes the model and thinking level of its maker', async () => {
    t = await whole({
      script: (request) =>
        JSON.stringify(request).slice(-400).includes('MAKE')
          ? callTool('call_1', 'use_wica_tool', { tool: 'create_agent', input: { name: 'Helper' } })
          : reply('Done.'),
    })
    await does('change_agent', { agent: t.agent, model: 'wica/scripted', reasoning: 'low' })
    await does('send_to_conversation', { conversation: t.agent, text: 'MAKE' })
    await t.settle()
    const { agents } = await does<{
      agents: { name: string; model: string | null; reasoning: string | null }[]
    }>('list_agents', {})
    const helper = agents.find(({ name }) => name === 'Helper')
    expect(helper && [helper.model, helper.reasoning]).toEqual(['wica/scripted', 'low'])
  })

  test('an agent sets its person’s model as a tool, once its person allows it', async () => {
    t = await whole({
      script: (request) =>
        JSON.stringify(request).slice(-400).includes('SET')
          ? callTool('call_1', 'use_wica_tool', {
              tool: 'set_default_model',
              input: { model: 'test/tools', reasoning: 'medium' },
            })
          : reply('Done.'),
    })
    await yolo(t.ports, 'ada', 'set_default_model')
    await does('send_to_conversation', { conversation: t.agent, text: 'SET' })
    await t.settle()
    const read = await does<{ own: ModelChoice }>('read_default_model', {})
    expect(read.own).toEqual({ model: 'test/tools', reasoning: 'medium' })
  })
})
