// What the composer offers: the models under their providers, the levels of the chosen model, and
// the line under a reply from what Wica measured of its model call.

import { describe, expect, test } from 'bun:test'
import {
  type Item,
  MODEL_CALL_META,
  type ModelsView,
  type ModelView,
} from '@workers-intelligence-commons/wica-client'
import { keptLevel, levelsOf, modelName, modelOptions } from '../src/composer/choice.ts'
import { callDetails, replyCalls } from '../src/conversation/stats.ts'

const model = (id: string, levels: ModelView['reasoningLevels'] = []): ModelView => ({
  id,
  name: `Name of ${id}`,
  provider: { id: id.split('/')[0]!, name: id.split('/')[0]!, logo: null },
  reasoningLevels: levels,
  contextSize: 1000,
  access: null,
})

const models: ModelsView = {
  default: 'test/replies',
  models: [model('test/replies', ['off', 'low', 'high']), model('anthropic/claude')],
}

describe('the model menu', () => {
  test('lists each model under its provider, and a model no longer reached first', () => {
    expect(modelOptions(models, 'test/replies').map((o) => [o.group, o.value])).toEqual([
      ['test', 'test/replies'],
      ['anthropic', 'anthropic/claude'],
    ])
    expect(modelOptions(models, 'gone/model')[0]).toEqual({
      value: 'gone/model',
      label: 'gone/model',
      group: 'Unavailable',
      slug: 'gone/model',
    })
  })

  test('offers the levels of the chosen model, the default one when none is chosen', () => {
    expect(levelsOf(models, null)).toEqual(['off', 'low', 'high'])
    expect(levelsOf(models, 'anthropic/claude')).toEqual([])
    expect(levelsOf(null, null)).toEqual([])
    expect(keptLevel('low', ['off', 'low'])).toBe('low')
    expect(keptLevel('high', ['off', 'low'])).toBeNull()
  })

  test('names a model by its name, or by its identifier when no access reaches it', () => {
    expect(modelName(models, null)).toBe('Name of test/replies')
    expect(modelName(models, 'gone/model')).toBe('gone/model')
  })
})

let n = 0
const item = (body: Record<string, unknown>): Item =>
  ({ id: `i${++n}`, at: '2026-12-08T10:00:00.000Z', ...body }) as Item
const usage = { input: 1200, output: 300, cacheRead: 800, cacheWrite: 0 }

describe('the line under a reply', () => {
  test('goes under the last text of the response that carries the measures', () => {
    const asked = item({ kind: 'message', parts: [], reasoning: 'high' })
    const first = item({ kind: 'text', text: 'Let me look.' })
    const call = item({
      kind: 'tool_call',
      callId: 'c1',
      tool: 'search',
      input: {},
      usage,
      meta: {
        [MODEL_CALL_META]: { model: 'anthropic/claude', firstTextMs: 500, durationMs: 3500 },
      },
    })
    const result = item({ kind: 'tool_result', callId: 'c1', output: [] })
    const tools = item({
      kind: 'tool_call',
      callId: 'c2',
      tool: 'search',
      input: {},
      usage,
      meta: { [MODEL_CALL_META]: { model: null, durationMs: 10 } },
    })
    const calls = replyCalls([asked, first, call, result, tools])
    expect([...calls.keys()]).toEqual([first.id])
    expect(callDetails(calls.get(first.id)!, models)).toEqual([
      { label: 'Model', value: 'Name of anthropic/claude' },
      { label: 'Reasoning', value: 'high' },
      { label: 'First words after', value: '500 ms' },
      { label: 'Whole reply in', value: '3.5 s' },
      { label: 'Speed', value: '100 units a second' },
      { label: 'Read', value: '2,000 units, 800 reused' },
      { label: 'Wrote', value: '300 units' },
    ])
  })

  test('says only what was measured', () => {
    const text = item({
      kind: 'text',
      text: 'Hi.',
      meta: { [MODEL_CALL_META]: { model: null, durationMs: 0 } },
    })
    expect(callDetails(replyCalls([text]).get(text.id)!, models)).toEqual([
      { label: 'Model', value: 'Name of test/replies' },
      { label: 'Whole reply in', value: '0 ms' },
    ])
    const nothing = item({
      kind: 'text',
      text: 'Hi.',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      meta: { [MODEL_CALL_META]: { model: null, durationMs: 5 } },
    })
    expect(callDetails(replyCalls([nothing]).get(nothing.id)!, models).map((d) => d.label)).toEqual(
      ['Model', 'Whole reply in'],
    )
  })
})

describe("the composer's model icon", () => {
  test('opens its tooltip from the icon into the composer, never past the column on its left', async () => {
    const css = await Bun.file(new URL('../src/shell.css', import.meta.url)).text()
    expect(css).toMatch(
      /#root \.wic-composer-box \.wica-tip-up > \.wica-tip \{\s*left: 0;\s*transform: none;/u,
    )
  })
})

describe("the composer's list of models", () => {
  test('names a model under its provider without repeating the provider', async () => {
    const { nameUnder, LEVEL_CHIPS } = await import('../src/composer/choice.ts')
    expect(nameUnder('Test', 'Test: replies')).toBe('replies')
    expect(nameUnder('Anthropic', 'Claude Opus')).toBe('Claude Opus')
    expect(Object.values(LEVEL_CHIPS).some((chip) => /reasoning/iu.test(chip))).toBe(false)
  })
})
