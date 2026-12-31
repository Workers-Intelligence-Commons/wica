// The house crab's conversation of setup, as every platform assembles it: the crab says what Wica
// wrote for it until a model of the person's own answers, the instance's model never answers there
// even where it answers everything else, and the person's model then goes on in the same
// conversation, reading the crab's instructions and everything said before.

import { expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/harness'
import { reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket } from 'hono/bun'
import { sqliteJournal } from '../../src/agents/adapters/sqlite/journal.ts'
import { HOUSE_INSTRUCTIONS } from '../../src/agents/house.ts'
import { house } from '../../src/texts/en/house.ts'
import { NOT_LENT } from '../../src/models/port.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { createSecrets, environmentMasterKey } from '../../src/platform/secrets.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { sqliteSyncLog } from '../../src/sync/adapters/sqlite/log.ts'
import { recordingOpenAi } from '../models/fake-net.ts'
import { peopled } from '../storage.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'

const { welcome: WELCOME, language: LANGUAGE } = house

async function assembled() {
  const { db, close } = await peopled.sqlite()
  const faux = recordingOpenAi()
  const ports = sqlitePorts(db)
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
    now: () => new Date(),
    sleep: () => Bun.sleep(1),
  })
  // The instance's own model, which answers everyone's conversations, as on the official instance.
  const lent = scriptedModel(() => reply('From the instance.'))
  const pending = new Set<Promise<unknown>>()
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: 'launch' } },
    now: () => new Date(),
    secrets,
    defaultModel: { id: 'lent', port: lent },
    modelFetch: faux.fetch,
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  const journal = sqliteJournal(db, sqliteSyncLog)
  return {
    agents: wica.agents,
    secrets,
    faux,
    lent,
    items: (id: string): Promise<readonly Item[]> => journal.read(id),
    settle: async () => {
      while (pending.size > 0) await Promise.all(pending)
    },
    close: async () => {
      await wica.close()
      await close()
    },
  }
}

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const say = (text: string) => [{ type: 'text' as const, text }]
const textsOf = (items: readonly Item[]) =>
  items.flatMap((item) => (item.kind === 'text' ? [item.text] : []))

test('the house crab greets the person, waits for a model of their own, asks their language, then that model answers', async () => {
  const t = await assembled()
  // The instance pays for OpenAI too: still not the person's own.
  await t.secrets.write(
    { owner: { kind: 'instance' }, name: t.faux.secretName },
    { kind: 'key', key: 'instance-key' },
  )

  const first = value(await t.agents.openHouse('ada'))
  expect(first.talks).toBe(false)
  // Opened again, as a page reloaded, it is the same conversation, with the welcome said once.
  const again = value(await t.agents.openHouse('ada'))
  expect(again.conversation.id).toBe(first.conversation.id)
  const id = first.conversation.id
  expect(textsOf(await t.items(id))).toEqual([WELCOME])

  // A message before the person connected anything gets no answer from a model they do not pay for.
  value(await t.agents.send('ada', id, say('Hello?')))
  await t.settle()
  expect(t.lent.requests).toHaveLength(0)
  expect(t.faux.keys).toEqual([])
  expect((await t.items(id)).at(-1)).toMatchObject({
    kind: 'model_failed',
    error: expect.stringContaining(NOT_LENT),
  })
  // Nor when the message names the instance's model.
  const named = await t.agents.send('ada', id, say('Hello?'), { model: 'wica/lent' })
  if (named.ok) await t.settle()
  expect(t.lent.requests).toHaveLength(0)

  await t.secrets.write(
    { owner: { kind: 'person', personId: 'ada' }, name: t.faux.secretName },
    { kind: 'key', key: 'ada-key' },
  )
  expect(value(await t.agents.openHouse('ada')).talks).toBe(true)
  expect(value(await t.agents.openHouse('ada')).talks).toBe(true)
  await t.settle()
  // The crab asks once, however often setup is opened, and no model speaks before the answer.
  expect(textsOf(await t.items(id))).toEqual([WELCOME, LANGUAGE])
  expect(t.faux.keys).toEqual([])

  value(await t.agents.send('ada', id, say('Français')))
  await t.settle()
  value(await t.agents.openHouse('ada'))
  expect(textsOf(await t.items(id))).toEqual([WELCOME, LANGUAGE, 'From the provider.'])
  value(await t.agents.send('ada', id, say('I bake bread every morning.')))
  await t.settle()
  // Both answers use the person's own key.
  expect(t.faux.keys).toEqual(['ada-key', 'ada-key'])
  expect(t.lent.requests).toHaveLength(0)
  const sent = t.faux.to('POST', 'https://api.openai.com/v1/responses')[1]?.body ?? ''
  // The model reads the crab's instructions, what the crab said, and the person's message.
  for (const said of [
    HOUSE_INSTRUCTIONS.slice(0, 60),
    WELCOME,
    LANGUAGE,
    'Français',
    'I bake bread every morning.',
  ])
    expect(sent).toContain(JSON.stringify(said).slice(1, -1))
  // It has Wica's tools, through which it makes the Wicamarades it proposes.
  for (const tool of ['find_wica_tools', 'use_wica_tool']) expect(sent).toContain(`"${tool}"`)
  expect(textsOf(await t.items(id)).at(-1)).toBe('From the provider.')

  // Another person's house crab is theirs alone.
  const bob = value(await t.agents.openHouse('bob'))
  expect(bob.conversation.id).not.toBe(id)
  expect(bob.talks).toBe(false)
  await t.close()
})

test("the house crab's conversation is in no search of the person's conversations", async () => {
  const t = await assembled()
  value(await t.agents.openHouse('ada'))
  value(await t.agents.startConversation('ada', 'Setting up the garden'))
  const found = value(await t.agents.searchConversations('ada', 'setting'))
  expect(found.map((c) => c.title)).toEqual(['Setting up the garden'])
  await t.close()
})
