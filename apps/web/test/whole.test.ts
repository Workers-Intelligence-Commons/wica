// The whole conversation as Markdown: nothing the journal holds is missing from it, whatever the
// kind of item, and what it holds cannot break the layout around it.

import { describe, expect, test } from 'bun:test'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { usedInAll, wholeConversation } from '../src/rooms/whole.ts'

const at = '2026-12-05T10:00:00.000Z'
const say = (text: string) => [{ type: 'text' as const, text }]
const write = (items: readonly Item[]) =>
  wholeConversation({ title: 'Greenhouse', replier: 'Basil', items })

const call = (callId: string, tool: string): Item => ({
  id: callId,
  at,
  kind: 'tool_call',
  callId,
  tool,
  input: {},
  mode: 'awaited',
})
const result = (callId: string): Item => ({
  id: `r${callId}`,
  at,
  kind: 'tool_result',
  callId,
  output: say('done'),
})

/** One item of every kind, each field a reader could look for holding a word of its own. */
const every: Item[] = [
  {
    id: 'i1',
    at,
    kind: 'opened',
    conversationId: 'w-conversation',
    freeText: 'direct',
    toolMode: 'fixed',
    instructions: 'w-instructions',
    tools: [
      {
        name: 'w-tool',
        description: 'w-description',
        inputSchema: { type: 'w-schema' },
        modes: ['awaited'],
      },
    ],
    specs: [
      {
        name: 'w-tool',
        description: 'w-description',
        inputSchema: {},
        modes: ['awaited'],
        annotations: { title: 'w-annotation' },
      },
    ],
  },
  {
    id: 'i2',
    at,
    kind: 'message',
    reasoning: 'xhigh',
    parts: [
      ...say('w-message'),
      { type: 'file', uri: 'https://w-file', mediaType: 'w/media', sha256: 'w-sha' },
    ],
  },
  { id: 'i3', at, kind: 'context', role: 'system', trust: 'known', parts: say('w-context') },
  { id: 'i4', at, kind: 'agent_message', agent: 'w-sender', trust: 'owner', parts: say('w-sent') },
  {
    id: 'i5',
    at,
    kind: 'reasoning',
    text: 'w-reasoning',
    opaque: { provider: 'w-provider', data: 'SEALED' },
  },
  {
    id: 'i6',
    at,
    kind: 'tool_call',
    callId: 'c1',
    tool: 'w-tool',
    input: { q: 'w-input' },
    mode: 'awaited',
  },
  {
    id: 'i7',
    at,
    kind: 'permission',
    callId: 'c1',
    answer: 'deny',
    reason: 'w-reason',
    decidedBy: 'w-rule',
  },
  { id: 'i8', at, kind: 'tool_running', callId: 'c1', deadline: 'w-deadline' },
  { id: 'i9', at, kind: 'tool_question', callId: 'c1', question: 'w-question', state: 'w-state' },
  { id: 'i10', at, kind: 'tool_answer', callId: 'c1', answer: 'w-answer' },
  { id: 'i11', at, kind: 'tool_result', callId: 'c1', output: say('w-result') },
  { id: 'i12', at, kind: 'tool_outcome', callId: 'c1', output: say('w-outcome'), isError: true },
  {
    id: 'i13',
    at,
    kind: 'text',
    text: 'w-reply',
    usage: { input: 1111, output: 2222, cacheRead: 3333, cacheWrite: 4444 },
    meta: { call: { model: 'w-model', firstTextMs: 55, durationMs: 66 }, other: 'w-meta' },
  },
  { id: 'i14', at, kind: 'interrupted' },
  { id: 'i15', at, kind: 'resumed' },
  {
    id: 'i16',
    at,
    kind: 'model_failed',
    error: 'w-error',
    failure: { _tag: 'ModelFailed', retryable: true, code: 'w-code' },
  },
  { id: 'i17', at, kind: 'compacted', from: 'i2', to: 'i4', summary: 'w-summary' },
]

describe('the whole conversation', () => {
  test('holds everything the journal records: a heading for each item, then the tools in full', () => {
    const text = write(every)
    const words = new Set(JSON.stringify(every).match(/w-[a-z]+/gu))
    expect([...words].filter((word) => !text.includes(word))).toEqual([])
    for (const amount of ['1,111', '2,222', '3,333', '4,444', '55 ms', '66 ms', 'xhigh'])
      expect(text).toContain(amount)
    expect(text.match(/^## /gmu)).toHaveLength(every.length + 1)
    // The first message is not pushed down by the tools' descriptions.
    expect(text.indexOf('w-message')).toBeLessThan(text.indexOf('w-description'))
    // Reasoning only its provider can read is named, not written.
    expect(text).not.toContain('SEALED')
  })

  test('says that a reply was stopped, whatever its last item is', () => {
    const text = write([
      { id: 't', at, kind: 'text', text: 'Once upon', stopped: true },
      { id: 'u', at, kind: 'reasoning', text: 'Hmm', stopped: true },
    ])
    expect(text).toContain('Basil, stopped')
    expect(text).toContain('Basil, reasoning, stopped')
    expect(write([{ id: 't', at, kind: 'text', text: 'Whole.' }])).not.toContain('stopped')
  })

  test('keeps the order things happened in, with each result where it came', () => {
    const headings = write([call('a', 'first'), call('b', 'second'), result('b'), result('a')])
      .split('\n')
      .filter((line) => line.startsWith('## '))
      .map((line) => line.replace(/^## (.*) · .*$/u, '$1'))
    expect(headings).toEqual([
      'Basil used first',
      'Basil used second',
      'Result of second',
      'Result of first',
    ])
  })

  test('writes a long result whole, and one that holds a code fence without leaving its own', () => {
    const long = `\`\`\`\`js\n${'x'.repeat(200_000)}\n\`\`\`\``
    const text = write([{ id: 'r', at, kind: 'tool_result', callId: 'c', output: say(long) }])
    expect(text).toContain(`\`\`\`\`\`\n${long}\n\`\`\`\`\``)
  })

  test('names a file kept inside the conversation instead of writing its bytes', () => {
    const uri = `data:image/png;base64,${'A'.repeat(5000)}`
    const file = { type: 'file' as const, uri, mediaType: 'image/png', sha256: 'abc' }
    const text = write([{ id: 'm', at, kind: 'message', parts: [file] }])
    expect(text).toContain('image/png')
    expect(text).not.toContain('AAAA')
  })
})

const counted = (id: string, usage: { input: number; output: number; cacheRead: number }) =>
  ({ id, at, kind: 'text', text: 'ok', usage: { ...usage, cacheWrite: 0 } }) as Item

describe('what the whole conversation used', () => {
  test('adds up what every response read and wrote, the cache included, in one sentence', () => {
    const items: Item[] = [
      counted('a', { input: 1200, output: 80, cacheRead: 300 }),
      { id: 'm', at, kind: 'message', parts: say('Again') },
      counted('b', { input: 10, output: 20, cacheRead: 1000 }),
    ]
    expect(usedInAll(items)).toBe('2,610 units used in all: 2,510 read and 100 written.')
  })

  test('counts what a failed response and a summary used too', () => {
    const items = [
      {
        id: 'f',
        at,
        kind: 'model_failed',
        error: 'cut',
        usage: { input: 100, output: 0, cacheRead: 0, cacheWrite: 0 },
      },
      {
        id: 'c',
        at,
        kind: 'compacted',
        from: 'a',
        to: 'b',
        summary: 's',
        usage: { input: 50, output: 25, cacheRead: 0, cacheWrite: 0 },
      },
    ] as Item[]
    expect(usedInAll(items)).toBe('175 units used in all: 150 read and 25 written.')
  })

  test('says nothing when the provider counted nothing', () => {
    expect(usedInAll([counted('a', { input: 0, output: 0, cacheRead: 0 })])).toBeNull()
    expect(usedInAll([])).toBeNull()
  })
})
