// A conversation opened before Wica's tools changed keeps the list of tools it was opened with, and
// its model goes on calling them (ADR 0056): they still do what they did.

import { afterEach, expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/harness'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { asPerson } from '../../src/authz/port.ts'
import { sqliteAgentsStorage } from '../../src/platform/sqlite.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
let t: Whole
afterEach(() => t.close())

/** The tool as conversations held it, from the version of Wica before this change. */
const CREATE_SKILL = {
  name: 'create_skill',
  description: "Saves a new skill in the person's private skills, once they approve it.",
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string' },
      description: { type: 'string' },
      instructions: { type: 'string' },
    },
    required: ['name', 'description', 'instructions'],
    additionalProperties: false,
  },
  modes: ['awaited'],
  annotations: { readOnlyHint: false, destructiveHint: false },
  meta: { source: 'wica-skills' },
} as const

test('a conversation opened earlier still saves a skill with its own create_skill', async () => {
  t = await whole({
    script: (request) =>
      JSON.stringify(request.view.at(-1)).includes('GO')
        ? callTool('c1', 'create_skill', {
            name: 'tidy',
            description: 'Tidies a text.',
            instructions: 'Make it short.',
          })
        : reply('Saved.'),
  })
  const opened = {
    id: 'opened',
    at: t.now().toISOString(),
    kind: 'opened',
    conversationId: t.agent,
    instructions: 'You are an agent.',
    freeText: 'direct',
    toolMode: 'fixed',
    tools: [
      {
        name: CREATE_SKILL.name,
        description: CREATE_SKILL.description,
        inputSchema: CREATE_SKILL.inputSchema,
      },
    ],
    specs: [CREATE_SKILL],
  } as unknown as Item
  await sqliteAgentsStorage(t.db)(async () => undefined).journal.append(t.agent, null, [opened])
  const does = (name: string, input: object) => t.wica.services.byPerson(ada, name, input)
  await does('send_to_conversation', { conversation: t.agent, text: 'GO' })
  await t.settle()
  expect(t.model.requests[0]?.tools.map(({ name }) => name)).toEqual(['create_skill'])
  expect(await t.ports.calls.waiting('ada')).toMatchObject({
    value: [{ service: 'create_skill', input: { body: 'Make it short.' } }],
  })
  await does('decide_call', {
    conversation: t.agent,
    callId: 'c1',
    decision: { answer: 'allow' },
  })
  await t.settle()
  expect(await does('list_skills', {})).toMatchObject({
    skills: [{ name: 'tidy', body: 'Make it short.', visibility: { level: 'private' } }],
  })
  expect(await t.ports.calls.waiting('ada')).toEqual({ ok: true, value: [] })
})

test('no other conversation is given the earlier tool', async () => {
  t = await whole()
  await t.wica.services.byPerson(ada, 'send_to_conversation', { conversation: t.agent, text: 'Hi' })
  await t.settle()
  const names = t.model.requests[0]?.tools.map(({ name }) => name)
  expect(names).toContain('use_wica_tool')
  expect(names).not.toContain('create_skill')
})
